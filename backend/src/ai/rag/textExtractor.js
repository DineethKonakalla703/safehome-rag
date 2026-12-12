import crypto from 'node:crypto';

export const extractText = (input) =>
  String(input || '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

export const computeContentHash = (text) =>
  crypto.createHash('sha256').update(extractText(text)).digest('hex');

/**
 * Splits text into sentence/paragraph-aware chunks with configurable overlap.
 * Supports either `splitText(text, maxLengthNumber)` or `splitText(text, { maxLength, overlapWords })`.
 */
export function splitText(text, options = 750) {
  const normalized = extractText(text);
  if (!normalized) return [];

  const maxLength = typeof options === 'number' ? options : Number(options?.maxLength || 750);
  const overlapWords = typeof options === 'number' ? 20 : Number(options?.overlapWords ?? 20);

  // Split by paragraph breaks first, then sentences inside large paragraphs
  const segments = normalized
    .split(/\n+/)
    .flatMap((para) => {
      const trimmed = para.trim();
      if (!trimmed) return [];
      if (trimmed.length <= maxLength) return [trimmed];
      return trimmed.split(/(?<=[.!?])\s+/).filter(Boolean);
    });

  const chunks = [];
  let current = '';

  for (const seg of segments) {
    if (seg.length > maxLength) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      const words = seg.split(/\s+/);
      let piece = '';
      for (const word of words) {
        const candidate = `${piece} ${word}`.trim();
        if (candidate.length > maxLength && piece) {
          chunks.push(piece);
          const overlap = overlapWords > 0 ? piece.split(/\s+/).slice(-overlapWords).join(' ') : '';
          piece = `${overlap} ${word}`.trim();
        } else {
          piece = candidate;
        }
      }
      if (piece) current = piece;
      continue;
    }

    const combined = current ? `${current} ${seg}` : seg;
    if (combined.length > maxLength && current) {
      chunks.push(current);
      const overlap = overlapWords > 0 ? current.split(/\s+/).slice(-overlapWords).join(' ') : '';
      current = overlap && `${overlap} ${seg}`.length <= maxLength ? `${overlap} ${seg}`.trim() : seg;
    } else {
      current = combined;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}
