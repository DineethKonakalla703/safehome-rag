import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test, { after, before, beforeEach } from 'node:test';
import request from 'supertest';
import app from '../server.js';
import Bill from '../models/Bill.js';
import {
  isPaymentSimulationEnabled,
  signSimulationPayment,
} from '../services/paymentGatewayService.js';
import { connectTestDb, disconnectTestDb, seedBaselineFixtures } from './helpers/testDb.js';

let fx;

before(async () => {
  await connectTestDb();
});

beforeEach(async () => {
  process.env.PAYMENT_SIMULATION_ENABLED = 'true';
  process.env.ALLOW_ISOLATED_DEMO_PAYMENTS = 'true';
  fx = await seedBaselineFixtures();
  await Bill.create([
    {
      billId: 'BILL001',
      ticketId: 'TK_SYN_1',
      residentId: 'U101',
      apartmentId: 'APT001',
      blockId: 'B001',
      communityId: 'C001',
      serviceCharge: 800,
      partsCharge: 200,
      totalAmount: 1000,
      paymentStatus: 'Pending',
      billType: 'Repair',
    },
    {
      billId: 'BILL002',
      ticketId: 'TK_SYN_2',
      residentId: 'U102',
      apartmentId: 'APT002',
      blockId: 'B002',
      communityId: 'C001',
      serviceCharge: 1200,
      partsCharge: 0,
      totalAmount: 1200,
      paymentStatus: 'Pending',
      billType: 'Monthly',
    },
  ]);
});

after(async () => {
  delete process.env.PAYMENT_SIMULATION_ENABLED;
  delete process.env.ALLOW_ISOLATED_DEMO_PAYMENTS;
  await disconnectTestDb();
});

test('Payment Security: Resident cannot mark bills Paid manually; Admins can & Paid bills cannot revert', async () => {
  // Resident blocked from PATCH /status
  const resAttempt = await request(app)
    .patch('/api/bills/BILL001/status')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({ status: 'Paid' });
  assert.equal(resAttempt.status, 403);

  const unchanged = await Bill.findOne({ billId: 'BILL001' }).lean();
  assert.equal(unchanged.paymentStatus, 'Pending');

  // Technician cannot view or alter billing
  const techList = await request(app)
    .get('/api/bills')
    .set('Authorization', `Bearer ${fx.tokens.U301}`);
  assert.equal(techList.status, 200);
  assert.equal(techList.body.data.length, 0);

  // Admin can manually settle bill
  const adminSettle = await request(app)
    .patch('/api/bills/BILL001/status')
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({ status: 'Paid', paymentMethod: 'Society Office NEFT' });
  assert.equal(adminSettle.status, 200);
  assert.equal(adminSettle.body.data.paymentStatus, 'Paid');

  // Cannot revert Paid bill to Pending
  const revertAttempt = await request(app)
    .patch('/api/bills/BILL001/status')
    .set('Authorization', `Bearer ${fx.tokens.U001}`)
    .send({ status: 'Pending' });
  assert.equal(revertAttempt.status, 409);
});

test('Payment Verification: rejects forged/mismatched checkout orders and prevents cross-bill replay', async () => {
  // Resident creates checkout order for BILL001
  const orderRes = await request(app)
    .post('/api/bills/BILL001/create-order')
    .set('Authorization', `Bearer ${fx.tokens.U101}`);
  assert.equal(orderRes.status, 200);
  const order = orderRes.body.data;
  assert.ok(order.orderId);
  assert.ok(order.simulatedPaymentId);
  assert.ok(order.simulationSignature);

  // 1. Reject forged arbitrary pay_ / sig_ signature
  const forgedRes = await request(app)
    .post('/api/bills/BILL001/verify-payment')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({
      orderId: order.orderId,
      paymentId: 'pay_arbitrary_forged',
      signature: 'sig_fake_1234',
    });
  assert.equal(forgedRes.status, 400);

  // 2. Reject wrong orderId
  const wrongOrderRes = await request(app)
    .post('/api/bills/BILL001/verify-payment')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({
      orderId: 'order_sim_wrong_bill',
      paymentId: order.simulatedPaymentId,
      signature: order.simulationSignature,
    });
  assert.equal(wrongOrderRes.status, 400);

  // 3. Reject mismatched amount or currency
  const wrongAmtRes = await request(app)
    .post('/api/bills/BILL001/verify-payment')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({
      orderId: order.orderId,
      paymentId: order.simulatedPaymentId,
      signature: order.simulationSignature,
      amount: 100, // 1 INR instead of 1000 INR
    });
  assert.equal(wrongAmtRes.status, 400);

  // 4. Valid signed verification succeeds atomically in MongoDB
  const okVerify = await request(app)
    .post('/api/bills/BILL001/verify-payment')
    .set('Authorization', `Bearer ${fx.tokens.U101}`)
    .send({
      orderId: order.orderId,
      paymentId: order.simulatedPaymentId,
      signature: order.simulationSignature,
      amount: order.amount,
      currency: 'INR',
    });
  assert.equal(okVerify.status, 200);
  assert.equal(okVerify.body.data.paymentStatus, 'Paid');

  const bill1 = await Bill.findOne({ billId: 'BILL001' }).lean();
  assert.equal(bill1.paymentStatus, 'Paid');
  assert.equal(bill1.paymentId, order.simulatedPaymentId);

  // 5. Cross-bill replay: reusing BILL001's paymentId on BILL002 blocked
  const order2 = (
    await request(app)
      .post('/api/bills/BILL002/create-order')
      .set('Authorization', `Bearer ${fx.tokens.U102}`)
  ).body.data;

  const replayRes = await request(app)
    .post('/api/bills/BILL002/verify-payment')
    .set('Authorization', `Bearer ${fx.tokens.U102}`)
    .send({
      orderId: order2.orderId,
      paymentId: order.simulatedPaymentId,
      signature: signSimulationPayment(order2.orderId, order.simulatedPaymentId),
    });
  assert.equal(replayRes.status, 409);
});

