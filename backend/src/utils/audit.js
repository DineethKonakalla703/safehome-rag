import AuditLog from '../models/AuditLog.js';

export function writeAudit({ action, entityType, entityId, actorId, communityId = null, blockId = null, message }) {
  return AuditLog.create({ action, entityType, entityId, actorId, communityId, blockId, message });
}
