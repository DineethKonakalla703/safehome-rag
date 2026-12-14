import crypto from 'node:crypto';
import Bill from '../models/Bill.js';
import PaymentAttempt from '../models/PaymentAttempt.js';
import Ticket from '../models/Ticket.js';
import { writeAudit } from '../utils/audit.js';
import { AppError, asyncHandler, created, nextPublicId, ok, requireFields } from '../utils/http.js';
import { decorateBills } from '../utils/serializers.js';
import User from '../models/User.js';
import { scopedFilter } from '../middleware/auth.js';
import { notifyBillCreated, notifyBillPaid } from '../services/notificationService.js';
import {
  calculateTaxBreakdown,
  createPaymentOrder,
  generateInvoiceNumber,
  hasLiveRazorpayConfig,
  isPaymentSimulationEnabled,
  signSimulationPayment,
  verifyPaymentSignature,
  verifyWebhookSignature,
} from '../services/paymentGatewayService.js';

function billFilter({ role, userId, blockId }) {
  if (role === 'BLOCK_SUB_ADMIN') {
    if (!blockId) throw new AppError(400, 'blockId is required for Block Sub Admin filtering.');
    return { blockId };
  }
  if (role === 'RESIDENT') {
    if (!userId) throw new AppError(400, 'userId is required for Resident filtering.');
    return { residentId: userId };
  }
  if (role === 'TECHNICIAN') return { _id: null };
  return {};
}

export const listBills = asyncHandler(async (req, res) => {
  const filter = req.user ? scopedFilter(req.user, { residentField: 'residentId', blockField: 'blockId' }) : billFilter(req.query);
  const records = await Bill.find(filter).sort({ generatedAt: -1 });
  ok(res, await decorateBills(records), { count: records.length });
});

export const createBill = asyncHandler(async (req, res) => {
  requireFields(req.body, ['ticketId']);
  const existing = await Bill.findOne({ ticketId: req.body.ticketId });
  if (existing) throw new AppError(409, 'A bill already exists for this ticket.', { billId: existing.billId });
  const ticket = await Ticket.findOne({ ticketId: req.body.ticketId, ...scopedFilter(req.user, { residentField: 'residentId', blockField: 'blockId' }) });
  if (!ticket) throw new AppError(404, 'Ticket not found.');
  const serviceCharge = Number(req.body.serviceCharge ?? 300);
  const partsCharge = Number(req.body.partsCharge ?? 200);
  if (!Number.isFinite(serviceCharge) || !Number.isFinite(partsCharge) || serviceCharge < 0 || partsCharge < 0) throw new AppError(400, 'Charges must be non-negative numbers.');
  const billId = await nextPublicId(Bill, 'billId', 'BILL');
  const record = await Bill.create({
    billId,
    ticketId: ticket.ticketId,
    residentId: ticket.residentId,
    apartmentId: ticket.apartmentId,
    blockId: ticket.blockId,
    communityId: ticket.communityId,
    serviceCharge,
    partsCharge,
    totalAmount: serviceCharge + partsCharge,
    paymentStatus: 'Pending',
    billType: 'Repair',
    dueDate: req.body.dueDate || new Date(Date.now() + 14 * 86400000),
  });
  await writeAudit({ action: 'BILL_CREATED', entityType: 'Bill', entityId: billId, actorId: req.user.userId, message: `${billId} generated for ${ticket.ticketId}.` });
  notifyBillCreated(record).catch((err) => console.warn(`Notification error: ${err.message}`));
  created(res, (await decorateBills([record]))[0]);
});

