import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, before, beforeEach } from 'node:test';
import request from 'supertest';
import app from '../server.js';
import AuditLog from '../models/AuditLog.js';
import Bill from '../models/Bill.js';
import Block from '../models/Block.js';
import Community from '../models/Community.js';
import KnowledgeChunk from '../models/KnowledgeChunk.js';
import KnowledgeDocument from '../models/KnowledgeDocument.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import Ticket from '../models/Ticket.js';
import User from '../models/User.js';
import { runAgentTurn } from '../ai/agent/agentRunner.js';
import { knowledgeGraphPipeline } from '../ai/graph/knowledgeGraphPipeline.js';
import { evaluateRetrievalAbstention, retrieveKnowledge } from '../ai/rag/retriever.js';
import { minimizeCrmRecord, redactPiiText } from '../ai/security/piiRedactor.js';
import {
  clearAuthDeliveryAdapter,
  clearTestAuthDeliverySink,
  registerAuthDeliveryAdapter,
  registerTestAuthDeliverySink,
} from '../services/authDeliveryService.js';
import {
  assertSafePaymentStartupConfig,
  isPaymentSimulationEnabled,
  signSimulationPayment,
  verifyPaymentSignature,
} from '../services/paymentGatewayService.js';
import { signToken } from '../utils/auth.js';
import { connectTestDb, disconnectTestDb, seedBaselineFixtures } from './helpers/testDb.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');

let fx;
let httpServer;
let baseUrl;

