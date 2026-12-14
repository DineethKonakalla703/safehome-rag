import mongoose from 'mongoose';

const paymentAttemptSchema = new mongoose.Schema({
  attemptId: { type: String, required: true, unique: true },
  billId: { type: String, required: true, index: true },
  residentId: { type: String, required: true, index: true },
  communityId: { type: String, default: null, index: true },
  orderId: { type: String, required: true, unique: true },
  paymentId: { type: String, default: null },
  idempotencyKey: { type: String, default: null },
  amountPaise: { type: Number, required: true, min: 1 },
  currency: { type: String, required: true, default: 'INR' },
  mode: { type: String, required: true, enum: ['live', 'simulation'] },
  status: {
    type: String,
    required: true,
    enum: ['Created', 'Captured', 'Failed', 'DuplicateCapturedNeedsReconciliation'],
    default: 'Created',
  },
  capturedAt: { type: Date, default: null },
  reconciliationNote: { type: String, default: null },
}, { timestamps: true, versionKey: false });

// Enforce database-level cross-bill / cross-attempt paymentId uniqueness once captured.
paymentAttemptSchema.index(
  { paymentId: 1 },
  { unique: true, partialFilterExpression: { paymentId: { $type: 'string' } } }
);
paymentAttemptSchema.index(
  { billId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);

export default mongoose.model('PaymentAttempt', paymentAttemptSchema);
