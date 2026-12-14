import User from '../models/User.js';
import { signToken } from '../utils/auth.js';
import { AppError, asyncHandler, ok, requireFields } from '../utils/http.js';
import crypto from 'node:crypto';
import { writeAudit } from '../utils/audit.js';
import { scopedFilter } from '../middleware/auth.js';
import {
  deliverInviteSetupLink,
  deliverPasswordResetToken,
  isAuthDeliveryConfigured,
} from '../services/authDeliveryService.js';

const safeUser = (user) => ({
  userId: user.userId,
  name: user.name,
  email: user.email,
  role: user.role,
  communityId: user.communityId,
  blockId: user.blockId,
  apartmentId: user.apartmentId,
  technicianId: user.technicianId,
  status: user.status,
  activationStatus: user.activationStatus,
  mustChangePassword: user.mustChangePassword,
});

export const login = asyncHandler(async (req, res) => {
  requireFields(req.body, ['email', 'password']);
  const user = await User.findOne({ email: req.body.email.toLowerCase() }).select('+password');
  if (!user || !(await user.comparePassword(req.body.password))) throw new AppError(401, 'Invalid email or password.');
  if (user.status !== 'Active') throw new AppError(403, 'This account is inactive.');
  ok(res, { token: signToken(user), user: safeUser(user) });
});

export const me = asyncHandler(async (req, res) => ok(res, safeUser(req.user)));

export const changePassword = asyncHandler(async (req, res) => {
  requireFields(req.body, ['currentPassword', 'newPassword']);
  if (String(req.body.newPassword).length < 8) {
    throw new AppError(400, 'New password must contain at least 8 characters.');
  }
  const user = await User.findOne({ userId: req.user.userId }).select('+password');
  if (!(await user.comparePassword(req.body.currentPassword))) {
    throw new AppError(401, 'Current password is incorrect.');
  }
  user.password = req.body.newPassword;
  user.mustChangePassword = false;
  user.activationStatus = 'ACTIVE';
  user.activatedAt = new Date();
  await user.save();
  await writeAudit({
    action: 'PASSWORD_CHANGED',
    entityType: 'User',
    entityId: user.userId,
    actorId: user.userId,
    communityId: user.communityId,
    blockId: user.blockId,
    message: 'Password changed securely.',
  });
  ok(res, { changed: true });
});

export const requestPasswordReset = asyncHandler(async (req, res) => {
  requireFields(req.body, ['email']);

  // Fail closed uniformly for all emails (existing & nonexistent) when delivery is unconfigured,
  // avoiding false internal delivery claims and preserving account-enumeration resistance.
  if (!isAuthDeliveryConfigured()) {
    throw new AppError(503, 'Password reset delivery is not configured. Please contact your administrator.');
  }

  const user = await User.findOne({ email: String(req.body.email).toLowerCase() }).select(
    '+passwordResetTokenHash +passwordResetExpiresAt'
  );
  if (user && user.status === 'Active') {
    const prevHash = user.passwordResetTokenHash;
    const prevExpires = user.passwordResetExpiresAt;

    const token = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 60000);
    await User.updateOne(
      { userId: user.userId, status: 'Active' },
      { $set: { passwordResetTokenHash: tokenHash, passwordResetExpiresAt: expiresAt } }
    );

    const delivery = await deliverPasswordResetToken({ user, token, expiresAt });
    if (!delivery?.delivered) {
      // Conditional CAS rollback: only revert if a newer concurrent request has not replaced tokenHash.
      await User.updateOne(
        { userId: user.userId, passwordResetTokenHash: tokenHash },
        { $set: { passwordResetTokenHash: prevHash || null, passwordResetExpiresAt: prevExpires || null } }
      );
      await writeAudit({
        action: 'PASSWORD_RESET_DELIVERY_FAILED',
        entityType: 'User',
        entityId: user.userId,
        actorId: user.userId,
        communityId: user.communityId,
        blockId: user.blockId,
        message: `Password reset delivery failed (${delivery?.channel || 'unknown'}).`,
      });
    } else {
      await writeAudit({
        action: 'PASSWORD_RESET_REQUESTED',
        entityType: 'User',
        entityId: user.userId,
        actorId: user.userId,
        communityId: user.communityId,
        blockId: user.blockId,
        message: `Password reset token dispatched via ${delivery.channel}.`,
      });
    }
  }
  ok(res, { message: 'If the account exists, reset instructions have been sent.' });
});

