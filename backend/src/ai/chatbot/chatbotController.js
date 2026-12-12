import AIConversation from '../../models/AIConversation.js';
import User from '../../models/User.js';
import { AppError, nextPublicId } from '../../utils/http.js';
import { writeAIAudit } from '../aiAuditLogger.js';
import { normalizeEntitiesAsync } from './entityExtractor.js';
import { detectIntent } from './intentDetector.js';
import { canUseIntent, sensitiveIntent } from './permissionGuard.js';
import { routeTool } from './toolRouter.js';
import {
  claimConfirmation,
  createConfirmation,
  finalizeConfirmation,
} from './confirmationStore.js';

export async function processChatMessage({ message, conversationId, confirmationId, confirm = false, user }) {
  let activeUser = user;
  if (confirm && user?.userId) {
    // Revalidate user active status and current role before executing any confirmed mutation.
    const freshUser = await User.findOne({ userId: user.userId }).lean();
    if (!freshUser || freshUser.status !== 'Active') {
      throw new AppError(403, 'Your account is inactive or no longer exists.');
    }
    activeUser = freshUser;
  }

  let detected = await detectIntent(message, activeUser.role);
  let entities = await normalizeEntitiesAsync(detected.intent, detected.entities, message);
  const id = conversationId || (await nextPublicId(AIConversation, 'conversationId', 'CONV'));
  let conversation = await AIConversation.findOne({ conversationId: id, userId: activeUser.userId });
  if (!conversation) {
    conversation = await AIConversation.create({
      conversationId: id,
      userId: activeUser.userId,
      role: activeUser.role,
      title: message.slice(0, 80),
      messages: [],
    });
  }
  conversation.messages.push({ role: 'user', content: message, intent: detected.intent });

  let claimedRecord = null;
  if (confirm) {
    claimedRecord = await claimConfirmation({
      confirmationId,
      userId: activeUser.userId,
      conversationId: id,
    });
    detected = { ...detected, intent: claimedRecord.intent, requiresConfirmation: true };
    entities = claimedRecord.entities || {};
  }

  await writeAIAudit({
    action: 'CHATBOT_INTENT_DETECTED',
    entityType: 'AIConversation',
    entityId: id,
    actorId: activeUser.userId,
    message: `${detected.intent} detected.`,
  });

  if (!canUseIntent(activeUser.role, detected.intent)) {
    if (claimedRecord) {
      await finalizeConfirmation(claimedRecord.confirmationId, {
        success: false,
        error: 'Role no longer permitted for this operation.',
      });
    }
    const response = 'This action is not permitted for your role.';
    conversation.messages.push({ role: 'assistant', content: response, intent: detected.intent });
    await conversation.save();
    await writeAIAudit({
      action: 'CHATBOT_ACTION_DENIED',
      entityType: 'AIConversation',
      entityId: id,
      actorId: activeUser.userId,
      message: `${activeUser.role} denied ${detected.intent}.`,
    });
    return {
      conversationId: id,
      intent: detected.intent,
      entities,
      requiresConfirmation: false,
      response,
      denied: true,
    };
  }

  if ((detected.requiresConfirmation || sensitiveIntent(detected.intent)) && !confirm) {
    const pending = await createConfirmation({
      userId: activeUser.userId,
      conversationId: id,
      channel: 'CHATBOT',
      intent: detected.intent,
      entities,
    });
    const response = `${detected.response} Confirmation is required before any sensitive action.`;
    conversation.messages.push({ role: 'assistant', content: response, intent: detected.intent });
    await conversation.save();
    await writeAIAudit({
      action: 'CHATBOT_ACTION_REQUESTED',
      entityType: 'AIConversation',
      entityId: id,
      actorId: activeUser.userId,
      message: `${detected.intent} awaiting confirmation.`,
    });
    return {
      conversationId: id,
      confirmationId: pending.confirmationId,
      intent: detected.intent,
      entities,
      preview: { intent: detected.intent, entities, expiresAt: pending.expiresAt },
      requiresConfirmation: true,
      response,
    };
  }

  if (confirm) {
    await writeAIAudit({
      action: 'CHATBOT_ACTION_CONFIRMED',
      entityType: 'AIConversation',
      entityId: id,
      actorId: activeUser.userId,
      message: `${detected.intent} confirmed.`,
    });
  }

  try {
    const data = await routeTool({ intent: detected.intent, entities, user: activeUser });
    if (claimedRecord) {
      await finalizeConfirmation(claimedRecord.confirmationId, {
        success: true,
        result: { message: data?.message || 'Completed' },
      });
    }
    const response = data?.message || detected.response || 'Request completed within your authorized scope.';
    conversation.messages.push({ role: 'assistant', content: response, intent: detected.intent });
    await conversation.save();
    return { conversationId: id, intent: detected.intent, entities, requiresConfirmation: false, response, data };
  } catch (error) {
    if (claimedRecord) {
      await finalizeConfirmation(claimedRecord.confirmationId, {
        success: false,
        error: error.message,
      });
    }
    throw error;
  }
}