test('Payment Webhook: validates raw-body HMAC, rejects invalid signatures, handles duplicates and out-of-order events', async () => {
  process.env.RAZORPAY_WEBHOOK_SECRET = 'test_webhook_secret_xyz';
  await Bill.updateOne({ billId: 'BILL001' }, { $set: { orderId: 'order_live_9001' } });

  const capturedPayload = {
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: 'pay_live_777',
          order_id: 'order_live_9001',
          amount: 100000, // 1000 INR
          currency: 'INR',
          status: 'captured',
          method: 'upi',
        },
      },
    },
  };
  const rawBody = JSON.stringify(capturedPayload);
  const validSig = crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest('hex');

  // Missing signature rejected
  const noSigRes = await request(app)
    .post('/api/bills/webhook')
    .set('Content-Type', 'application/json')
    .send(rawBody);
  assert.equal(noSigRes.status, 401);

  // Wrong signature rejected
  const badSigRes = await request(app)
    .post('/api/bills/webhook')
    .set('Content-Type', 'application/json')
    .set('x-razorpay-signature', 'deadbeef'.repeat(8))
    .send(rawBody);
  assert.equal(badSigRes.status, 401);

  // Valid signature updates bill
  const okWebhook = await request(app)
    .post('/api/bills/webhook')
    .set('Content-Type', 'application/json')
    .set('x-razorpay-signature', validSig)
    .send(rawBody);
  assert.equal(okWebhook.status, 200);
  assert.equal(okWebhook.body.data.received, true);

  const paidBill = await Bill.findOne({ billId: 'BILL001' }).lean();
  assert.equal(paidBill.paymentStatus, 'Paid');
  assert.equal(paidBill.paymentId, 'pay_live_777');

  // Duplicate captured webhook handled idempotently
  const dupWebhook = await request(app)
    .post('/api/bills/webhook')
    .set('Content-Type', 'application/json')
    .set('x-razorpay-signature', validSig)
    .send(rawBody);
  assert.equal(dupWebhook.status, 200);
  assert.equal(dupWebhook.body.data.duplicate, true);

  // Out-of-order payment.failed must not revert Paid bill
  const failedBody = JSON.stringify({
    event: 'payment.failed',
    payload: {
      payment: {
        entity: {
          id: 'pay_live_failed_1',
          order_id: 'order_live_9001',
          amount: 100000,
          currency: 'INR',
          status: 'failed',
        },
      },
    },
  });
  const failedSig = crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(failedBody)
    .digest('hex');
  const outOfOrder = await request(app)
    .post('/api/bills/webhook')
    .set('Content-Type', 'application/json')
    .set('x-razorpay-signature', failedSig)
    .send(failedBody);
  assert.equal(outOfOrder.status, 200);
  assert.equal(outOfOrder.body.data.failedMarked, false);

  const stillPaid = await Bill.findOne({ billId: 'BILL001' }).lean();
  assert.equal(stillPaid.paymentStatus, 'Paid');

  // Production safeguard disables simulation
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  assert.equal(isPaymentSimulationEnabled(), false);
  process.env.NODE_ENV = prevEnv;
  delete process.env.RAZORPAY_WEBHOOK_SECRET;
});