before(async () => {
  await connectTestDb();
  await Promise.all([Bill.syncIndexes(), PaymentAttempt.syncIndexes()]);
  httpServer = app.listen(0);
  await new Promise((resolve) => httpServer.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
});

beforeEach(async () => {
  delete process.env.PAYMENT_SIMULATION_ENABLED;
  delete process.env.ALLOW_ISOLATED_DEMO_PAYMENTS;
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_WEBHOOK_SECRET;
  delete process.env.ALLOW_DEMO_USER_DISCOVERY;
  clearTestAuthDeliverySink();
  knowledgeGraphPipeline.client.embedded?.nodes?.clear?.();
  knowledgeGraphPipeline.client.embedded?.edges?.clear?.();
  fx = await seedBaselineFixtures();
});

after(async () => {
  clearTestAuthDeliverySink();
  if (httpServer) {
    await new Promise((resolve) => httpServer.close(resolve));
  }
  await disconnectTestDb();
});

test('F1: Experimental graph endpoints disabled by default, ingestion does not populate graph, and RAG answer excludes graph topology', async () => {
  const createRes = await request(app)
    .post('/api/knowledge/documents')
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({
      title: 'Block B High-Voltage Room SOP',
      type: 'SOP',
      blockId: 'B002',
      content: 'Block B Apartment B202 had water leakage near electrical switchboard impacting Chiller Pump P9.',
    });
  assert.equal(createRes.status, 201);
  assert.equal(knowledgeGraphPipeline.client.embedded.nodes.size, 0);

  // Resident U101 (Block A) queries knowledge: no graph context returned or sent
  const qRes = await request(app)
    .post('/api/knowledge/query')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({ question: 'Tell me about Block B Apartment B202 switchboard leak' });
  assert.equal(qRes.status, 200);
  assert.equal(qRes.body.data.graphContext, null);
  assert.equal(qRes.body.data.abstained, true);

  // Authenticated users (even Main Admin or with enableGraph flag) are blocked from experimental graph endpoints
  for (const token of [fx.tokens.U101, fx.tokens.U201, fx.tokens.U001]) {
    const rStats = await request(app).get('/api/knowledge/graph/stats').set('Authorization', `Bearer ${token}`);
    const rExtract = await request(app).post('/api/knowledge/graph/extract').set('Authorization', `Bearer ${token}`).send({ text: 'Pump leakage', persist: true, enableGraph: true });
    const rQuery = await request(app).post('/api/knowledge/graph/query').set('Authorization', `Bearer ${token}`).send({ query: 'Pump leakage', enableGraph: true });
    const rBoot = await request(app).post('/api/knowledge/graph/bootstrap').set('Authorization', `Bearer ${token}`).send({ enableGraph: true });
    assert.equal(rStats.status, 403);
    assert.equal(rExtract.status, 403);
    assert.equal(rQuery.status, 403);
    assert.equal(rBoot.status, 403);
  }

  // Defense-in-depth: even direct experimental pipeline calls filter nodes by user scope
  await knowledgeGraphPipeline.ingestTextIntoGraph(
    'In Block B, Apartment B202 switchboard leaked.',
    { title: 'Block B Secret', communityId: 'C001', blockId: 'B002' },
    { fast: true }
  );
  const crossUserGraph = await knowledgeGraphPipeline.queryGraphForContext('Block B Apartment B202', {
    fast: true,
    user: fx.users.U101,
  });
  assert.equal(crossUserGraph.hasGraphContext, false);
});

test('F2 (Password Reset & Invite): Never leaks reset tokens or temp passwords in development/production/test', async () => {
  const delivered = [];
  registerTestAuthDeliverySink((payload) => delivered.push(payload));
  registerAuthDeliveryAdapter((payload) => {
    delivered.push(payload);
    return { delivered: true, channel: 'configured-adapter' };
  });

  const prevEnv = process.env.NODE_ENV;
  try {
    for (const envName of ['development', 'production', 'test']) {
      process.env.NODE_ENV = envName;

      const existingRes = await request(app)
        .post('/api/auth/request-password-reset')
        .send({ email: fx.users.U101.email });
      const missingRes = await request(app)
        .post('/api/auth/request-password-reset')
        .send({ email: 'nonexistent.user@test.safehome.local' });

      assert.equal(existingRes.status, 200);
      assert.equal(missingRes.status, 200);
      assert.deepEqual(existingRes.body.data, missingRes.body.data);
      assert.equal(existingRes.body.data.demoResetToken, undefined);

      const inviteRes = await request(app)
        .post('/api/users/U101/resend-invite')
        .set('Authorization', `Bearer ${fx.tokens.U001}`);
      assert.equal(inviteRes.status, 200);
      assert.equal(inviteRes.body.data.temporaryPassword, undefined);
      assert.equal(inviteRes.body.data.token, undefined);
    }
    process.env.NODE_ENV = 'test';

    // Captured single-use token from test delivery sink works once and rejects replay
    await request(app).post('/api/auth/request-password-reset').send({ email: fx.users.U101.email });
    const resetEvent = delivered.filter((d) => d.type === 'PASSWORD_RESET').at(-1);
    assert.ok(resetEvent?.token);

    const okReset = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: resetEvent.token, newPassword: 'NewStrongPass@99' });
    assert.equal(okReset.status, 200);

    const replayReset = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: resetEvent.token, newPassword: 'AnotherPass@99' });
    assert.equal(replayReset.status, 400);

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: fx.users.U101.email, password: 'NewStrongPass@99' });
    assert.equal(loginRes.status, 200);
  } finally {
    clearAuthDeliveryAdapter();
    clearTestAuthDeliverySink();
    process.env.NODE_ENV = prevEnv;
  }
});