export const updateBillStatus = asyncHandler(async (req, res) => {
  if (!['MAIN_ADMIN', 'BLOCK_SUB_ADMIN'].includes(req.user?.role)) {
    throw new AppError(403, 'Only authorized administrators can manually update bill payment status.');
  }
  requireFields(req.body, ['status']);
  if (!['Pending', 'Paid', 'Failed', 'Cancelled'].includes(req.body.status)) {
    throw new AppError(400, 'Invalid payment status.');
  }
  const existing = await Bill.findOne({ billId: req.params.id, ...scopedFilter(req.user, { residentField: 'residentId', blockField: 'blockId' }) }).lean();
  if (!existing) throw new AppError(404, 'Bill not found.');
  if (existing.paymentStatus === 'Paid' && req.body.status !== 'Paid') {
    throw new AppError(409, 'Paid bills cannot be reverted to unpaid or cancelled status.');
  }
  const previousStatus = existing.paymentStatus;
  const setFields = {
    paymentStatus: req.body.status,
    paymentMethod: req.body.paymentMethod || (req.body.status === 'Paid' ? 'Manual Admin Settlement' : existing.paymentMethod),
  };
  if (req.body.status === 'Paid') {
    setFields.paidAt = existing.paidAt || new Date();
    setFields.receiptNumber = existing.receiptNumber || `RCT-${Date.now()}`;
    setFields.taxInvoiceNumber = existing.taxInvoiceNumber || generateInvoiceNumber(existing.billId);
    setFields.taxBreakdown = existing.taxBreakdown?.baseAmount ? existing.taxBreakdown : calculateTaxBreakdown(existing.totalAmount);
  }
  const record = await Bill.findOneAndUpdate(
    {
      billId: existing.billId,
      ...scopedFilter(req.user, { residentField: 'residentId', blockField: 'blockId' }),
      ...(req.body.status !== 'Paid' ? { paymentStatus: { $ne: 'Paid' } } : {}),
    },
    { $set: setFields },
    { new: true }
  );
  if (!record) {
    throw new AppError(409, 'Concurrent bill modification detected or bill is already Paid.');
  }
  await writeAudit({
    action: 'BILL_STATUS_UPDATED',
    entityType: 'Bill',
    entityId: record.billId,
    actorId: req.user.userId,
    message: `${record.billId} status manually updated from ${previousStatus} to ${record.paymentStatus} (${record.paymentMethod || 'N/A'}) by ${req.user.role}.`,
  });
  if (record.paymentStatus === 'Paid' && previousStatus !== 'Paid') {
    notifyBillPaid(record).catch((err) => console.warn(`Notification error: ${err.message}`));
  }
  ok(res, (await decorateBills([record]))[0]);
});

export const generateMonthlyBills = asyncHandler(async (req, res) => {
  const month = req.body.month || new Date().toISOString().slice(0, 7);
  const amount = Number(req.body.amount ?? 1500);
  if (!Number.isFinite(amount) || amount < 0) throw new AppError(400, 'Monthly amount must be a non-negative number.');
  const residents = await User.find({ role: 'RESIDENT', status: 'Active', ...scopedFilter(req.user, { residentField: 'userId', blockField: 'blockId' }) }).lean();
  const generated = [];
  for (const resident of residents) {
    const ticketId = `MONTHLY-${resident.userId}-${month}`;
    if (await Bill.exists({ ticketId })) continue;
    const billId = await nextPublicId(Bill, 'billId', 'BILL');
    const createdBill = await Bill.create({
      billId,
      ticketId,
      residentId: resident.userId,
      apartmentId: resident.apartmentId,
      blockId: resident.blockId,
      communityId: resident.communityId,
      serviceCharge: amount,
      partsCharge: 0,
      totalAmount: amount,
      billType: 'Monthly',
      billingMonth: month,
      paymentStatus: 'Pending',
      dueDate: req.body.dueDate || new Date(Date.now() + 15 * 86400000),
    });
    generated.push(createdBill);
    notifyBillCreated(createdBill).catch((err) => console.warn(`Notification error: ${err.message}`));
  }
  await writeAudit({ action: 'MONTHLY_BILLS_GENERATED', entityType: 'Bill', entityId: month, actorId: req.user.userId, message: `${generated.length} monthly bills generated for ${month}.` });
  created(res, await decorateBills(generated));
});

