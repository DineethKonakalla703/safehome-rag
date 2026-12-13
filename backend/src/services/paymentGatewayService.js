import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { AppError } from '../utils/http.js';

const getRazorpayConfig = () => ({
  keyId: process.env.RAZORPAY_KEY_ID || '',
  keySecret: process.env.RAZORPAY_KEY_SECRET || '',
  webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
});

const isProduction = () => process.env.NODE_ENV === 'production';

export const hasLiveRazorpayConfig = () => {
  const { keyId, keySecret } = getRazorpayConfig();
  return Boolean(
    keyId &&
    keySecret &&
    !keyId.includes('YourKeyIdHere') &&
    !keySecret.includes('YourKeySecretHere')
  );
};

export function isIsolatedLocalDatabaseUri() {
  const activeHost = mongoose.connection?.host || '';
  if (/^(127\.0\.0\.1|localhost)$/i.test(activeHost)) return true;
  const activeUri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI || '';
  if (!activeUri) return false;
  if (/mongodb\+srv:/i.test(activeUri)) return false;
  return /^mongodb:\/\/(127\.0\.0\.1|localhost|mongodb)(:\d+)?(\/|$)/i.test(activeUri);
}

export function assertSafePaymentStartupConfig() {
  if (
    isProduction() &&
    (String(process.env.PAYMENT_SIMULATION_ENABLED).toLowerCase() === 'true' ||
      String(process.env.ALLOW_ISOLATED_DEMO_PAYMENTS).toLowerCase() === 'true')
  ) {
    throw new Error('Unsafe production configuration: payment simulation flags must not be enabled when NODE_ENV=production.');
  }
}

// Simulation is DISABLED by default, disabled in production, disabled when live keys exist,
// disabled on remote databases, and requires explicit isolated demo flags.
export const isPaymentSimulationEnabled = () => {
  if (isProduction() || hasLiveRazorpayConfig()) return false;
  if (String(process.env.PAYMENT_SIMULATION_ENABLED).toLowerCase() !== 'true') return false;
  if (String(process.env.ALLOW_ISOLATED_DEMO_PAYMENTS).toLowerCase() !== 'true') return false;
  return isIsolatedLocalDatabaseUri();
};

// Ephemeral per-process simulation secret when running non-production test/dev checkout without live keys.
const SIM_PROCESS_SECRET = crypto.randomBytes(32).toString('hex');
const getSimulationSecret = () => process.env.PAYMENT_SIMULATION_SECRET || SIM_PROCESS_SECRET;

export function timingSafeHexEquals(expectedHex, providedHex) {
  if (typeof expectedHex !== 'string' || typeof providedHex !== 'string') return false;
  if (!expectedHex || expectedHex.length !== providedHex.length) return false;
  try {
    const a = Buffer.from(expectedHex, 'hex');
    const b = Buffer.from(providedHex, 'hex');
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function signSimulationPayment(orderId, paymentId) {
  if (!isPaymentSimulationEnabled()) {
    throw new AppError(403, 'Payment simulation is disabled.');
  }
  return crypto
    .createHmac('sha256', getSimulationSecret())
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

/**
 * Calculates standard GST tax breakdown (18% GST: 9% CGST + 9% SGST)
 * for property management / maintenance services (SAC Code 9995).
 */
export function calculateTaxBreakdown(totalAmount) {
  const total = Number(totalAmount) || 0;
  const baseAmount = Math.round((total / 1.18) * 100) / 100;
  const gstAmount = Math.round((total - baseAmount) * 100) / 100;
  const cgst = Math.round((gstAmount / 2) * 100) / 100;
  const sgst = Math.round((gstAmount - cgst) * 100) / 100;

  return {
    baseAmount,
    cgst,
    sgst,
    totalGst: gstAmount,
    totalAmount: total,
    sacCode: '9995',
    taxRatePercentage: 18,
  };
}

/**
 * Creates a payment order for a bill. Fails closed in production if live gateway credentials are absent.
 */
export async function createPaymentOrder(bill) {
  const amountInPaise = Math.round((bill.totalAmount || 0) * 100);
  if (!Number.isFinite(amountInPaise) || amountInPaise <= 0) {
    throw new AppError(400, 'Bill amount must be greater than zero to initiate payment.');
  }

  const currency = 'INR';
  const receipt = `RCT-${bill.billId}-${Date.now().toString().slice(-4)}`;
  const { keyId, keySecret } = getRazorpayConfig();

  if (hasLiveRazorpayConfig()) {
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${auth}`,
      },
      body: JSON.stringify({
        amount: amountInPaise,
        currency,
        receipt,
        notes: {
          billId: bill.billId,
          residentId: bill.residentId,
          apartmentId: bill.apartmentId,
          billType: bill.billType || 'Repair',
        },
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      throw new AppError(502, `Payment gateway returned status ${response.status}.`);
    }

    const orderData = await response.json();
    return {
      orderId: orderData.id,
      amount: orderData.amount,
      currency: orderData.currency || currency,
      keyId,
      isLiveGateway: true,
      receipt,
    };
  }

  if (!isPaymentSimulationEnabled()) {
    throw new AppError(503, 'Online payment gateway is not configured.');
  }

  // Development/test simulation order (strictly non-production).
  const orderId = `order_sim_${crypto.randomBytes(8).toString('hex')}`;
  const simulatedPaymentId = `pay_sim_${crypto.randomBytes(8).toString('hex')}`;
  const simulationSignature = signSimulationPayment(orderId, simulatedPaymentId);

  return {
    orderId,
    amount: amountInPaise,
    currency,
    keyId: 'rzp_test_safehome_simulation',
    isLiveGateway: false,
    isSimulation: true,
    simulatedPaymentId,
    simulationSignature,
    receipt,
  };
}

/**
 * Verifies payment signature from live Razorpay or non-production simulation using constant-time HMAC comparison.
 */
export function verifyPaymentSignature({ orderId, paymentId, signature }) {
  if (!orderId || !paymentId || !signature) return false;
  const { keySecret } = getRazorpayConfig();

  if (hasLiveRazorpayConfig()) {
    if (String(orderId).startsWith('order_sim_') || String(paymentId).startsWith('pay_sim_')) {
      return false;
    }
    const expected = crypto
      .createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    return timingSafeHexEquals(expected, String(signature));
  }

  if (!isPaymentSimulationEnabled()) {
    return false;
  }

  // Even in simulation mode, require a valid server-HMAC signature (rejects arbitrary strings).
  if (!String(orderId).startsWith('order_sim_') || !String(paymentId).startsWith('pay_sim_')) {
    return false;
  }
  const expectedSim = crypto
    .createHmac('sha256', getSimulationSecret())
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  return timingSafeHexEquals(expectedSim, String(signature));
}

/**
 * Verifies Razorpay webhook HMAC-SHA256 signature against the exact raw HTTP request body.
 */
export function verifyWebhookSignature({ rawBody, signature }) {
  if (!rawBody || !signature) return false;
  const { webhookSecret } = getRazorpayConfig();
  if (!webhookSecret || webhookSecret.includes('Your')) return false;

  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');
  return timingSafeHexEquals(expected, String(signature));
}

export function generateInvoiceNumber(billId) {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `INV-SHR-${year}${month}-${billId.replace(/^BILL/, '')}`;
}
