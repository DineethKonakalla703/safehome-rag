import crypto from 'node:crypto';
import ChatbotConfirmation from '../../models/ChatbotConfirmation.js';
import { AppError } from '../../utils/http.js';

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export function hashOperationPayload(payload) {
  return crypto.createHash('sha256').update(canonicalJson(payload)).digest('hex');
}

export async function createConfirmation({
  userId,
  conversationId,
  intent,
  entities = {},
  argsHashOverride = null,
  channel = 'CHATBOT',
  toolName = null,
  actionKey = null,
  summary = '',
  ttlMinutes = 15,
}) {
  const argsHash = argsHashOverride || hashOperationPayload({ intent, toolName, actionKey, entities });
  return ChatbotConfirmation.create({
    confirmationId: crypto.randomUUID(),
    userId,
    conversationId,
    channel,
    intent,
    toolName,
    actionKey,
    argsHash,
    entities,
    summary,
    status: 'PENDING',
    expiresAt: new Date(Date.now() + ttlMinutes * 60000),
  });
}

/**
 * Atomically claims a PENDING, unexpired confirmation bound to the initiating user,
 * conversation/session, and operation payload hash. Prevents replay and concurrent races.
 */
export async function claimConfirmation({
  confirmationId,
  userId,
  conversationId,
  expectedHash = null,
}) {
  if (!confirmationId) {
    throw new AppError(409, 'A confirmationId from a pending preview is required.');
  }

  const now = new Date();
  const filter = {
    confirmationId,
    userId,
    conversationId,
    status: 'PENDING',
    expiresAt: { $gt: now },
    ...(expectedHash ? { argsHash: expectedHash } : {}),
  };

  const claimed = await ChatbotConfirmation.findOneAndUpdate(
    filter,
    { $set: { status: 'EXECUTING', confirmedAt: now } },
    { new: true }
  );

  if (!claimed) {
    const existing = await ChatbotConfirmation.findOne({ confirmationId }).lean();
    if (!existing) {
      throw new AppError(409, 'Confirmation request was not found.');
    }
    if (existing.userId !== userId || existing.conversationId !== conversationId) {
      throw new AppError(403, 'Confirmation does not belong to the authenticated user session.');
    }
    if (expectedHash && existing.argsHash && existing.argsHash !== expectedHash) {
      throw new AppError(409, 'Confirmation payload mismatch; approval binding failed.');
    }
    if (existing.expiresAt <= now) {
      await ChatbotConfirmation.updateOne(
        { confirmationId, status: 'PENDING' },
        { $set: { status: 'EXPIRED' } }
      );
      throw new AppError(409, 'This confirmation has expired. Please request the action again.');
    }
    throw new AppError(409, `This confirmation cannot be executed (current state: ${existing.status}).`);
  }

  return claimed;
}

export async function finalizeConfirmation(confirmationId, { success = true, result = null, error = null } = {}) {
  if (!confirmationId) return null;
  return ChatbotConfirmation.findOneAndUpdate(
    { confirmationId, status: 'EXECUTING' },
    {
      $set: {
        status: success ? 'CONFIRMED' : 'FAILED',
        executedAt: new Date(),
        executionResult: success ? result : null,
        executionError: success ? null : String(error || 'Execution failed'),
      },
    },
    { new: true }
  );
}

export async function rejectConfirmation({ confirmationId, userId, conversationId = null }) {
  if (!confirmationId) return null;
  const filter = {
    confirmationId,
    userId,
    ...(conversationId ? { conversationId } : {}),
    status: 'PENDING',
  };
  return ChatbotConfirmation.findOneAndUpdate(
    filter,
    { $set: { status: 'REJECTED', rejectedAt: new Date() } },
    { new: true }
  );
}

// Legacy alias kept cleanly atomic via claim + immediate confirm for single-step chatbot CRUD.
export async function consumeConfirmation({ confirmationId, userId, conversationId }) {
  return claimConfirmation({ confirmationId, userId, conversationId });
}

export async function cancelConfirmation({ confirmationId, userId }) {
  const record = await ChatbotConfirmation.findOneAndUpdate(
    { confirmationId, userId, status: 'PENDING' },
    { $set: { status: 'CANCELLED', rejectedAt: new Date() } },
    { new: true }
  );
  if (!record) throw new AppError(404, 'Pending confirmation not found.');
  return record;
}
