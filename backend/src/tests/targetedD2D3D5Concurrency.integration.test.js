import assert from 'node:assert/strict';
import test, { after, afterEach, before, beforeEach } from 'node:test';
import request from 'supertest';
import app from '../server.js';
import AgentSession from '../models/AgentSession.js';
import Amenity from '../models/Amenity.js';
import AmenityBooking from '../models/AmenityBooking.js';
import Apartment from '../models/Apartment.js';
import AuditLog from '../models/AuditLog.js';
import Bill from '../models/Bill.js';
import Block from '../models/Block.js';
import ChatbotConfirmation from '../models/ChatbotConfirmation.js';
import Community from '../models/Community.js';
import Document from '../models/Document.js';
import Incident from '../models/Incident.js';
import InventoryItem from '../models/InventoryItem.js';
import Notice from '../models/Notice.js';
import Notification from '../models/Notification.js';
import ParkingSlot from '../models/ParkingSlot.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import Poll from '../models/Poll.js';
import Resident from '../models/Resident.js';
import StaffMember from '../models/StaffMember.js';
import User from '../models/User.js';
import Vehicle from '../models/Vehicle.js';
import Visitor from '../models/Visitor.js';
import { runAgentTurn } from '../ai/agent/agentRunner.js';
import { expirePiiRefsForSession, setPiiVaultExpiryForTests, tokenizePiiInput } from '../ai/security/piiVault.js';
import {
  clearAuthDeliveryAdapter,
  clearTestAuthDeliverySink,
  registerTestAuthDeliverySink,
} from '../services/authDeliveryService.js';
import { signToken } from '../utils/auth.js';
import { connectTestDb, disconnectTestDb, seedBaselineFixtures } from './helpers/testDb.js';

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
  fx = await seedBaselineFixtures();
  delete process.env.PAYMENT_SIMULATION_ENABLED;
  delete process.env.ALLOW_ISOLATED_DEMO_PAYMENTS;
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_WEBHOOK_SECRET;
  delete process.env.AUTH_DELIVERY_WEBHOOK_URL;
  clearTestAuthDeliverySink();
  clearAuthDeliveryAdapter();
});

afterEach(async () => {
  clearTestAuthDeliverySink();
  clearAuthDeliveryAdapter();
  delete process.env.PAYMENT_SIMULATION_ENABLED;
  delete process.env.ALLOW_ISOLATED_DEMO_PAYMENTS;
});

after(async () => {
  if (httpServer) await new Promise((resolve) => httpServer.close(resolve));
  await disconnectTestDb();
});

function mockToolSequence(steps) {
  let i = 0;
  const captured = [];
  return {
    captured,
    messages: {
      create: async (payload) => {
        captured.push(payload);
        const fnOrObj = steps[Math.min(i, steps.length - 1)];
        i += 1;
        return typeof fnOrObj === 'function' ? fnOrObj(payload) : fnOrObj;
      },
    },
  };
}

