let testDeliverySink = null;
let configuredDeliveryAdapter = null;

/**
 * Registers an in-memory delivery sink strictly for isolated NODE_ENV=test verification.
 * HTTP endpoints never return password reset tokens, invite tokens, or plaintext passwords.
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

/**
 * Registers a custom external mail/notification adapter (e.g. SMTP transport wrapper).
 */
export function registerAuthDeliveryAdapter(adapter) {
  configuredDeliveryAdapter = typeof adapter === 'function' ? adapter : null;
}

export function clearAuthDeliveryAdapter() {
  configuredDeliveryAdapter = null;
}

export function isAuthDeliveryConfigured() {
  if (process.env.NODE_ENV === 'test' && typeof testDeliverySink === 'function') {
    return true;
  }
  if (typeof configuredDeliveryAdapter === 'function') {
    return true;
  }
  if (process.env.NODE_ENV !== 'test' && process.env.AUTH_DELIVERY_WEBHOOK_URL) {
    return true;
  }
  return false;
}

async function dispatchAuthNotification(payload) {
  if (process.env.NODE_ENV === 'test') {
    if (typeof testDeliverySink === 'function') {
      try {
        const res = await testDeliverySink(payload);
        if (res && res.delivered === false) {
          return {
            delivered: false,
            channel: 'test-sink',
            error: res.error || 'Delivery rejected by test sink.',
          };
        }
        return { delivered: true, channel: 'test-sink' };
      } catch (err) {
        return {
          delivered: false,
          channel: 'test-sink',
          error: err?.message || 'Test delivery sink threw an error.',
        };
      }
    }
    if (typeof configuredDeliveryAdapter !== 'function') {
      return {
        delivered: false,
        channel: 'unconfigured',
        error: 'Auth delivery service is not configured.',
      };
    }
  }

  if (typeof configuredDeliveryAdapter === 'function') {
    try {
      const res = await configuredDeliveryAdapter(payload);
      if (res && res.delivered === false) {
        return {
          delivered: false,
          channel: res.channel || 'adapter',
          error: res.error || 'Delivery adapter failed.',
        };
      }
      return { delivered: true, channel: res?.channel || 'adapter' };
    } catch (err) {
      return {
        delivered: false,
        channel: 'adapter',
        error: err?.message || 'Delivery adapter error.',
      };
    }
  }

  const webhookUrl = process.env.AUTH_DELIVERY_WEBHOOK_URL;
  if (webhookUrl && process.env.NODE_ENV !== 'test') {
    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(process.env.AUTH_DELIVERY_WEBHOOK_TOKEN
            ? { Authorization: `Bearer ${process.env.AUTH_DELIVERY_WEBHOOK_TOKEN}` }
            : {}),
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        return {
          delivered: false,
          channel: 'webhook',
          error: `Delivery webhook responded with status ${response.status}.`,
        };
      }
      return { delivered: true, channel: 'webhook' };
    } catch (err) {
      return {
        delivered: false,
        channel: 'webhook',
        error: err?.message || 'Delivery webhook request failed.',
      };
    }
  }

  // Note: real SMTP delivery is not configured/verified locally; never report delivery as succeeded.
  return {
    delivered: false,
    channel: 'unconfigured',
    error: 'Auth delivery service is not configured.',
  };
}

export async function deliverPasswordResetToken({ user, token, expiresAt }) {
  return dispatchAuthNotification({
    type: 'PASSWORD_RESET',
    userId: user.userId,
    email: user.email,
    token,
    expiresAt,
  });
}

export async function deliverInviteSetupLink({ user, inviteToken, expiresAt, setupPath }) {
  return dispatchAuthNotification({
    type: 'INVITE_SETUP_LINK',
    userId: user.userId,
    email: user.email,
    token: inviteToken,
    setupPath,
    expiresAt,
  });
}

// Legacy alias kept non-mutating
export async function deliverInviteCredentials({ user, temporaryPassword }) {
  return dispatchAuthNotification({
    type: 'INVITE_RESENT',
    userId: user.userId,
    email: user.email,
    temporaryPassword,
  });
}
