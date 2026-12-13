import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import request from 'supertest';
import app from '../server.js';
import AuditLog from '../models/AuditLog.js';
import Bill from '../models/Bill.js';
import ChatbotConfirmation from '../models/ChatbotConfirmation.js';
import Notice from '../models/Notice.js';
import { runAgentTurn } from '../ai/agent/agentRunner.js';
import { precheckTool } from '../ai/agent/tools.js';
import { claimConfirmation, createConfirmation } from '../ai/chatbot/confirmationStore.js';
import { signSimulationPayment } from '../services/paymentGatewayService.js';
import { connectTestDb, disconnectTestDb, seedBaselineFixtures } from './helpers/testDb.js';

let fx;
let httpServer;
let baseUrl;

before(async () => {
  await connectTestDb();
  await Bill.syncIndexes();
  httpServer = app.listen(0);
  await new Promise((resolve) => httpServer.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${httpServer.address().port}`;
});

beforeEach(async () => {
  process.env.PAYMENT_SIMULATION_ENABLED = 'true';
  process.env.ALLOW_ISOLATED_DEMO_PAYMENTS = 'true';
  fx = await seedBaselineFixtures();
  await Bill.create([
    {
      billId: 'BILL_R1',
      ticketId: 'TK_REG_1',
      residentId: 'U101',
      apartmentId: 'APT001',
      blockId: 'B001',
      communityId: 'C001',
      serviceCharge: 600,
      partsCharge: 150,
      totalAmount: 750,
      paymentStatus: 'Pending',
      billType: 'Repair',
    },
    {
      billId: 'BILL_R2',
      ticketId: 'TK_REG_2',
      residentId: 'U102',
      apartmentId: 'APT002',
      blockId: 'B002',
      communityId: 'C001',
      serviceCharge: 900,
      partsCharge: 100,
      totalAmount: 1000,
      paymentStatus: 'Pending',
      billType: 'Repair',
    },
  ]);
});

after(async () => {
  delete process.env.PAYMENT_SIMULATION_ENABLED;
  delete process.env.ALLOW_ISOLATED_DEMO_PAYMENTS;
  if (httpServer) {
    await new Promise((resolve) => httpServer.close(resolve));
  }
  await disconnectTestDb();
});

test('Agent Precheck RBAC Regression: blocks unauthorized create/update/delete/bulk_build BEFORE confirmation card', () => {
  const tech = { userId: 'U301', role: 'TECHNICIAN' };
  const sec = { userId: 'U501', role: 'SECURITY' };
  const subAdmin = { userId: 'U201', role: 'BLOCK_SUB_ADMIN' };

  assert.match(precheckTool(tech, 'delete_record', { resource: 'blocks', id: 'B001' }), /cannot delete blocks/i);
  assert.match(precheckTool(sec, 'create_record', { resource: 'notices', data: { title: 'X', message: 'Y' } }), /cannot create notices/i);
  assert.match(precheckTool(subAdmin, 'create_record', { resource: 'blocks', data: { name: 'Block C' } }), /cannot create blocks/i);
  assert.match(
    precheckTool(subAdmin, 'bulk_build', {
      nodes: [{ resource: 'blocks', count: 2, data: { name: 'B{n}' } }],
    }),
    /cannot create blocks/i
  );
});

test('Approval Security Regression: cross-user attempt, modified argsHash, rejected state, and provider failure', async () => {
  // 1. Direct ChatbotConfirmation cross-user and tampered argsHash checks
  const conf = await createConfirmation({
    userId: 'U201',
    conversationId: 'SESS_1',
    channel: 'AGENT',
    intent: 'AGENT_TOOL',
    toolName: 'create_record',
    actionKey: 'notices',
    entities: { resource: 'notices', data: { title: 'Original' } },
  });

  // Cross-user attempt (U101 cannot claim U201 confirmation)
  await assert.rejects(
    () =>
      claimConfirmation({
        confirmationId: conf.confirmationId,
        userId: 'U101',
        conversationId: 'SESS_1',
        expectedHash: conf.argsHash,
      }),
    /does not belong to the authenticated user session/i
  );

  // Modified approval arguments (different expectedHash rejected)
  await assert.rejects(
    () =>
      claimConfirmation({
        confirmationId: conf.confirmationId,
        userId: 'U201',
        conversationId: 'SESS_1',
        expectedHash: 'tampered_sha256_hash_value',
      }),
    /payload mismatch/i
  );

  // 2. Rejected / declined workflow via runAgentTurn marks REJECTED and cannot be replayed
  const mockCreateNotice = {
    messages: {
      create: async () => ({
        stop_reason: 'tool_use',
        usage: { input_tokens: 40, output_tokens: 20 },
        content: [
          {
            type: 'tool_use',
            id: 'toolu_rej_1',
            name: 'create_record',
            input: {
              resource: 'notices',
              data: { title: 'Declinable Notice', message: 'Test', targetType: 'Block', blockId: 'B001' },
              summary: 'Post block notice',
            },
          },
        ],
      }),
    },
  };

  const paused = await runAgentTurn({
    user: fx.users.U201,
    authorization: `Bearer ${fx.tokens.U201}`,
    baseUrl,
    requestId: 'reg-rej-1',
    message: 'Post a block notice',
    anthropicClient: mockCreateNotice,
  });
  assert.equal(paused.status, 'awaiting_approval');

  const item = paused.items[0];
  const afterDecline = {
    messages: {
      create: async () => ({
        stop_reason: 'end_turn',
        usage: { input_tokens: 30, output_tokens: 15 },
        content: [{ type: 'text', text: 'Okay, I cancelled that action.' }],
      }),
    },
  };

  const declinedOutcome = await runAgentTurn({
    user: fx.users.U201,
    authorization: `Bearer ${fx.tokens.U201}`,
    baseUrl,
    requestId: 'reg-rej-2',
    sessionId: paused.sessionId,
    decisions: [{ id: item.id, confirmationId: item.confirmationId, approved: false }],
    anthropicClient: afterDecline,
  });
  assert.equal(declinedOutcome.status, 'done');
  assert.equal(await Notice.countDocuments(), 0);

  const rejectedDoc = await ChatbotConfirmation.findOne({ confirmationId: item.confirmationId }).lean();
  assert.equal(rejectedDoc.status, 'REJECTED');

  // Trying to replay a rejected confirmation directly throws 409
  await assert.rejects(
    () =>
      claimConfirmation({
        confirmationId: item.confirmationId,
        userId: 'U201',
        conversationId: paused.sessionId,
      }),
    /current state: REJECTED/i
  );

  // 3. Claude provider failure propagates clean error and rolls back dangling turn
  const failingProvider = {
    messages: {
      create: async () => {
        const err = new Error('Rate limit exceeded');
        err.status = 429;
        throw err;
      },
    },
  };
  await assert.rejects(
    () =>
      runAgentTurn({
        user: fx.users.U201,
        authorization: `Bearer ${fx.tokens.U201}`,
        baseUrl,
        requestId: 'reg-fail-429',
        message: 'Check open tickets',
        anthropicClient: failingProvider,
      }),
    /Rate limit exceeded/i
  );
});

test('Payment Atomicity & Audit Regression: concurrent checkout race, DB-level unique paymentId, and privileged settlement audit', async () => {
  const order1 = (
    await request(app)
      .post('/api/bills/BILL_R1/create-order')
      .set('Authorization', `Bearer ${fx.tokens.U101}`)
  ).body.data;

  // Concurrent double checkout verification on BILL_R1 -> strictly 1 succeeds (200), 1 fails (409)
  const payload1 = {
    orderId: order1.orderId,
    paymentId: order1.simulatedPaymentId,
    signature: order1.simulationSignature,
    amount: order1.amount,
    currency: 'INR',
  };
  const [c1, c2] = await Promise.all([
    request(app).post('/api/bills/BILL_R1/verify-payment').set('Authorization', `Bearer ${fx.tokens.U101}`).send(payload1),
    request(app).post('/api/bills/BILL_R1/verify-payment').set('Authorization', `Bearer ${fx.tokens.U101}`).send(payload1),
  ]);
  const statuses = [c1.status, c2.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 409]);

  // DB-level unique sparse index check: forcing a duplicate paymentId across BILL_R2 rejects with E11000
  await assert.rejects(
    () => Bill.updateOne({ billId: 'BILL_R2' }, { $set: { paymentId: order1.simulatedPaymentId } }),
    /E11000|duplicate key/i
  );

  // Manual privileged bill settlement creates detailed transition AuditLog
  const manualRes = await request(app)
    .patch('/api/bills/BILL_R2/status')
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({ status: 'Paid', paymentMethod: 'Society Office Cheque' });
  assert.equal(manualRes.status, 200);

  const audit = await AuditLog.findOne({ action: 'BILL_STATUS_UPDATED', entityId: 'BILL_R2' }).lean();
  assert.ok(audit);
  assert.match(audit.message, /Pending to Paid/);
  assert.match(audit.message, /MAIN_ADMIN/);
});