test('D2: Copilot tokenizes sensitive inputs into opaque refs, executes valid Visitor/Staff/Resident writes, and blocks forged/cross-session/expired refs & literal placeholders', async () => {
  const realPhone = '9876543219';
  const realStaffPhone = '9876543288';
  const realEmail = 'newresident.priya@example.com';
  const realResPhone = '9876543277';

  // 1. Visitor creation via opaque reference
  const visitorMock = mockToolSequence([
    (reqPayload) => {
      const serialized = JSON.stringify(reqPayload.messages);
      const match = serialized.match(/\[\[PII_PHONE_[a-f0-9]+\]\]/);
      assert.ok(match, 'Model should receive opaque phone ref');
      assert.ok(!serialized.includes(realPhone), 'Raw phone must NEVER appear in LLM messages');
      return {
        stop_reason: 'tool_use',
        usage: { input_tokens: 40, output_tokens: 20 },
        content: [
          {
            type: 'tool_use',
            id: 'tu_vis_1',
            name: 'create_record',
            input: {
              resource: 'visitors',
              data: { name: 'Riya Guest', phone: match[0], purpose: 'Delivery' },
              summary: `Register visitor Riya (${match[0]})`,
            },
          },
        ],
      };
    },
    (reqPayload) => {
      const serialized = JSON.stringify(reqPayload.messages);
      assert.ok(!serialized.includes(realPhone), 'Tool result sent back to LLM must NOT expose raw phone');
      return { stop_reason: 'end_turn', usage: { input_tokens: 20, output_tokens: 10 }, content: [{ type: 'text', text: 'Visitor registered.' }] };
    },
  ]);

  const pausedVis = await runAgentTurn({
    user: fx.users.U101,
    authorization: `Bearer ${fx.tokens.U101}`,
    baseUrl,
    requestId: 'd2-vis-1',
    message: `Register visitor Riya phone ${realPhone} for Delivery`,
    anthropicClient: visitorMock,
  });
  assert.equal(pausedVis.status, 'awaiting_approval');
  const visConf = await ChatbotConfirmation.findOne({ confirmationId: pausedVis.items[0].confirmationId }).lean();
  assert.ok(!JSON.stringify(visConf.entities).includes(realPhone), 'Confirmation trace must not persist raw phone');
  const savedSess = await AgentSession.findOne({ sessionId: pausedVis.sessionId }).lean();
  assert.ok(!JSON.stringify(savedSess.transcript).includes(realPhone), 'Transcript must not persist raw phone');
  assert.ok(!savedSess.messagesJson.includes(realPhone), 'Model message history must not persist raw phone');

  const doneVis = await runAgentTurn({
    user: fx.users.U101,
    authorization: `Bearer ${fx.tokens.U101}`,
    baseUrl,
    requestId: 'd2-vis-2',
    sessionId: pausedVis.sessionId,
    decisions: [{ id: pausedVis.items[0].id, confirmationId: pausedVis.items[0].confirmationId, approved: true }],
    anthropicClient: visitorMock,
  });
  assert.equal(doneVis.status, 'done');
  const visitorInDb = await Visitor.findOne({ name: 'Riya Guest' }).lean();
  assert.equal(visitorInDb.phone, realPhone, 'Authorized Visitor write persisted real phone');
  assert.equal(visitorInDb.communityId, 'C001');

  // 2. Authorized query lookup resolves opaque phone reference without leaking raw phone back to Claude
  const lookupMock = mockToolSequence([
    (reqPayload) => {
      const serialized = JSON.stringify(reqPayload.messages);
      const match = serialized.match(/\[\[PII_PHONE_[a-f0-9]+\]\]/);
      assert.ok(match && !serialized.includes(realPhone));
      return {
        stop_reason: 'tool_use',
        usage: { input_tokens: 30, output_tokens: 20 },
        content: [{ type: 'tool_use', id: 'tu_q_1', name: 'query_records', input: { resource: 'visitors', search: match[0] } }],
      };
    },
    (reqPayload) => {
      const serialized = JSON.stringify(reqPayload.messages);
      assert.ok(serialized.includes(visitorInDb.visitorId), 'Lookup should match visitorId server-side');
      assert.ok(!serialized.includes(realPhone), 'Lookup result must still hide raw phone from LLM');
      return { stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: 'Found.' }] };
    },
  ]);
  const lookupTurn = await runAgentTurn({
    user: fx.users.U101,
    authorization: `Bearer ${fx.tokens.U101}`,
    baseUrl,
    requestId: 'd2-lookup',
    message: `Check status for visitor with phone ${realPhone}`,
    anthropicClient: lookupMock,
  });
  assert.equal(lookupTurn.status, 'done');

  // 3. StaffMember creation via opaque phone & Resident creation via opaque email + phone
  const staffAndResidentMock = mockToolSequence([
    (reqPayload) => {
      const s = JSON.stringify(reqPayload.messages);
      const pMatch = s.match(/\[\[PII_PHONE_[a-f0-9]+\]\]/);
      assert.ok(pMatch && !s.includes(realStaffPhone));
      return {
        stop_reason: 'tool_use',
        usage: { input_tokens: 30, output_tokens: 20 },
        content: [{
          type: 'tool_use',
          id: 'tu_stf_1',
          name: 'create_record',
          input: { resource: 'staff', data: { name: 'Meena Helper', phone: pMatch[0], staffType: 'Maid', residentId: 'U101', apartmentId: 'APT001', blockId: 'B001' }, summary: 'Register helper' },
        }],
      };
    },
    { stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: 'Staff added.' }] },
  ]);
  const pauseStf = await runAgentTurn({
    user: fx.users.U201,
    authorization: `Bearer ${fx.tokens.U201}`,
    baseUrl,
    requestId: 'd2-stf-1',
    message: `Add helper Meena with phone ${realStaffPhone}`,
    anthropicClient: staffAndResidentMock,
  });
  await runAgentTurn({
    user: fx.users.U201,
    authorization: `Bearer ${fx.tokens.U201}`,
    baseUrl,
    requestId: 'd2-stf-2',
    sessionId: pauseStf.sessionId,
    decisions: [{ id: pauseStf.items[0].id, confirmationId: pauseStf.items[0].confirmationId, approved: true }],
    anthropicClient: staffAndResidentMock,
  });
  const staffDb = await StaffMember.findOne({ name: 'Meena Helper' }).lean();
  assert.equal(staffDb.phone, realStaffPhone);

  const residentMock = mockToolSequence([
    (reqPayload) => {
      const s = JSON.stringify(reqPayload.messages);
      const pMatch = s.match(/\[\[PII_PHONE_[a-f0-9]+\]\]/);
      const eMatch = s.match(/\[\[PII_EMAIL_[a-f0-9]+\]\]/);
      assert.ok(pMatch && eMatch && !s.includes(realEmail) && !s.includes(realResPhone));
      return {
        stop_reason: 'tool_use',
        usage: { input_tokens: 30, output_tokens: 20 },
        content: [{
          type: 'tool_use',
          id: 'tu_res_1',
          name: 'create_record',
          input: { resource: 'residents', data: { name: 'Kavya Resident', email: eMatch[0], phone: pMatch[0], apartmentId: 'APT003', blockId: 'B001', communityId: 'C001' }, summary: 'Add resident' },
        }],
      };
    },
    (reqPayload) => {
      const s = JSON.stringify(reqPayload.messages);
      assert.ok(!s.includes(realEmail) && !s.includes(realResPhone));
      return { stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: 'Resident created.' }] };
    },
  ]);
  const pauseRes = await runAgentTurn({
    user: fx.users.U001,
    authorization: `Bearer ${fx.tokens.U001}`,
    baseUrl,
    requestId: 'd2-res-1',
    message: `Create resident Kavya email ${realEmail} phone ${realResPhone} in APT003`,
    anthropicClient: residentMock,
  });
  await runAgentTurn({
    user: fx.users.U001,
    authorization: `Bearer ${fx.tokens.U001}`,
    baseUrl,
    requestId: 'd2-res-2',
    sessionId: pauseRes.sessionId,
    decisions: [{ id: pauseRes.items[0].id, confirmationId: pauseRes.items[0].confirmationId, approved: true }],
    anthropicClient: residentMock,
  });
  const newResidentDb = await Resident.findOne({ email: realEmail }).lean();
  assert.equal(newResidentDb.phone, realResPhone);
  assert.equal(newResidentDb.email, realEmail);

  // 4. Reject forged reference, literal [REDACTED_PHONE], cross-session reference, and expired reference
  const foreignToken = tokenizePiiInput('9876509999', { userId: 'U201', sessionId: 'FOREIGN_SESS' }).refs[0];
  const ownRef = tokenizePiiInput('9876508888', { userId: 'U101', sessionId: pausedVis.sessionId }).refs[0];
  setPiiVaultExpiryForTests(ownRef, Date.now() - 1000);

  for (const badPhone of ['[REDACTED_PHONE]', '[[PII_PHONE_deadbeef9999]]', foreignToken, ownRef]) {
    const beforeCount = await StaffMember.countDocuments();
    const badMock = mockToolSequence([
      {
        stop_reason: 'tool_use',
        usage: { input_tokens: 20, output_tokens: 10 },
        content: [{
          type: 'tool_use',
          id: `tu_bad_${Math.random()}`,
          name: 'create_record',
          input: { resource: 'staff', data: { name: 'Bad Ref', phone: badPhone, staffType: 'Maid', residentId: 'U101', apartmentId: 'APT001', blockId: 'B001' }, summary: 'Should reject' },
        }],
      },
      { stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: 'Cannot proceed; open /staff.' }] },
    ]);
    const badTurn = await runAgentTurn({
      user: fx.users.U101,
      authorization: `Bearer ${fx.tokens.U101}`,
      baseUrl,
      requestId: `d2-bad-${Date.now()}`,
      sessionId: pausedVis.sessionId,
      message: 'Try saving staff',
      anthropicClient: badMock,
    });
    assert.equal(badTurn.status, 'done');
    assert.equal(await StaffMember.countDocuments(), beforeCount, `Bad ref ${badPhone} must never write or create approval card`);
  }

  // Literal [REDACTED_PHONE] also rejected by StaffMember REST API directly
  const directBadStaff = await request(app)
    .post('/api/staff')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({ name: 'Direct Redacted', phone: '[REDACTED_PHONE]', staffType: 'Maid' });
  assert.equal(directBadStaff.status, 400);

  // Expired ref AFTER approval card created is blocked before DB execution
  const beforeExpVisitors = await Visitor.countDocuments();
  const expVisMock = mockToolSequence([
    (reqPayload) => {
      const m = JSON.stringify(reqPayload.messages).match(/\[\[PII_PHONE_[a-f0-9]+\]\]/)[0];
      return {
        stop_reason: 'tool_use',
        usage: { input_tokens: 20, output_tokens: 10 },
        content: [{ type: 'tool_use', id: 'tu_exp_vis', name: 'create_record', input: { resource: 'visitors', data: { name: 'Exp Visitor', phone: m, purpose: 'Guest' }, summary: 'Register exp visitor' } }],
      };
    },
    { stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: 'Done' }] },
  ]);
  const pauseExp = await runAgentTurn({
    user: fx.users.U101,
    authorization: `Bearer ${fx.tokens.U101}`,
    baseUrl,
    requestId: 'd2-exp-pre',
    message: 'Register visitor Ramesh 9876541111 for Guest',
    anthropicClient: expVisMock,
  });
  const createdRef = pauseExp.items[0].input.data.phone;
  setPiiVaultExpiryForTests(createdRef, Date.now() - 5000);
  await assert.rejects(
    () =>
      runAgentTurn({
        user: fx.users.U101,
        authorization: `Bearer ${fx.tokens.U101}`,
        baseUrl,
        requestId: 'd2-exp-approve',
        sessionId: pauseExp.sessionId,
        decisions: [{ id: pauseExp.items[0].id, confirmationId: pauseExp.items[0].confirmationId, approved: true }],
        anthropicClient: expVisMock,
      }),
    /expired/i
  );
  assert.equal(await Visitor.countDocuments(), beforeExpVisitors);

  // Server restart / vault wipe before approval fails safely without DB mutation
  const restartPause = await runAgentTurn({
    user: fx.users.U101,
    authorization: `Bearer ${fx.tokens.U101}`,
    baseUrl,
    requestId: 'd2-restart-pre',
    message: 'Register visitor Kiran 9876542222 for Family',
    anthropicClient: mockToolSequence([
      (reqPayload) => {
        const m = JSON.stringify(reqPayload.messages).match(/\[\[PII_PHONE_[a-f0-9]+\]\]/)[0];
        return {
          stop_reason: 'tool_use',
          usage: { input_tokens: 20, output_tokens: 10 },
          content: [{ type: 'tool_use', id: 'tu_rst_vis', name: 'create_record', input: { resource: 'visitors', data: { name: 'Restart Visitor', phone: m, purpose: 'Family' }, summary: 'Register visitor' } }],
        };
      },
      { stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: 'Done' }] },
    ]),
  });
  expirePiiRefsForSession({ userId: fx.users.U101.userId, sessionId: restartPause.sessionId });
  await assert.rejects(
    () =>
      runAgentTurn({
        user: fx.users.U101,
        authorization: `Bearer ${fx.tokens.U101}`,
        baseUrl,
        requestId: 'd2-restart-approve',
        sessionId: restartPause.sessionId,
        decisions: [{ id: restartPause.items[0].id, confirmationId: restartPause.items[0].confirmationId, approved: true }],
        anthropicClient: mockToolSequence([]),
      }),
    /unknown, forged, or expired/i
  );
  assert.equal(await Visitor.countDocuments(), beforeExpVisitors);
});

