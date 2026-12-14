import crypto from 'node:crypto';
import { AppError } from '../../utils/http.js';
import { transformSensitiveText } from './piiRedactor.js';

const DEFAULT_TTL_MS = 15 * 60 * 1000;
const PII_PLACEHOLDER_RE = /\[\[PII_(PHONE|EMAIL|UPI|TOKEN|TEXT)_([a-f0-9]{10,24})\]\]/g;
const LITERAL_REDACTED_RE = /\[REDACTED(?:_[A-Z]+)?\]/i;

const vault = new Map();

function sweepExpired(now = Date.now()) {
  for (const [token, entry] of vault.entries()) {
    if (!entry || entry.expiresAt <= now) {
      vault.delete(token);
    }
  }
}

/**
 * Replaces sensitive spans in user text with opaque session- and user-bound references
 * while keeping raw PII in a short-lived server-side in-memory mapping.
 */
export function tokenizePiiInput(
  text,
  { userId, sessionId, contextKey = 'agent', ttlMs = DEFAULT_TTL_MS, now = Date.now() } = {}
) {
  if (typeof text !== 'string' || !text) return { text, refs: [] };
  if (!userId || !sessionId) {
    throw new AppError(400, 'userId and sessionId are required for privacy-preserving tokenization.');
  }
  sweepExpired(now);
  const refs = [];
  const tokenized = transformSensitiveText(text, (kind, rawValue) => {
    const id = crypto.randomBytes(8).toString('hex');
    const placeholder = `[[PII_${kind}_${id}]]`;
    vault.set(placeholder, {
      placeholder,
      kind,
      value: rawValue,
      userId,
      sessionId,
      contextKey,
      createdAt: now,
      expiresAt: now + Math.max(1000, Number(ttlMs) || DEFAULT_TTL_MS),
    });
    refs.push(placeholder);
    return placeholder;
  });
  return { text: tokenized, refs };
}

/**
 * Resolves opaque [[PII_*]] placeholders inside tool arguments strictly when bound
 * to the authenticated userId, sessionId, contextKey, and unexpired TTL.
 * Rejects legacy [REDACTED_*] markers, forged/unknown refs, cross-session refs, and expired refs.
 */
export function resolvePiiArguments(
  value,
  { userId, sessionId, contextKey = 'agent', now = Date.now(), path = 'input' } = {},
  depth = 0
) {
  if (depth > 8 || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (LITERAL_REDACTED_RE.test(value)) {
      throw new AppError(
        400,
        `Refused redacted placeholder in ${path}. Provide the original value in this session or use the CRM form directly.`
      );
    }
    const matches = [...value.matchAll(PII_PLACEHOLDER_RE)];
    if (!matches.length) return value;

    let out = value;
    for (const m of matches) {
      const placeholder = m[0];
      const entry = vault.get(placeholder);
      if (!entry) {
        throw new AppError(
          403,
          `Privacy reference ${placeholder} is unknown, forged, or expired. Ask the user to re-enter the value or open the CRM screen directly.`
        );
      }
      if (entry.expiresAt <= now) {
        vault.delete(placeholder);
        throw new AppError(
          409,
          `Privacy reference ${placeholder} has expired. Ask the user to re-enter the value or open the CRM screen directly.`
        );
      }
      if (entry.userId !== userId || entry.sessionId !== sessionId || entry.contextKey !== contextKey) {
        throw new AppError(
          403,
          `Privacy reference ${placeholder} does not belong to the active authenticated user session.`
        );
      }
      out = out.replace(placeholder, entry.value);
    }
    return out;
  }
  if (Array.isArray(value)) {
    return value.map((item, idx) =>
      resolvePiiArguments(item, { userId, sessionId, contextKey, now, path: `${path}[${idx}]` }, depth + 1)
    );
  }
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        resolvePiiArguments(v, { userId, sessionId, contextKey, now, path: `${path}.${k}` }, depth + 1),
      ])
    );
  }
  return value;
}

export function expirePiiRefsForSession({ userId, sessionId } = {}) {
  for (const [token, entry] of vault.entries()) {
    if ((!userId || entry.userId === userId) && (!sessionId || entry.sessionId === sessionId)) {
      vault.delete(token);
    }
  }
}

export function getPiiVaultEntryMetaForTests(placeholder) {
  const entry = vault.get(placeholder);
  if (!entry) return null;
  return { ...entry };
}

export function setPiiVaultExpiryForTests(placeholder, expiresAtMs) {
  const entry = vault.get(placeholder);
  if (entry) entry.expiresAt = expiresAtMs;
}