export const residentBills = asyncHandler(async (req, res) => {
  if (req.user.role === 'RESIDENT' && req.user.userId !== req.params.residentId) throw new AppError(403, 'You can only view your own bills.');
  const records = await Bill.find({ residentId: req.params.residentId, ...scopedFilter(req.user, { residentField: 'residentId', blockField: 'blockId' }) }).sort({ generatedAt: -1 });
  ok(res, await decorateBills(records));
});

function buildReusedCheckoutResponse({ attempt, bill, targetMode }) {
  if (targetMode === 'simulation') {
    const simulatedPaymentId = `pay_sim_${crypto.randomBytes(8).toString('hex')}`;
    const simulationSignature = signSimulationPayment(attempt.orderId, simulatedPaymentId);
    return {
      orderId: attempt.orderId,
      amount: attempt.amountPaise,
      currency: attempt.currency,
      keyId: 'rzp_test_safehome_simulation',
      isLiveGateway: false,
      isSimulation: true,
      reusedOrder: true,
      simulatedPaymentId,
      simulationSignature,
      billId: bill.billId,
      totalAmount: bill.totalAmount,
      taxBreakdown: calculateTaxBreakdown(bill.totalAmount),
    };
  }
  return {
    orderId: attempt.orderId,
    amount: attempt.amountPaise,
    currency: attempt.currency,
    keyId: process.env.RAZORPAY_KEY_ID,
    isLiveGateway: true,
    reusedOrder: true,
    billId: bill.billId,
    totalAmount: bill.totalAmount,
    taxBreakdown: calculateTaxBreakdown(bill.totalAmount),
  };
}