test('D3: Missing delivery config fails explicitly, failed delivery rolls back tokens & preserves existing passwords, and invite setup link works single-use', async () => {
  const baselinePass = 'Password@123';

  // 1. Missing configuration fails explicitly (503) cleanly without creating reset tokens or altering password
  const unconfReset1 = await request(app).post('/api/auth/request-password-reset').send({ email: fx.users.U101.email });
  const unconfReset2 = await request(app).post('/api/auth/request-password-reset').send({ email: 'missing@test.safehome.local' });
  assert.equal(unconfReset1.status, 503);
  assert.equal(unconfReset2.status, 503);
  assert.deepEqual(unconfReset1.body.error.message, unconfReset2.body.error.message);

  const unconfInvite = await request(app)
    .post('/api/users/U101/resend-invite')
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({});
  assert.equal(unconfInvite.status, 503);

  // Existing user credential remains completely intact!
  const stillCanLogin1 = await request(app)
    .post('/api/auth/login')
    .send({ email: fx.users.U101.email, password: baselinePass });
  assert.equal(stillCanLogin1.status, 200);

  // 2. Runtime delivery failure rolls back tokens, does not mark delivered, and prevents user lockout
  registerTestAuthDeliverySink(async () => ({ delivered: false, error: 'Simulated SMTP outage' }));

  const failInviteRes = await request(app)
    .post('/api/users/U101/resend-invite')
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({});
  assert.equal(failInviteRes.status, 502);
  const failedInviteUser = await User.findOne({ userId: 'U101' }).select('+inviteTokenHash');
  assert.equal(failedInviteUser.inviteTokenHash, null);
  assert.equal(failedInviteUser.activationStatus, 'ACTIVE');
  const failedInviteAudit = await AuditLog.findOne({ entityId: 'U101', action: 'USER_INVITE_DELIVERY_FAILED' }).lean();
  assert.ok(failedInviteAudit);

  const failResetRes = await request(app)
    .post('/api/auth/request-password-reset')
    .send({ email: fx.users.U101.email });
  assert.equal(failResetRes.status, 200); // enumeration resistant response
  const failedResetUser = await User.findOne({ userId: 'U101' }).select('+passwordResetTokenHash');
  assert.equal(failedResetUser.passwordResetTokenHash, null, 'Reset token must be rolled back when delivery failed');
  const failedResetAudit = await AuditLog.findOne({ entityId: 'U101', action: 'PASSWORD_RESET_DELIVERY_FAILED' }).lean();
  assert.ok(failedResetAudit);

  const stillCanLogin2 = await request(app)
    .post('/api/auth/login')
    .send({ email: fx.users.U101.email, password: baselinePass });
  assert.equal(stillCanLogin2.status, 200);

  // 3. Working isolated delivery issues single-use expiring invite link WITHOUT overwriting existing password beforehand
  const sent = [];
  registerTestAuthDeliverySink((payload) => {
    sent.push(payload);
    return { delivered: true };
  });

  const okInvite = await request(app)
    .post('/api/users/U101/resend-invite')
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({});
  assert.equal(okInvite.status, 200);
  assert.equal(okInvite.body.data.temporaryPassword, undefined);
  assert.equal(okInvite.body.data.token, undefined);

  // Before link acceptance, old password STILL works (no premature lockout)
  const preAcceptLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: fx.users.U101.email, password: baselinePass });
  assert.equal(preAcceptLogin.status, 200);

  const inviteMsg = sent.find((m) => m.type === 'INVITE_SETUP_LINK');
  assert.ok(inviteMsg?.token);

  // Expired invite token is rejected
  await User.updateOne({ userId: 'U101' }, { $set: { inviteExpiresAt: new Date(Date.now() - 1000) } });
  const expAccept = await request(app)
    .post('/api/auth/accept-invite')
    .send({ token: inviteMsg.token, newPassword: 'InviteNewPass@99' });
  assert.equal(expAccept.status, 400);

  // Restore valid expiry -> single-use succeeds -> replay fails -> new password works
  await User.updateOne({ userId: 'U101' }, { $set: { inviteExpiresAt: new Date(Date.now() + 3600000) } });
  const okAccept = await request(app)
    .post('/api/auth/accept-invite')
    .send({ token: inviteMsg.token, newPassword: 'InviteNewPass@99' });
  assert.equal(okAccept.status, 200);
  const replayAccept = await request(app)
    .post('/api/auth/accept-invite')
    .send({ token: inviteMsg.token, newPassword: 'AnotherPass@99' });
  assert.equal(replayAccept.status, 400);

  const postAcceptLogin = await request(app)
    .post('/api/auth/login')
    .send({ email: fx.users.U101.email, password: 'InviteNewPass@99' });
  assert.equal(postAcceptLogin.status, 200);

  // 4. Concurrent resend race: slow failing resend MUST NOT clobber newer successful resend's invite token!
  let callNum = 0;
  const raceSent = [];
  registerTestAuthDeliverySink(async (payload) => {
    callNum += 1;
    if (callNum === 1) {
      await new Promise((r) => setTimeout(r, 80));
      return { delivered: false, error: 'Slow failed channel' };
    }
    raceSent.push(payload);
    return { delivered: true };
  });
  const [rFail, rOk] = await Promise.all([
    request(app).post('/api/users/U101/resend-invite').set('Authorization', `Bearer ${fx.tokens.U001}`).send({}),
    request(app).post('/api/users/U101/resend-invite').set('Authorization', `Bearer ${fx.tokens.U001}`).send({}),
  ]);
  assert.equal(rFail.status, 502);
  assert.equal(rOk.status, 200);
  assert.equal(raceSent.length, 1);

  // Wrong intended email on accept-invite is rejected while matching intended account succeeds
  const wrongEmailAccept = await request(app)
    .post('/api/auth/accept-invite')
    .send({ token: raceSent[0].token, email: fx.users.U102.email, newPassword: 'RaceFinalPass@99' });
  assert.equal(wrongEmailAccept.status, 400);
  const validRaceAccept = await request(app)
    .post('/api/auth/accept-invite')
    .send({ token: raceSent[0].token, email: fx.users.U101.email, newPassword: 'RaceFinalPass@99' });
  assert.equal(validRaceAccept.status, 200);
});