test('F2 (Payment Simulation): Disabled by default in dev & prod, blocks unsafe prod flags & live/remote DB abuse', async () => {
  await Bill.create({
    billId: 'BILL_SIM_1',
    ticketId: 'TK_SIM_1',
    residentId: 'U101',
    apartmentId: 'APT001',
    blockId: 'B001',
    communityId: 'C001',
    serviceCharge: 500,
    partsCharge: 0,
    totalAmount: 500,
    paymentStatus: 'Pending',
  });

  const prevEnv = process.env.NODE_ENV;
  for (const mode of ['development', 'production', 'test']) {
    process.env.NODE_ENV = mode;
    assert.equal(isPaymentSimulationEnabled(), false);

    const orderAttempt = await request(app)
      .post('/api/bills/BILL_SIM_1/create-order')
      .set('Authorization', `Bearer ${fx.tokens.U101}`);
    assert.equal(orderAttempt.status, 503);

    // Resident cannot forge or verify simulated payment credentials when simulation is disabled
    const verifyAttempt = await request(app)
      .post('/api/bills/BILL_SIM_1/verify-payment')
      .set('Authorization', `Bearer ${fx.tokens.U101}`)
      .send({
        orderId: 'order_sim_fake123',
        paymentId: 'pay_sim_fake123',
        signature: 'deadbeef'.repeat(8),
      });
    assert.equal(verifyAttempt.status, 400);
  }

  // Unsafe production config throws on startup check
  process.env.NODE_ENV = 'production';
  process.env.PAYMENT_SIMULATION_ENABLED = 'true';
  assert.throws(() => assertSafePaymentStartupConfig(), /Unsafe production configuration/i);
  assert.equal(isPaymentSimulationEnabled(), false);

  // Live gateway keys explicitly reject order_sim_ / pay_sim_ prefixes (synthetic non-key fixture)
  process.env.NODE_ENV = 'test';
  process.env.PAYMENT_SIMULATION_ENABLED = 'true';
  process.env.ALLOW_ISOLATED_DEMO_PAYMENTS = 'true';
  process.env.RAZORPAY_KEY_ID = 'synthetic_gateway_key_fixture';
  process.env.RAZORPAY_KEY_SECRET = 'synthetic_gateway_secret_fixture';
  assert.equal(isPaymentSimulationEnabled(), false);
  const simSig = crypto.createHmac('sha256', 'synthetic_gateway_secret_fixture').update('order_sim_1|pay_sim_1').digest('hex');
  assert.equal(verifyPaymentSignature({ orderId: 'order_sim_1', paymentId: 'pay_sim_1', signature: simSig }), false);

  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  process.env.NODE_ENV = prevEnv;
});

