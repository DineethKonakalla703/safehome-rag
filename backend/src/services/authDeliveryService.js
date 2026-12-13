let testDeliverySink = null;

/**
 * Registers an in-memory delivery sink strictly for isolated NODE_ENV=test verification.
 * HTTP endpoints never return password reset tokens or plaintext temporary passwords.
 */
export function registerTestAuthDeliverySink(sink) {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('Test auth delivery sink is only allowed when NODE_ENV=test.');
  }
  testDeliverySink = typeof sink === 'function' ? sink : null;
}

export function clearTestAuthDeliverySink() {
  testDeliverySink = null;
}

export async function deliverPasswordResetToken({ user, token, expiresAt }) {
  if (process.env.NODE_ENV === 'test' && typeof testDeliverySink === 'function') {
    await testDeliverySink({
      type: 'PASSWORD_RESET',
      userId: user.userId,
      email: user.email,
      token,
      expiresAt,
    });
    return { delivered: true, channel: 'test-sink' };
  }

  // Trusted external mail adapter (e.g. SMTP) would dispatch here when configured.
  // Never log raw reset tokens or return them in HTTP responses.
  return { delivered: false, channel: 'unconfigured' };
}

export async function deliverInviteCredentials({ user, temporaryPassword }) {
  if (process.env.NODE_ENV === 'test' && typeof testDeliverySink === 'function') {
    await testDeliverySink({
      type: 'INVITE_RESENT',
      userId: user.userId,
      email: user.email,
      temporaryPassword,
    });
    return { delivered: true, channel: 'test-sink' };
  }

  // Never log raw temporary passwords or return them in HTTP responses.
  return { delivered: false, channel: 'unconfigured' };
}