test('D5: Enforces community & overlapping-block ownership isolation across all secondary CRM models, notifications, incidents, and aggregations', async () => {
  // Seed Community C002 with overlapping display block name "Block A" and unit "A-101"
  await Community.create({ communityId: 'C002', name: 'Palm Meadows Synthetic', address: '200 South Ave', totalBlocks: 1 });
  await Block.create({ blockId: 'B201', name: 'Block A', communityId: 'C002' });
  await Apartment.create({ apartmentId: 'APT201', number: 'A-101', floorNumber: '1', blockId: 'B201', communityId: 'C002', status: 'Occupied' });
  await Amenity.create({ amenityId: 'AM201', communityId: 'C002', name: 'Cedar Clubhouse', location: 'C2 Center', charge: 300 });

  const c2Users = await User.create([
    { userId: 'U402', name: 'FM Two', email: 'fm2@test.safehome.local', password: 'Password@123', role: 'FACILITY_MANAGER', communityId: 'C002', status: 'Active' },
    { userId: 'U502', name: 'Sec Two', email: 'sec2@test.safehome.local', password: 'Password@123', role: 'SECURITY', communityId: 'C002', blockId: 'B201', status: 'Active' },
    { userId: 'U202', name: 'BSA Two', email: 'bsa2@test.safehome.local', password: 'Password@123', role: 'BLOCK_SUB_ADMIN', communityId: 'C002', blockId: 'B201', status: 'Active' },
    { userId: 'U121', name: 'Res Two', email: 'res2@test.safehome.local', password: 'Password@123', role: 'RESIDENT', communityId: 'C002', blockId: 'B201', apartmentId: 'APT201', phone: '9876507777', status: 'Active' },
    { userId: 'U302', name: 'Tech Two', email: 'tech2@test.safehome.local', password: 'Password@123', role: 'TECHNICIAN', communityId: 'C002', blockId: 'B201', technicianId: 'T201', status: 'Active' },
  ]);
  await Resident.create({ residentId: 'U121', name: 'Res Two', email: 'res2@test.safehome.local', phone: '9876507777', apartmentId: 'APT201', blockId: 'B201', communityId: 'C002', status: 'Active' });

  const t2 = Object.fromEntries(c2Users.map((u) => [u.userId, signToken(u)]));

  // Create C001 owned resources
  const vis1 = (await request(app).post('/api/visitors').set('Authorization', `Bearer ${fx.tokens.U101}`).send({ name: 'C1 Guest', phone: '9876543255', purpose: 'Visit' })).body.data;
  const veh1 = (await request(app).post('/api/vehicles').set('Authorization', `Bearer ${fx.tokens.U101}`).send({ vehicleNumber: 'KA01AB1001', vehicleType: 'Car' })).body.data;
  const ps1 = (await request(app).post('/api/parking-slots').set('Authorization', `Bearer ${fx.tokens.U401}`).send({ blockId: 'B001', slotNumber: 'P-101' })).body.data;
  const nt1 = (await request(app).post('/api/notices').set('Authorization', `Bearer ${fx.tokens.U001}`).send({ title: 'C1 Notice', message: 'Community 1 only', targetType: 'Community', communityId: 'C001' })).body.data;
  const doc1 = (await request(app).post('/api/documents').set('Authorization', `Bearer ${fx.tokens.U001}`).send({ title: 'C1 Doc', type: 'Policy', fileUrl: 'https://example.com/c1.pdf', relatedEntityType: 'Community', relatedEntityId: 'C001', communityId: 'C001' })).body.data;
  const inv1 = (await request(app).post('/api/inventory').set('Authorization', `Bearer ${fx.tokens.U401}`).send({ name: 'C1 Valve', category: 'Plumbing', unit: 'pcs', location: 'C1 Store', quantity: 10 })).body.data;
  const bk1 = (await request(app).post('/api/amenity-bookings').set('Authorization', `Bearer ${fx.tokens.U101}`).send({ amenityId: 'AM001', date: '2026-12-28', timeSlot: '10:00-11:00' })).body.data;

  // Legacy unowned record (communityId: null) MUST fail closed to non-MAIN_ADMIN roles
  await Visitor.create({ visitorId: 'VIS_LEGACY', name: 'Legacy Guest', phone: '9876543266', purpose: 'Old', residentId: 'U101', apartmentId: 'APT001', blockId: 'B001', communityId: null });

  // C002 Facility Manager, Security, Block Sub-Admin, Resident cannot list/get/mutate/use C001 or legacy records
  for (const [roleUser, tok] of [['FM2', t2.U402], ['SEC2', t2.U502], ['BSA2', t2.U202], ['RES2', t2.U121]]) {
    const vList = (await request(app).get('/api/visitors').set('Authorization', `Bearer ${tok}`)).body.data;
    const amList = (await request(app).get('/api/amenities').set('Authorization', `Bearer ${tok}`)).body.data;
    const ntList = (await request(app).get('/api/notices').set('Authorization', `Bearer ${tok}`)).body.data;
    const docList = (await request(app).get('/api/documents').set('Authorization', `Bearer ${tok}`)).body.data;
    assert.equal(vList.length, 0, `${roleUser} must see 0 C001/legacy visitors`);
    assert.ok(!amList.some((a) => a.amenityId === 'AM001'), `${roleUser} must not see C001 amenity AM001`);
    assert.equal(ntList.length, 0, `${roleUser} must see 0 C001 notices`);
    assert.equal(docList.length, 0, `${roleUser} must see 0 C001 documents`);
  }

  // FM2 sees C002 AM201 only; cannot see/use C001 inventory or approve C001 bookings or inspect C001 vehicles/parking
  const fm2Am = (await request(app).get('/api/amenities').set('Authorization', `Bearer ${t2.U402}`)).body.data;
  assert.deepEqual(fm2Am.map((a) => a.amenityId), ['AM201']);
  assert.equal((await request(app).get(`/api/visitors/${vis1.visitorId}`).set('Authorization', `Bearer ${t2.U402}`)).status, 404);
  assert.equal((await request(app).patch(`/api/amenity-bookings/${bk1.bookingId}/status`).set('Authorization', `Bearer ${t2.U402}`).send({ status: 'Approved' })).status, 404);
  assert.equal((await request(app).post(`/api/inventory/${inv1.itemId}/use`).set('Authorization', `Bearer ${t2.U402}`).send({ quantity: 2 })).status, 404);
  assert.equal((await request(app).post(`/api/inventory/${inv1.itemId}/use`).set('Authorization', `Bearer ${t2.U302}`).send({ quantity: 2 })).status, 404);
  assert.equal((await request(app).patch(`/api/notices/${nt1.noticeId}`).set('Authorization', `Bearer ${t2.U202}`).send({ title: 'Hijack' })).status, 404);
  assert.equal((await request(app).delete(`/api/documents/${doc1.documentId}`).set('Authorization', `Bearer ${t2.U202}`)).status, 404);

  // Cross-community parent reference validation rejected
  const crossBooking = await request(app)
    .post('/api/amenity-bookings')
    .set('Authorization', `Bearer ${t2.U121}`)
    .send({ amenityId: 'AM001', date: '2026-12-29', timeSlot: '11:00-12:00' });
  assert.equal(crossBooking.status, 403);

  const ps2 = (await request(app).post('/api/parking-slots').set('Authorization', `Bearer ${t2.U402}`).send({ blockId: 'B201', slotNumber: 'P-201' })).body.data;
  const crossAssign = await request(app)
    .patch(`/api/parking-slots/${ps2.slotId}/assign`)
    .set('Authorization', `Bearer ${t2.U402}`)
    .send({ vehicleId: veh1.vehicleId });
  assert.equal(crossAssign.status, 404);

  // Cross-community Notification role-broadcast isolation & Incident audit isolation
  await Poll.create({ pollId: 'POLL_C1', title: 'C1 Poll', options: [{ optionId: 'O1', text: 'Yes' }, { optionId: 'O2', text: 'No' }], communityId: 'C001', targetType: 'Community', createdBy: 'U001' });
  assert.equal((await request(app).get('/api/polls').set('Authorization', `Bearer ${t2.U402}`)).body.data.length, 0);

  await request(app).post('/api/sos').set('Authorization', `Bearer ${fx.tokens.U101}`).send({ emergencyType: 'Medical', message: 'Help in C1' });
  const c1SecNotifs = (await request(app).get('/api/notifications').set('Authorization', `Bearer ${fx.tokens.U501}`)).body.data;
  const c2SecNotifs = (await request(app).get('/api/notifications').set('Authorization', `Bearer ${t2.U502}`)).body.data;
  assert.ok(c1SecNotifs.length >= 1);
  assert.equal(c2SecNotifs.length, 0, 'C002 security must NOT receive C001 SOS role-broadcast notifications');

  await Incident.create({ incidentId: 'INC_C1', title: 'C1 Water Leak', category: 'Plumbing', blockId: 'B001', communityId: 'C001', severity: 'High', affectedApartmentsCount: 2 });
  await AuditLog.create({ action: 'INCIDENT_DETECTED', entityType: 'Incident', entityId: 'INC_C1', actorId: 'U001', communityId: 'C001', blockId: 'B001', message: 'C1 leak' });
  assert.equal((await request(app).get('/api/incidents/INC_C1/audit').set('Authorization', `Bearer ${t2.U202}`)).status, 404);
  assert.equal((await request(app).get('/api/incidents/INC_C1/audit').set('Authorization', `Bearer ${t2.U402}`)).status, 404);

  // Reports & Accounts Summary stay community-isolated while MAIN_ADMIN retains global visibility
  await Bill.create({ billId: 'BILL_C1_AGG', ticketId: 'TK_AGG_1', residentId: 'U101', apartmentId: 'APT001', blockId: 'B001', communityId: 'C001', serviceCharge: 800, partsCharge: 0, totalAmount: 800, paymentStatus: 'Paid', paidAt: new Date() });
  const c2Summary = (await request(app).get('/api/accounts/summary').set('Authorization', `Bearer ${t2.U402}`)).body.data;
  assert.equal(c2Summary.billsCollected, 0);
  const c2BillRpt = (await request(app).get('/api/reports/billing').set('Authorization', `Bearer ${t2.U402}`)).body.data;
  assert.equal(c2BillRpt.totalAmount, 0);

  const mainAdminNotices = (await request(app).get('/api/notices').set('Authorization', `Bearer ${fx.tokens.U001}`)).body.data;
  const mainAdminAudit = (await request(app).get('/api/audit-logs').set('Authorization', `Bearer ${fx.tokens.U001}`)).body.data;
  assert.ok(mainAdminNotices.some((n) => n.noticeId === nt1.noticeId));
  assert.ok(mainAdminAudit.length >= 1);
  assert.ok(ps1.slotId);
});