test('F3 & F4: Docker Compose removes public Mongo port, requires auth/JWT_SECRET, and .dockerignore excludes secrets', () => {
  const compose = fs.readFileSync(path.join(REPO_ROOT, 'docker-compose.yml'), 'utf8');
  assert.ok(!compose.includes('27017:27017'), 'MongoDB must not publish 27017 on host network');
  assert.match(compose, /MONGO_INITDB_ROOT_USERNAME:/);
  assert.match(compose, /MONGO_INITDB_ROOT_PASSWORD:/);
  assert.match(compose, /JWT_SECRET:/);
  assert.match(compose, /PAYMENT_SIMULATION_ENABLED:\s*'false'/);

  for (const rel of ['.dockerignore', 'backend/.dockerignore', 'frontend/.dockerignore']) {
    const content = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
    assert.match(content, /^\.env$/m);
    assert.match(content, /^node_modules\/$/m);
  }
  const rootIgnore = fs.readFileSync(path.join(REPO_ROOT, '.dockerignore'), 'utf8');
  assert.match(rootIgnore, /coverage\//);
  assert.match(rootIgnore, /SafeHome-Backend\//);
  assert.match(rootIgnore, /backend\/\.env/);
});

test('F5: Production RAG enforces 0.45 abstention threshold uniformly across query and no-LLM fallback paths', async () => {
  await request(app)
    .post('/api/knowledge/documents')
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({
      title: 'Block A Domestic Water Valve SOP',
      type: 'SOP',
      content: 'Shut the blue domestic water valve in Block A shaft before touching booster pumps.',
    });

  // Unanswerable query with existing community document: abstains cleanly, no unrelated excerpt leaked
  const unansRes = await request(app)
    .post('/api/knowledge/query')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({ question: 'What is the administrator WiFi router password for the clubhouse?' });
  assert.equal(unansRes.status, 200);
  assert.equal(unansRes.body.data.abstained, true);
  assert.equal(unansRes.body.data.answerMode, 'ABSTAINED');
  assert.equal(unansRes.body.data.sources.length, 0);
  assert.ok(!unansRes.body.data.answer.startsWith('Based on the available knowledge:'));

  // Answerable query >= 0.45 clearly marks EXTRACTIVE_FALLBACK when LLM is unconfigured
  const ansRes = await request(app)
    .post('/api/knowledge/query')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({ question: 'Which valve turns off Block A domestic water before servicing pumps?' });
  assert.equal(ansRes.status, 200);
  assert.equal(ansRes.body.data.abstained, false);
  assert.equal(ansRes.body.data.answerMode, 'EXTRACTIVE_FALLBACK');
  assert.match(ansRes.body.data.answer, /^Extractive excerpt \(AI generation unavailable\):/);
  assert.ok(ansRes.body.data.sources.length >= 1);

  const abDecision = evaluateRetrievalAbstention({
    retrieved: [{ chunkId: 'C1', denseScore: 0.41, score: 0.41 }],
    mode: 'dense',
  });
  assert.equal(abDecision.shouldAbstain, true);
  assert.equal(abDecision.threshold, 0.45);
});

test('F6: PII redaction preserves dates, timestamps, and maintenance IDs while redacting phones, emails, UPI, JWT, and resident PII', async () => {
  const sample = 'Ticket TK001 at APT001 (A-101) scheduled on 2026-12-20 or 20/12/2026 at 2026-12-20T10:30:00.000Z. Contact +91 98765 43210, +1 (415) 555-0199, priya@example.com, resident@okhdfcbank, emergency contact: 9988776655.';
  const redacted = redactPiiText(sample);

  assert.match(redacted, /2026-12-20/);
  assert.match(redacted, /20\/12\/2026/);
  assert.match(redacted, /2026-12-20T10:30:00\.000Z/);
  assert.match(redacted, /TK001/);
  assert.match(redacted, /APT001/);
  assert.match(redacted, /A-101/);
  assert.ok(!redacted.includes('98765'));
  assert.ok(!redacted.includes('415'));
  assert.ok(!redacted.includes('priya@example.com'));
  assert.ok(!redacted.includes('resident@okhdfcbank'));
  assert.match(redacted, /\[REDACTED_PHONE\]/);
  assert.match(redacted, /\[REDACTED_EMAIL\]/);
  assert.match(redacted, /\[REDACTED_UPI\]/);

  const minimized = minimizeCrmRecord('residents', {
    residentId: 'U101',
    name: 'Resident Priya',
    email: 'priya@test.com',
    phone: '9876543210',
    emergencyContact: '9988776655',
    address: 'Flat 101 Secret Address',
    apartmentId: 'APT001',
    blockId: 'B001',
    status: 'Active',
  });
  assert.equal(minimized.residentId, 'U101');
  assert.equal(minimized.apartmentId, 'APT001');
  assert.equal(minimized.name, undefined);
  assert.equal(minimized.email, undefined);
  assert.equal(minimized.phone, undefined);
  assert.equal(minimized.address, undefined);

  // Verify user-message PII redaction inside runAgentTurn before outgoing Anthropic payload
  let capturedMessages = null;
  const inspectorClient = {
    messages: {
      create: async (reqPayload) => {
        capturedMessages = reqPayload;
        return {
          stop_reason: 'end_turn',
          usage: { input_tokens: 15, output_tokens: 10 },
          content: [{ type: 'text', text: 'Scheduled note recorded for 2026-12-20.' }],
        };
      },
    },
  };
  await runAgentTurn({
    user: fx.users.U101,
    authorization: `Bearer ${fx.tokens.U101}`,
    baseUrl,
    requestId: 'f6-msg-redact',
    message: 'Check maintenance on 2026-12-20 and do not send my +91 98765 43210 or priya@example.com or pay@okhdfcbank',
    anthropicClient: inspectorClient,
  });
  const sentUserText = JSON.stringify(capturedMessages.messages);
  assert.match(sentUserText, /2026-12-20/);
  assert.ok(!sentUserText.includes('98765'));
  assert.ok(!sentUserText.includes('priya@example.com'));
  assert.ok(!sentUserText.includes('pay@okhdfcbank'));
});

test('F7: Payment order lifecycle reuses valid orders, honors earlier order captures, and flags duplicate captures for reconciliation', async () => {
  process.env.PAYMENT_SIMULATION_ENABLED = 'true';
  process.env.ALLOW_ISOLATED_DEMO_PAYMENTS = 'true';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'wh_sec_lifecycle_test';

  await Bill.create({
    billId: 'BILL_LIFE_1',
    ticketId: 'TK_LIFE_1',
    residentId: 'U101',
    apartmentId: 'APT001',
    blockId: 'B001',
    communityId: 'C001',
    serviceCharge: 1000,
    partsCharge: 0,
    totalAmount: 1000,
    paymentStatus: 'Pending',
  });

  // 1. First checkout creates order_1
  const firstOrder = (
    await request(app)
      .post('/api/bills/BILL_LIFE_1/create-order')
      .set('Authorization', `Bearer ${fx.tokens.U101}`)
  ).body.data;
  assert.ok(firstOrder.orderId);

  // 2. Repeated checkout without forceNewOrder reuses existing order_1 cleanly
  const reusedOrder = (
    await request(app)
      .post('/api/bills/BILL_LIFE_1/create-order')
      .set('Authorization', `Bearer ${fx.tokens.U101}`)
  ).body.data;
  assert.equal(reusedOrder.orderId, firstOrder.orderId);
  assert.equal(reusedOrder.reusedOrder, true);
  assert.equal(await PaymentAttempt.countDocuments({ billId: 'BILL_LIFE_1' }), 1);

  // 3. Explicit retry (forceNewOrder: true) creates order_2 while preserving order_1
  const secondOrder = (
    await request(app)
      .post('/api/bills/BILL_LIFE_1/create-order')
      .set('Authorization', `Bearer ${fx.tokens.U101}`)
      .send({ forceNewOrder: true })
  ).body.data;
  assert.notEqual(secondOrder.orderId, firstOrder.orderId);
  assert.equal(await PaymentAttempt.countDocuments({ billId: 'BILL_LIFE_1' }), 2);

  // 4. Delayed capture arriving on EARLIER order_1 settles BILL_LIFE_1 cleanly (NOT unmatchedOrder!)
  const sendWebhook = async (orderId, paymentId) => {
    const raw = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: paymentId, order_id: orderId, amount: 100000, currency: 'INR', status: 'captured' } } },
    });
    const sig = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex');
    return request(app)
      .post('/api/bills/webhook')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', sig)
      .send(raw);
  };

  const firstCaptureRes = await sendWebhook(firstOrder.orderId, 'pay_live_early_1');
  assert.equal(firstCaptureRes.status, 200);
  assert.equal(firstCaptureRes.body.data.processed, true);
  const settledBill = await Bill.findOne({ billId: 'BILL_LIFE_1' }).lean();
  assert.equal(settledBill.paymentStatus, 'Paid');
  assert.equal(settledBill.paymentId, 'pay_live_early_1');

  // 5. Second captured payment on order_2 does not overwrite settlement or vanish silently -> flagged for reconciliation
  const secondCaptureRes = await sendWebhook(secondOrder.orderId, 'pay_live_late_2');
  assert.equal(secondCaptureRes.status, 200);
  assert.equal(secondCaptureRes.body.data.alreadySettled, true);
  assert.equal(secondCaptureRes.body.data.duplicatePaymentRecorded, true);
  assert.equal(secondCaptureRes.body.data.reconciliationRequired, true);

  const attempt2 = await PaymentAttempt.findOne({ orderId: secondOrder.orderId }).lean();
  assert.equal(attempt2.status, 'DuplicateCapturedNeedsReconciliation');
  assert.equal(attempt2.paymentId, 'pay_live_late_2');
  const billRecCheck = await Bill.findOne({ billId: 'BILL_LIFE_1' }).lean();
  assert.equal(billRecCheck.paymentId, 'pay_live_early_1');
  assert.equal(billRecCheck.reconciliationRequired, true);
  assert.ok(await AuditLog.exists({ action: 'BILL_DUPLICATE_PAYMENT_RECONCILIATION', entityId: 'BILL_LIFE_1' }));
});