export const resetPassword = asyncHandler(async (req, res) => {
  requireFields(req.body, ['token', 'newPassword']);
  if (String(req.body.newPassword).length < 8) {
    throw new AppError(400, 'New password must contain at least 8 characters.');
  }
  const hash = crypto.createHash('sha256').update(req.body.token).digest('hex');
  const user = await User.findOne({
    passwordResetTokenHash: hash,
    passwordResetExpiresAt: { $gt: new Date() },
  }).select('+password +passwordResetTokenHash +passwordResetExpiresAt');
  if (!user) throw new AppError(400, 'Reset token is invalid or expired.');

  user.password = req.body.newPassword;
  user.passwordResetTokenHash = null;
  user.passwordResetExpiresAt = null;
  user.mustChangePassword = false;
  user.activationStatus = 'ACTIVE';
  user.activatedAt = new Date();
  await user.save();

  await writeAudit({
    action: 'PASSWORD_RESET',
    entityType: 'User',
    entityId: user.userId,
    actorId: user.userId,
    communityId: user.communityId,
    blockId: user.blockId,
    message: 'Password reset completed.',
  });
  ok(res, { reset: true });
});

export const resendInvite = asyncHandler(async (req, res) => {
  const userScope = scopedFilter(req.user, { residentField: 'userId', blockField: 'blockId' });
  const user = await User.findOne({ userId: req.params.id, ...userScope }).select('+inviteTokenHash +inviteExpiresAt');
  if (!user) throw new AppError(404, 'User not found.');
  if (user.status !== 'Active') throw new AppError(409, 'Cannot send invitation to an inactive user account.');

  // Never mutate existing credentials or lock the user out when delivery is unavailable or fails.
  if (!isAuthDeliveryConfigured()) {
    throw new AppError(503, 'Invitation delivery is not configured. Existing user credentials were preserved.');
  }

  const prevTokenHash = user.inviteTokenHash;
  const prevExpiresAt = user.inviteExpiresAt;
  const prevInvitedAt = user.invitedAt;

  const inviteToken = crypto.randomBytes(24).toString('hex');
  const inviteTokenHash = crypto.createHash('sha256').update(inviteToken).digest('hex');
  const expiresAt = new Date(Date.now() + 24 * 3600 * 1000);
  const invitedAt = new Date();
  await User.updateOne(
    { userId: user.userId, status: 'Active' },
    { $set: { inviteTokenHash, inviteExpiresAt: expiresAt, invitedAt } }
  );

  const delivery = await deliverInviteSetupLink({
    user,
    inviteToken,
    expiresAt,
    setupPath: `/accept-invite?token=${inviteToken}`,
  });
  if (!delivery?.delivered) {
    // Conditional CAS rollback: never overwrite a newer successful resend's inviteTokenHash.
    await User.updateOne(
      { userId: user.userId, inviteTokenHash },
      {
        $set: {
          inviteTokenHash: prevTokenHash || null,
          inviteExpiresAt: prevExpiresAt || null,
          invitedAt: prevInvitedAt || null,
        },
      }
    );
    await writeAudit({
      action: 'USER_INVITE_DELIVERY_FAILED',
      entityType: 'User',
      entityId: user.userId,
      actorId: req.user.userId,
      communityId: user.communityId,
      blockId: user.blockId,
      message: `Invitation setup link delivery failed (${delivery?.channel || 'unknown'}); existing credentials preserved.`,
    });
    throw new AppError(502, 'Failed to deliver invitation setup link. Existing user credentials were preserved.');
  }

  await writeAudit({
    action: 'USER_INVITE_RESENT',
    entityType: 'User',
    entityId: user.userId,
    actorId: req.user.userId,
    communityId: user.communityId,
    blockId: user.blockId,
    message: `Expiring account setup invitation dispatched via ${delivery.channel}.`,
  });
  ok(res, {
    userId: user.userId,
    activationStatus: user.activationStatus,
    invitedAt,
    deliveryChannel: delivery.channel,
  });
});

export const acceptInvite = asyncHandler(async (req, res) => {
  requireFields(req.body, ['token', 'newPassword']);
  if (String(req.body.newPassword).length < 8) {
    throw new AppError(400, 'New password must contain at least 8 characters.');
  }
  const hash = crypto.createHash('sha256').update(req.body.token).digest('hex');
  const query = {
    inviteTokenHash: hash,
    inviteExpiresAt: { $gt: new Date() },
    status: 'Active',
    ...(req.body.email ? { email: String(req.body.email).toLowerCase().trim() } : {}),
  };
  const user = await User.findOne(query).select('+password +inviteTokenHash +inviteExpiresAt');
  if (!user) throw new AppError(400, 'Invitation setup link is invalid or expired.');

  user.password = req.body.newPassword;
  user.inviteTokenHash = null;
  user.inviteExpiresAt = null;
  user.mustChangePassword = false;
  user.activationStatus = 'ACTIVE';
  user.activatedAt = new Date();
  await user.save();

  await writeAudit({
    action: 'USER_INVITE_ACCEPTED',
    entityType: 'User',
    entityId: user.userId,
    actorId: user.userId,
    communityId: user.communityId,
    blockId: user.blockId,
    message: 'Account activated via single-use invitation setup link.',
  });
  ok(res, { accepted: true });
});