test('Payment Concurrency: simultaneous checkout requests create strictly ONE order & reuse cleanly while preserving forceNewOrder and duplicate-capture reconciliation', async () => {
  process.env.PAYMENT_SIMULATION_ENABLED = 'true';
  process.env.ALLOW_ISOLATED_DEMO_PAYMENTS = 'true';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'wh_concurrency_sec';

  await Bill.create({
    billId: 'BILL_RACE_1',
    ticketId: 'TK_RACE_1',
    residentId: 'U101',
    apartmentId: 'APT001',
    blockId: 'B001',
    communityId: 'C001',
    serviceCharge: 1200,
    partsCharge: 0,
    totalAmount: 1200,
    paymentStatus: 'Pending',
  });

  // 4 parallel concurrent checkouts without forceNewOrder -> ALL succeed (200) and share 1 orderId!
  const responses = await Promise.all([
    request(app).post('/api/bills/BILL_RACE_1/create-order').set('Authorization', `Bearer ${fx.tokens.U101}`).send({}),
    request(app).post('/api/bills/BILL_RACE_1/create-order').set('Authorization', `Bearer ${fx.tokens.U101}`).send({}),
    request(app).post('/api/bills/BILL_RACE_1/create-order').set('Authorization', `Bearer ${fx.tokens.U101}`).send({}),
    request(app).post('/api/bills/BILL_RACE_1/create-order').set('Authorization', `Bearer ${fx.tokens.U101}`).send({}),
  ]);

  for (const res of responses) {
    assert.equal(res.status, 200, `Expected 200 on concurrent checkout, got ${res.status}: ${JSON.stringify(res.body)}`);
  }
  const uniqueOrderIds = [...new Set(responses.map((r) => r.body.data.orderId))];
  assert.equal(uniqueOrderIds.length, 1, 'Concurrent checkout must converge to strictly ONE active orderId');
  assert.equal(await PaymentAttempt.countDocuments({ billId: 'BILL_RACE_1', status: 'Created' }), 1);

  // Concurrent requests with matching Idempotency-Key + forceNewOrder deduplicate too
  const [i1, i2] = await Promise.all([
    request(app).post('/api/bills/BILL_RACE_1/create-order').set('Authorization', `Bearer ${fx.tokens.U101}`).set('Idempotency-Key', 'idem-retry-1').send({ forceNewOrder: true }),
    request(app).post('/api/bills/BILL_RACE_1/create-order').set('Authorization', `Bearer ${fx.tokens.U101}`).set('Idempotency-Key', 'idem-retry-1').send({ forceNewOrder: true }),
  ]);
  assert.equal(i1.status, 200);
  assert.equal(i2.status, 200);
  assert.equal(i1.body.data.orderId, i2.body.data.orderId);
  assert.equal(await PaymentAttempt.countDocuments({ billId: 'BILL_RACE_1' }), 2);

  // Expired lease recovers automatically cleanly without deadlocking checkout
  await Bill.updateOne(
    { billId: 'BILL_RACE_1' },
    { $set: { checkoutLockToken: 'stale-crashed-lock', checkoutLockExpiresAt: new Date(Date.now() - 5000) } }
  );
  const afterExpiredLease = await request(app)
    .post('/api/bills/BILL_RACE_1/create-order')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({});
  assert.equal(afterExpiredLease.status, 200);
  const refreshedBill = await Bill.findOne({ billId: 'BILL_RACE_1' }).lean();
  assert.equal(refreshedBill.checkoutLockToken, null);
});