test('F8: Knowledge document write authorization separates community-wide reading from block-scoped mutations', async () => {
  // Create a second community C002 + admin to test cross-community FM isolation too
  await Community.create({ communityId: 'C002', name: 'Other Community', address: '200 Other St', totalBlocks: 1 });
  const c2Admin = await User.create({
    userId: 'U901', name: 'Other Admin', email: 'c2admin@test.safehome.local',
    password: 'Password@123', role: 'MAIN_ADMIN', communityId: 'C002', status: 'Active',
  });
  const c2AdminToken = signToken(c2Admin);

  const communityDoc = (
    await request(app)
      .post('/api/knowledge/documents')
      .set('Authorization', `Bearer ${fx.tokens.U001}`)
      .send({ title: 'Community General Bylaws', type: 'Policy', content: 'Quiet hours start at 10 PM daily across Green Valley.' })
  ).body.data;
  assert.equal(communityDoc.blockId, null);

  const blockADoc = (
    await request(app)
      .post('/api/knowledge/documents')
      .set('Authorization', `Bearer ${fx.tokens.U201}`)
      .send({ title: 'Block A Lift Key Policy', type: 'SOP', content: 'Block A lift service key sits with Block A concierge.' })
  ).body.data;
  assert.equal(blockADoc.blockId, 'B001');

  // Block Sub-Admin U201 CAN read community-wide doc, CAN update Block A doc, CANNOT patch/reindex/delete community-wide doc
  const listRes = await request(app).get('/api/knowledge/documents').set('Authorization', `Bearer ${fx.tokens.U201}`);
  assert.ok(listRes.body.data.some((d) => d.documentId === communityDoc.documentId));

  const patchComm = await request(app)
    .patch(`/api/knowledge/documents/${communityDoc.documentId}`)
    .set('Authorization', `Bearer ${fx.tokens.U201}`)
    .send({ content: 'Unauthorized community edit' });
  assert.equal(patchComm.status, 403);

  const reindexComm = await request(app)
    .post(`/api/knowledge/documents/${communityDoc.documentId}/reindex`)
    .set('Authorization', `Bearer ${fx.tokens.U201}`);
  assert.equal(reindexComm.status, 403);

  const delComm = await request(app)
    .delete(`/api/knowledge/documents/${communityDoc.documentId}`)
    .set('Authorization', `Bearer ${fx.tokens.U201}`);
  assert.equal(delComm.status, 403);

  // Block Sub-Admin cannot broaden blockId to null or another block during create or patch
  const createGlobal = await request(app)
    .post('/api/knowledge/documents')
    .set('Authorization', `Bearer ${fx.tokens.U201}`)
    .send({ title: 'Sneaky Global', type: 'Policy', blockId: null, content: 'Global injection attempt' });
  assert.equal(createGlobal.status, 403);

  const reassignBlock = await request(app)
    .patch(`/api/knowledge/documents/${blockADoc.documentId}`)
    .set('Authorization', `Bearer ${fx.tokens.U201}`)
    .send({ blockId: 'B002' });
  assert.equal(reassignBlock.status, 403);

  // Legitimate update & reindex on Block A doc succeeds and updates chunks cleanly
  const okUpdate = await request(app)
    .patch(`/api/knowledge/documents/${blockADoc.documentId}`)
    .set('Authorization', `Bearer ${fx.tokens.U201}`)
    .send({ content: 'Updated Block A lift maintenance key hangs in Box A2.' });
  assert.equal(okUpdate.status, 200);
  const updatedChunk = await KnowledgeChunk.findOne({ documentId: blockADoc.documentId }).lean();
  assert.match(updatedChunk.content, /Box A2/);

  // Facility Manager in C001 cannot update C002 doc
  const c2Doc = (
    await request(app)
      .post('/api/knowledge/documents')
      .set('Authorization', `Bearer ${c2AdminToken}`)
      .send({ title: 'C002 Policy', type: 'Policy', communityId: 'C002', content: 'C002 gate closes at midnight.' })
  ).body.data;
  const fmCrossComm = await request(app)
    .patch(`/api/knowledge/documents/${c2Doc.documentId}`)
    .set('Authorization', `Bearer ${fx.tokens.U401}`)
    .send({ content: 'Cross-community overwrite' });
  assert.equal(fmCrossComm.status, 404);
});

