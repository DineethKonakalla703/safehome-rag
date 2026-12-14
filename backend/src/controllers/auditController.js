import AuditLog from '../models/AuditLog.js';
import { scopedFilter } from '../middleware/auth.js';
import { asyncHandler, ok } from '../utils/http.js';

export const listAuditLogs = asyncHandler(async (req, res) => {
  const baseFilter = scopedFilter(req.user, { blockField: 'blockId' });
  const queryFilter = {};
  if (req.user.role === 'MAIN_ADMIN' && req.query.communityId) {
    queryFilter.communityId = String(req.query.communityId);
  }
  if (req.query.entityType) {
    queryFilter.entityType = String(req.query.entityType);
  }
  ok(res, await AuditLog.find({ ...baseFilter, ...queryFilter }).sort({ createdAt: -1 }).limit(500).lean());
});
