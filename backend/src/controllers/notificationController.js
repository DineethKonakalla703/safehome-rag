import Notification from '../models/Notification.js';
import { AppError, asyncHandler, ok } from '../utils/http.js';

function notificationScope(user) {
  const roleClause =
    user.role === 'MAIN_ADMIN'
      ? { role: user.role }
      : {
          role: user.role,
          communityId: user.communityId || '__none__',
          ...(['BLOCK_SUB_ADMIN', 'SECURITY'].includes(user.role) && user.blockId
            ? { $or: [{ blockId: user.blockId }, { blockId: null }] }
            : {}),
        };
  return { $or: [{ userId: user.userId }, roleClause] };
}

export const listNotifications = asyncHandler(async (req, res) =>
  ok(res, await Notification.find(notificationScope(req.user)).sort({ createdAt: -1 }).lean())
);

export const readNotification = asyncHandler(async (req, res) => {
  const record = await Notification.findOneAndUpdate(
    { notificationId: req.params.id, ...notificationScope(req.user) },
    { read: true },
    { new: true }
  );
  if (!record) throw new AppError(404, 'Notification not found.');
  ok(res, record);
});

export const readAllNotifications = asyncHandler(async (req, res) => {
  await Notification.updateMany({ ...notificationScope(req.user), read: false }, { read: true });
  ok(res, { markedAllRead: true });
});