test('F9: Community isolation for Facility Manager & Security, plus blocking legacy_hash mode on knowledge/query', async () => {
  await Community.create({ communityId: 'C002', name: 'Community Two', address: '99 Second Rd', totalBlocks: 1 });
  await Block.create({ blockId: 'B900', name: 'Block Z', communityId: 'C002' });
  await Ticket.create([
    {
      ticketId: 'TK_C1_A', title: 'C1 A Leak', description: 'Pipe drip in Block A',
      residentId: 'U101', apartmentId: 'APT001', blockId: 'B001', communityId: 'C001', status: 'New',
      category: 'Plumbing', severity: 'Medium', safetyRisk: false, suggestedAction: 'Inspect pipe', humanApprovalRequired: false,
    },
    {
      ticketId: 'TK_C1_B', title: 'C1 B Lift', description: 'Lift rattle in Block B',
      residentId: 'U102', apartmentId: 'APT002', blockId: 'B002', communityId: 'C001', status: 'New',
      category: 'Lift', severity: 'High', safetyRisk: false, suggestedAction: 'Inspect lift', humanApprovalRequired: false,
    },
    {
      ticketId: 'TK_C2_Z', title: 'C2 Z Gate', description: 'Gate issue in Community 2',
      residentId: 'U902', apartmentId: 'APT900', blockId: 'B900', communityId: 'C002', status: 'New',
      category: 'Security', severity: 'Low', safetyRisk: false, suggestedAction: 'Inspect gate', humanApprovalRequired: false,
    },
  ]);

  // Facility Manager U401 (C001) sees B001 + B002 inside C001, NEVER C002
  const fmTickets = await request(app).get('/api/tickets').set('Authorization', `Bearer ${fx.tokens.U401}`);
  assert.equal(fmTickets.status, 200);
  const fmIds = fmTickets.body.data.map((t) => t.ticketId);
  assert.ok(fmIds.includes('TK_C1_A') && fmIds.includes('TK_C1_B'));
  assert.ok(!fmIds.includes('TK_C2_Z'));

  // Security U501 (C001, B001) sees C001/B001 ONLY, never B002 or C002
  const secTickets = await request(app).get('/api/tickets').set('Authorization', `Bearer ${fx.tokens.U501}`);
  assert.equal(secTickets.status, 200);
  const secIds = secTickets.body.data.map((t) => t.ticketId);
  assert.deepEqual(secIds, ['TK_C1_A']);

  // Knowledge query rejects legacy_hash for ALL users and rejects non-default modes for ordinary users
  const userLegacy = await request(app)
    .post('/api/knowledge/query')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({ question: 'water leak valve?', mode: 'legacy_hash' });
  assert.equal(userLegacy.status, 400);

  const adminLegacy = await request(app)
    .post('/api/knowledge/query')
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({ question: 'water leak valve?', mode: 'legacy_hash' });
  assert.equal(adminLegacy.status, 400);

  const userBm25 = await request(app)
    .post('/api/knowledge/query')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({ question: 'water leak valve?', mode: 'bm25' });
  assert.equal(userBm25.status, 403);

  await assert.rejects(() => retrieveKnowledge('water', 3, { mode: 'legacy_hash' }), /disabled in production queries/i);
});
