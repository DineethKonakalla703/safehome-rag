import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    confirmationId: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    conversationId: { type: String, required: true, index: true },
    channel: { type: String, enum: ['CHATBOT', 'AGENT'], default: 'CHATBOT' },
    intent: { type: String, required: true },
    toolName: { type: String, default: null },
    actionKey: { type: String, default: null },
    argsHash: { type: String, default: null },
    entities: { type: mongoose.Schema.Types.Mixed, default: {} },
    summary: { type: String, default: '' },
    status: {
      type: String,
      enum: ['PENDING', 'EXECUTING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'FAILED'],
      default: 'PENDING',
      index: true,
    },
    expiresAt: { type: Date, required: true },
    confirmedAt: Date,
    executedAt: Date,
    rejectedAt: Date,
    executionResult: { type: mongoose.Schema.Types.Mixed, default: null },
    executionError: { type: String, default: null },
  },
  { timestamps: true, versionKey: false }
);

// Single TTL index definition on expiresAt (removes duplicate index warning).
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ userId: 1, status: 1, createdAt: -1 });

export default mongoose.model('ChatbotConfirmation', schema);
