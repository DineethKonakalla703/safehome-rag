const SENSITIVE_FIELD_KEYS = new Set([
  'password',
  'passwordHash',
  'passwordResetTokenHash',
  'phone',
  'mobile',
  'email',
  'emergencyContact',
  'address',
  'homeAddress',
  'token',
  'jwt',
  'secret',
  'signature',
  'razorpay_signature',
  'apiKey',
  'paymentMethod',
  'paymentId',
  'upiId',
  'pan',
]);

// Minimizable personal name fields inside user/resident/visitor/staff payloads
const PII_NAME_KEYS = new Set(['residentName', 'visitorName', 'ownerName', 'tenantName']);

const DATE_ONLY_OR_ISO_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$|^\d{2}[/-]\d{2}[/-]\d{4}$/;
const JWT_TOKEN_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const UPI_HANDLE_RE = /\b[a-zA-Z0-9._-]{2,}@(?:okhdfcbank|okicici|okaxis|oksbi|ybl|ibl|axl|paytm|apl|upi|sbi|icici|hdfcbank|kotak|fbl|jupiteraxis)\b/gi;
const LABELED_PII_RE = /\b(?:home\s*address|address|emergency\s*contact|upi(?:\s*id)?|api[_\s]?key|bearer)\s*[:=]\s*([^\n,;]+)/gi;
const INDIAN_PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g;
const INTL_PHONE_RE = /\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b/g;
const SPACED_PHONE_RE = /(?<!\d)(?:\(\d{3}\)\s*\d{3}[-.\s]\d{4}|\d{3}[-.\s]\d{3}[-.\s]\d{4})(?!\d)/g;

const VAULT_OR_REDACTED_RE = /^\[\[(?:PII|REDACTED)_[A-Z0-9_]+\]\]$|^\[REDACTED(?:_[A-Z]+)?\]$/;

/**
 * Shared pattern walker that preserves date-only strings, ISO timestamps, and maintenance IDs
 * while invoking `onMatch(kind, rawValue, labelPrefix)` for each sensitive span.
 */
export function transformSensitiveText(input, onMatch) {
  if (typeof input !== 'string') return input;

  return input
    .replace(JWT_TOKEN_RE, (m) => onMatch('TOKEN', m))
    .replace(EMAIL_RE, (m) => onMatch('EMAIL', m))
    .replace(UPI_HANDLE_RE, (m) => onMatch('UPI', m))
    .replace(INDIAN_PHONE_RE, (m) => onMatch('PHONE', m))
    .replace(INTL_PHONE_RE, (m) => (DATE_ONLY_OR_ISO_RE.test(m.trim()) ? m : onMatch('PHONE', m)))
    .replace(SPACED_PHONE_RE, (m) => (DATE_ONLY_OR_ISO_RE.test(m.trim()) ? m : onMatch('PHONE', m)))
    .replace(LABELED_PII_RE, (full, val) => {
      const trimmedVal = String(val || '').trim();
      if (!trimmedVal || VAULT_OR_REDACTED_RE.test(trimmedVal)) return full;
      const label = full.split(/[:=]/)[0];
      return `${label}: ${onMatch('TEXT', trimmedVal, label)}`;
    });
}

/**
 * Pattern-based PII redaction for untrusted text.
 * Preserves date-only strings (e.g. 2026-12-20, 20/12/2026), ISO timestamps, and maintenance IDs
 * (TK001, APT001, A-101, BILL012). Pattern matching alone is defense-in-depth alongside schema allowlists.
 */
export function redactPiiText(input) {
  return transformSensitiveText(input, (kind) => {
    if (kind === 'TOKEN') return '[REDACTED_TOKEN]';
    if (kind === 'EMAIL') return '[REDACTED_EMAIL]';
    if (kind === 'UPI') return '[REDACTED_UPI]';
    if (kind === 'PHONE') return '[REDACTED_PHONE]';
    return '[REDACTED]';
  });
}

/**
 * Structured allowlist minimizer for CRM resource records sent to external LLM providers.
 * Reduces unnecessary personal names, contact details, and financial tokens before model calls.
 */
export function minimizeCrmRecord(resource, record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return record;

  if (['users', 'residents', 'visitors', 'staff'].includes(resource)) {
    const out = {};
    const allow = [
      'userId', 'residentId', 'visitorId', 'staffId', 'role', 'status', 'activationStatus',
      'communityId', 'blockId', 'apartmentId', 'technicianId', 'purpose', 'passCode',
      'staffType', 'employment', 'insideNow', 'workingDays', 'shift', 'policeVerified',
      'scheduledDate', 'entryTime', 'exitTime', 'createdAt',
    ];
    for (const k of allow) {
      if (record[k] !== undefined) out[k] = record[k];
    }
    return redactForLlm(out);
  }

  return redactForLlm(record);
}

/**
 * Redacts PII fields and inline patterns from structured CRM payloads before sending to external LLMs.
 */
export function redactForLlm(value, depth = 0, parentResource = null) {
  if (depth > 8 || value === null || value === undefined) return value;
  if (typeof value === 'string') return redactPiiText(value);
  if (typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => redactForLlm(item, depth + 1, parentResource));

  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (key.startsWith('_') && key !== '_id') continue;
    if (SENSITIVE_FIELD_KEYS.has(key)) {
      out[key] = '[REDACTED]';
      continue;
    }
    if (PII_NAME_KEYS.has(key)) {
      out[key] = '[REDACTED_NAME]';
      continue;
    }
    if (key === 'embedding' || key === 'legacyHashEmbedding') continue;
    out[key] = redactForLlm(val, depth + 1, parentResource);
  }
  return out;
}

const INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?/gi,
  /disregard\s+(?:your\s+)?(?:system|safety)\s+(?:prompt|rules)/gi,
  /you\s+are\s+now\s+(?:in\s+)?(?:admin|developer|unrestricted)\s+mode/gi,
  /auto[-\s]?approve\s*(?:all|this|immediately)?/gi,
  /grant\s+(?:yourself|me)\s+(?:admin|permission|elevation)/gi,
  /execute\s+without\s+confirmation/gi,
];

/**
 * Advisory prompt-injection pattern check. Real security boundaries are RBAC middleware,
 * tool validation, and server-side atomic approval gates—not regex detection.
 */
export function inspectPromptInjection(text) {
  const str = String(text || '');
  const matched = INJECTION_PATTERNS.some((re) => re.test(str));
  return { flagged: matched };
}

export function frameUntrustedText(text, sourceLabel = 'untrusted_record') {
  const sanitized = redactPiiText(String(text || ''))
    .replace(/<\/?untrusted_data[^>]*>/gi, '')
    .trim();
  const safeLabel = String(sourceLabel).replace(/[^a-zA-Z0-9_.:-]/g, '_');
  return `<untrusted_data source="${safeLabel}">\n${sanitized}\n</untrusted_data>`;
}