export const createCheckoutOrder = asyncHandler(async (req, res) => {
  const scope = scopedFilter(req.user, { residentField: 'residentId', blockField: 'blockId' });
  const initialBill = await Bill.findOne({ billId: req.params.id, ...scope }).lean();
  if (!initialBill) throw new AppError(404, 'Bill not found.');
  if (initialBill.paymentStatus === 'Paid') throw new AppError(400, 'This bill has already been settled.');

  const amountPaise = Math.round((initialBill.totalAmount || 0) * 100);
  if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
    throw new AppError(400, 'Bill amount must be greater than zero to initiate payment.');
  }

  const isLive = hasLiveRazorpayConfig();
  const simEnabled = !isLive && isPaymentSimulationEnabled();
  const targetMode = isLive ? 'live' : 'simulation';
  const forceNewOrder = req.body?.forceNewOrder === true;
  const rawIdemp = req.headers['idempotency-key'] || req.body?.idempotencyKey;
  const idempotencyKey = rawIdemp ? String(rawIdemp).trim().slice(0, 128) : null;

  if (!isLive && !simEnabled) {
    throw new AppError(503, 'Online payment gateway is not configured.');
  }

  // Acquire short-lived per-bill atomic checkout lease so concurrent requests serialize cleanly.
  const lockToken = crypto.randomUUID();
  const deadlineMs = Date.now() + 3000;
  let acquiredBill = null;

  while (!acquiredBill && Date.now() < deadlineMs) {
    const now = new Date();
    acquiredBill = await Bill.findOneAndUpdate(
      {
        billId: initialBill.billId,
        ...scope,
        paymentStatus: { $ne: 'Paid' },
        $or: [{ checkoutLockExpiresAt: null }, { checkoutLockExpiresAt: { $lte: now } }],
      },
      {
        $set: {
          checkoutLockToken: lockToken,
          checkoutLockExpiresAt: new Date(now.getTime() + 15000),
        },
      },
      { new: true }
    );

    if (acquiredBill) break;

    const latestBill = await Bill.findOne({ billId: initialBill.billId, ...scope }).lean();
    if (!latestBill) throw new AppError(404, 'Bill not found.');
    if (latestBill.paymentStatus === 'Paid') throw new AppError(400, 'This bill has already been settled.');

    if (idempotencyKey) {
      const idempAttempt = await PaymentAttempt.findOne({ billId: initialBill.billId, idempotencyKey }).lean();
      if (idempAttempt) {
        return ok(res, buildReusedCheckoutResponse({ attempt: idempAttempt, bill: latestBill, targetMode }));
      }
    } else if (!forceNewOrder) {
      const activeAttempt = await PaymentAttempt.findOne({
        billId: initialBill.billId,
        status: 'Created',
        amountPaise,
        mode: targetMode,
      })
        .sort({ createdAt: -1 })
        .lean();
      if (activeAttempt) {
        return ok(res, buildReusedCheckoutResponse({ attempt: activeAttempt, bill: latestBill, targetMode }));
      }
    }

    await new Promise((r) => setTimeout(r, 30));
  }

  if (!acquiredBill) {
    throw new AppError(409, 'Another checkout attempt is currently in progress for this bill. Please retry.');
  }

  try {
    if (idempotencyKey) {
      const idempAttempt = await PaymentAttempt.findOne({ billId: acquiredBill.billId, idempotencyKey }).lean();
      if (idempAttempt) {
        return ok(res, buildReusedCheckoutResponse({ attempt: idempAttempt, bill: acquiredBill, targetMode }));
      }
    }

    if (!forceNewOrder) {
      const existingAttempt = await PaymentAttempt.findOne({
        billId: acquiredBill.billId,
        status: 'Created',
        amountPaise,
        mode: targetMode,
      })
        .sort({ createdAt: -1 })
        .lean();

      if (existingAttempt) {
        if (!acquiredBill.orderId) {
          await Bill.updateOne({ billId: acquiredBill.billId }, { $set: { orderId: existingAttempt.orderId } });
        }
        return ok(res, buildReusedCheckoutResponse({ attempt: existingAttempt, bill: acquiredBill, targetMode }));
      }
    }

    const orderData = await createPaymentOrder(acquiredBill);
    const attemptId = `PA_${Date.now().toString(36).toUpperCase()}_${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    await PaymentAttempt.create({
      attemptId,
      billId: acquiredBill.billId,
      residentId: acquiredBill.residentId,
      communityId: acquiredBill.communityId,
      orderId: orderData.orderId,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      amountPaise: orderData.amount,
      currency: orderData.currency || 'INR',
      mode: orderData.isSimulation ? 'simulation' : 'live',
      status: 'Created',
    });

    await Bill.updateOne({ billId: acquiredBill.billId }, { $set: { orderId: orderData.orderId } });

    return ok(res, {
      ...orderData,
      billId: acquiredBill.billId,
      totalAmount: acquiredBill.totalAmount,
      taxBreakdown: calculateTaxBreakdown(acquiredBill.totalAmount),
    });
  } finally {
    await Bill.updateOne(
      { billId: initialBill.billId, checkoutLockToken: lockToken },
      { $set: { checkoutLockToken: null, checkoutLockExpiresAt: null } }
    );
  }
});

export const verifyCheckoutPayment = asyncHandler(async (req, res) => {
  const orderId = req.body.orderId || req.body.razorpay_order_id;
  const paymentId = req.body.paymentId || req.body.razorpay_payment_id;
  const signature = req.body.signature || req.body.razorpay_signature;
  const paymentMethod = req.body.paymentMethod;
  const currency = req.body.currency || 'INR';
  const expectedAmountPaise = req.body.amount !== undefined ? Number(req.body.amount) : null;

  if (!orderId || !paymentId || !signature) {
    throw new AppError(400, 'Missing required payment verification fields: orderId, paymentId, signature.');
  }

  const bill = await Bill.findOne({ billId: req.params.id, ...scopedFilter(req.user, { residentField: 'residentId', blockField: 'blockId' }) });
  if (!bill) throw new AppError(404, 'Bill not found.');

  const attempt = await PaymentAttempt.findOne({ orderId, billId: bill.billId }).lean();
  const hasAnyAttempt = attempt ? true : Boolean(await PaymentAttempt.exists({ billId: bill.billId }));
  const matchesBillOrder = Boolean(attempt) || (!hasAnyAttempt && bill.orderId === orderId);
  if (!matchesBillOrder) {
    throw new AppError(400, 'Payment order identifier does not match this bill.');
  }
  if (attempt && attempt.mode === 'simulation' && (!isPaymentSimulationEnabled() || hasLiveRazorpayConfig())) {
    throw new AppError(403, 'Payment simulation is disabled in this environment.');
  }
  if (currency !== 'INR') {
    throw new AppError(400, 'Unsupported payment currency.');
  }
  const billAmountPaise = Math.round((bill.totalAmount || 0) * 100);
  if (attempt && attempt.amountPaise !== billAmountPaise) {
    throw new AppError(400, 'Payment order amount no longer matches bill total.');
  }
  if (expectedAmountPaise !== null && expectedAmountPaise !== billAmountPaise) {
    throw new AppError(400, 'Payment amount does not match the bill total.');
  }

  const isValid = verifyPaymentSignature({ orderId, paymentId, signature });
  if (!isValid) throw new AppError(400, 'Payment verification failed: Invalid transaction signature.');

  // Prevent replay of a single gateway paymentId across multiple bills or unrelated orders.
  const [usedBill, usedAttempt] = await Promise.all([
    Bill.findOne({ paymentId, billId: { $ne: bill.billId } }).lean(),
    PaymentAttempt.findOne({ paymentId, orderId: { $ne: orderId } }).lean(),
  ]);
  if (usedBill || usedAttempt) {
    throw new AppError(409, 'This payment transaction has already been applied to another bill or order.');
  }

  const now = new Date();
  if (attempt) {
    let claimedAttempt;
    try {
      claimedAttempt = await PaymentAttempt.findOneAndUpdate(
        { orderId, billId: bill.billId, status: { $nin: ['Captured', 'DuplicateCapturedNeedsReconciliation'] } },
        { $set: { paymentId, capturedAt: now } },
        { new: true }
      );
    } catch (err) {
      if (err?.code === 11000) {
        throw new AppError(409, 'This payment transaction has already been applied to another bill or order.');
      }
      throw err;
    }
    if (!claimedAttempt) {
      throw new AppError(409, 'This payment order has already been processed.');
    }
  }

  let updated;
  try {
    updated = await Bill.findOneAndUpdate(
      { billId: bill.billId, paymentStatus: { $ne: 'Paid' } },
      {
        $set: {
          paymentStatus: 'Paid',
          paymentMethod: paymentMethod || 'Online - UPI / Card',
          paidAt: now,
          paymentId,
          orderId,
          receiptNumber: bill.receiptNumber || `RCT-${bill.billId}-${Date.now().toString().slice(-6)}`,
          taxInvoiceNumber: generateInvoiceNumber(bill.billId),
          taxBreakdown: calculateTaxBreakdown(bill.totalAmount),
        },
      },
      { new: true }
    );
  } catch (err) {
    if (err?.code === 11000) {
      throw new AppError(409, 'This payment transaction has already been applied to another bill.');
    }
    throw err;
  }

  if (!updated) {
    const settled = await Bill.findOne({ billId: bill.billId }).lean();
    if (attempt && settled?.paymentId && settled.paymentId !== paymentId) {
      await PaymentAttempt.updateOne(
        { orderId },
        {
          $set: {
            status: 'DuplicateCapturedNeedsReconciliation',
            reconciliationNote: `Payment ${paymentId} captured on ${orderId} after bill was already settled with ${settled.paymentId}.`,
          },
        }
      );
      await Bill.updateOne({ billId: bill.billId }, { $set: { reconciliationRequired: true } });
      await writeAudit({
        action: 'BILL_DUPLICATE_PAYMENT_RECONCILIATION',
        entityType: 'Bill',
        entityId: bill.billId,
        actorId: req.user.userId,
        message: `Duplicate payment ${paymentId} on ${orderId} detected after ${bill.billId} settled by ${settled.paymentId}; flagged for reconciliation.`,
      });
      throw new AppError(409, 'Bill was already paid by another payment; duplicate payment recorded for reconciliation.');
    }
    throw new AppError(409, 'This bill has already been paid.');
  }

  if (attempt) {
    await PaymentAttempt.updateOne({ orderId }, { $set: { status: 'Captured' } });
  }

  await writeAudit({
    action: 'BILL_PAID_GATEWAY',
    entityType: 'Bill',
    entityId: updated.billId,
    actorId: req.user.userId,
    message: `Payment of ₹${updated.totalAmount} verified via gateway (${paymentId}) on order ${orderId}.`,
  });

  notifyBillPaid(updated).catch((err) => console.warn(`Notification error: ${err.message}`));
  ok(res, (await decorateBills([updated]))[0]);
});

export const getTaxInvoiceData = asyncHandler(async (req, res) => {
  const bill = await Bill.findOne({ billId: req.params.id, ...scopedFilter(req.user, { residentField: 'residentId', blockField: 'blockId' }) });
  if (!bill) throw new AppError(404, 'Bill not found.');

  const decorated = (await decorateBills([bill]))[0];
  const taxInfo = bill.taxBreakdown?.baseAmount ? bill.taxBreakdown : calculateTaxBreakdown(bill.totalAmount);
  const invoiceNumber = bill.taxInvoiceNumber || generateInvoiceNumber(bill.billId);

  ok(res, {
    invoiceNumber,
    bill: decorated,
    society: {
      name: 'Green Valley Residency Resident Welfare Association',
      registrationNumber: 'AP/RWA/2024/0981',
      gstin: '37AAAAA0000A1Z5',
      pan: 'AAAAA0000A',
      address: 'Green Valley Residency, Auto Nagar Bypass, Vijayawada, AP - 520007',
      contactEmail: 'accounts@safehome-residency.org',
      contactPhone: '+91 866 245 9900',
    },
    sacCode: '9995',
    sacDescription: 'Resident Society Maintenance & Property Facility Repairs',
    taxBreakdown: taxInfo,
    paymentProof: {
      paymentStatus: bill.paymentStatus,
      paidAt: bill.paidAt,
      paymentMethod: bill.paymentMethod || 'Online Gateway',
      receiptNumber: bill.receiptNumber,
      paymentId: bill.paymentId,
      orderId: bill.orderId,
    },
  });
});

export const handlePaymentWebhook = asyncHandler(async (req, res) => {
  const signature = req.headers['x-razorpay-signature'];
  const rawBody = req.rawBody;

  if (!verifyWebhookSignature({ rawBody, signature })) {
    throw new AppError(401, 'Invalid or missing payment webhook signature.');
  }

  const { event, payload } = req.body || {};
  const entity = payload?.payment?.entity;
  const orderId = entity?.order_id;
  const paymentId = entity?.id;

  if (!orderId || !paymentId) {
    return ok(res, { received: true, ignored: true });
  }

  if (event === 'payment.captured') {
    const [existingPaymentBill, existingAttemptPayment] = await Promise.all([
      Bill.findOne({ paymentId }).lean(),
      PaymentAttempt.findOne({ paymentId }).lean(),
    ]);
    if (
      (existingPaymentBill && existingPaymentBill.orderId !== orderId) ||
      (existingAttemptPayment && existingAttemptPayment.orderId !== orderId)
    ) {
      throw new AppError(409, 'Payment identifier already bound to a different bill or order.');
    }

    const attempt = await PaymentAttempt.findOne({ orderId }).lean();
    const bill = attempt ? await Bill.findOne({ billId: attempt.billId }) : await Bill.findOne({ orderId });
    if (!bill) {
      return ok(res, { received: true, unmatchedOrder: true });
    }

    const expectedPaise = Math.round((bill.totalAmount || 0) * 100);
    if (entity.currency !== 'INR' || Number(entity.amount) !== expectedPaise) {
      throw new AppError(400, 'Webhook payment amount or currency mismatch.');
    }

    if (bill.paymentStatus === 'Paid') {
      if (bill.paymentId === paymentId) {
        return ok(res, { received: true, duplicate: true });
      }
      // Second legitimate payment captured on an earlier or alternate order for this already-settled bill.
      if (attempt) {
        try {
          await PaymentAttempt.updateOne(
            { orderId, status: { $ne: 'DuplicateCapturedNeedsReconciliation' } },
            {
              $set: {
                paymentId,
                capturedAt: new Date(),
                status: 'DuplicateCapturedNeedsReconciliation',
                reconciliationNote: `Webhook captured ${paymentId} on ${orderId} after ${bill.billId} was settled by ${bill.paymentId}.`,
              },
            }
          );
        } catch (err) {
          if (err?.code === 11000) throw new AppError(409, 'Payment identifier already bound to a different bill or order.');
          throw err;
        }
      }
      await Bill.updateOne({ billId: bill.billId }, { $set: { reconciliationRequired: true } });
      await writeAudit({
        action: 'BILL_DUPLICATE_PAYMENT_RECONCILIATION',
        entityType: 'Bill',
        entityId: bill.billId,
        actorId: 'PAYMENT_WEBHOOK',
        message: `Webhook received second payment ${paymentId} on ${orderId} after ${bill.billId} already settled with ${bill.paymentId}; flagged for reconciliation.`,
      });
      return ok(res, {
        received: true,
        alreadySettled: true,
        duplicatePaymentRecorded: true,
        reconciliationRequired: true,
      });
    }

    let updated;
    try {
      updated = await Bill.findOneAndUpdate(
        { billId: bill.billId, paymentStatus: { $ne: 'Paid' } },
        {
          $set: {
            paymentStatus: 'Paid',
            paidAt: new Date(),
            paymentId,
            orderId,
            paymentMethod: 'Gateway Webhook',
            receiptNumber: bill.receiptNumber || `RCT-${bill.billId}-${Date.now().toString().slice(-6)}`,
            taxInvoiceNumber: generateInvoiceNumber(bill.billId),
            taxBreakdown: calculateTaxBreakdown(bill.totalAmount),
          },
        },
        { new: true }
      );
    } catch (err) {
      if (err?.code === 11000) {
        throw new AppError(409, 'Payment identifier already bound to a different bill.');
      }
      throw err;
    }

    if (updated) {
      if (attempt) {
        try {
          await PaymentAttempt.updateOne(
            { orderId },
            { $set: { paymentId, status: 'Captured', capturedAt: new Date() } }
          );
        } catch (err) {
          if (err?.code === 11000) throw new AppError(409, 'Payment identifier already bound to another order.');
          throw err;
        }
      }
      await writeAudit({
        action: 'BILL_PAID_WEBHOOK',
        entityType: 'Bill',
        entityId: updated.billId,
        actorId: 'PAYMENT_WEBHOOK',
        message: `Webhook captured payment ${paymentId} for ${updated.billId} on order ${orderId}.`,
      });
      notifyBillPaid(updated).catch((err) => console.warn(`Notification error: ${err.message}`));
      return ok(res, { received: true, processed: true, duplicate: false });
    }

    return ok(res, { received: true, processed: false, duplicate: true });
  }

  if (event === 'payment.failed') {
    await PaymentAttempt.updateOne({ orderId, status: 'Created' }, { $set: { status: 'Failed' } });
    // Out-of-order safety: never downgrade a bill that is already Paid.
    const updated = await Bill.findOneAndUpdate(
      { orderId, paymentStatus: 'Pending' },
      { $set: { paymentStatus: 'Failed' } },
      { new: true }
    );
    return ok(res, { received: true, failedMarked: Boolean(updated) });
  }

  ok(res, { received: true });
});
