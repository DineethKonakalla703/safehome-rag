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
]);

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const INDIAN_PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g;
const GENERIC_PHONE_RE = /\b\+?\d[\d\s()-]{8,14}\d\b/g;

export function redactPiiText(input) {
  if (typeof input !== 'string') return input;
  return input
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(INDIAN_PHONE_RE, '[REDACTED_PHONE]')
    .replace(GENERIC_PHONE_RE, '[REDACTED_NUMBER]');
}

/**
 * Redacts PII fields and inline phone/email patterns from CRM payloads before sending to external LLMs.
 */
export function redactForLlm(value, depth = 0) {
  if (depth > 8 || value === null || value === undefined) return value;
  if (typeof value === 'string') return redactPiiText(value);
  if (typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => redactForLlm(item, depth + 1));

  const out = {};
  for (const [key, val] of Object.entries(value)) {
    if (key.startsWith('_') && key !== '_id') continue;
    if (SENSITIVE_FIELD_KEYS.has(key)) {
      out[key] = '[REDACTED]';
      continue;
    }
    if (key === 'embedding' || key === 'legacyHashEmbedding') continue;
    out[key] = redactForLlm(val, depth + 1);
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
 * Flags prompt-injection attempts inside untrusted text and wraps content inside explicit delimiters.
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
