import User from '../models/User.js';
import { asyncHandler, ok } from '../utils/http.js';

export const listUsers = asyncHandler(async (req, res) => {
  const filter =
    req.user.role === 'MAIN_ADMIN'
      ? {}
      : req.user.role === 'FACILITY_MANAGER'
      ? { communityId: req.user.communityId || '__none__' }
      : { communityId: req.user.communityId || '__none__', blockId: req.user.blockId || '__none__' };
  ok(res, await User.find(filter).sort({ userId: 1 }).lean());
});

export const listDemoUsers = asyncHandler(async (req, res) => {
  if (process.env.NODE_ENV === 'production' || String(process.env.ALLOW_DEMO_USER_DISCOVERY).toLowerCase() !== 'true') {
    return ok(res, []);
  }
  return ok(
    res,
    await User.find({
      role: { $in: ['MAIN_ADMIN', 'BLOCK_SUB_ADMIN', 'RESIDENT', 'TECHNICIAN'] },
      email: /@(?:test\.)?safehome(?:\.com|\.local)$/i,
    })
      .select('userId name email role blockId communityId -_id')
      .sort({ userId: 1 })
      .lean()
  );
});
