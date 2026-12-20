import { createHmac, timingSafeEqual } from 'node:crypto';

export type SignatureProblem = 'missing_signature' | 'malformed_signature' | 'bad_signature';

/** The signature the gateway puts in X-Signature: hex HMAC-SHA256 of the raw body. */
export function sign(secret: string, rawBody: Buffer): string {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

/**
 * Checks X-Signature against the exact bytes received. Returns what's wrong,
 * or null when the body really was signed with our secret.
 *
 * The comparison is on the 32 decoded bytes with timingSafeEqual, so the time
 * it takes doesn't reveal how much of a guessed signature was right.
 */
export function signatureProblem(secret: string, rawBody: Buffer, header: string | undefined): SignatureProblem | null {
  if (!header) return 'missing_signature';
  const hex = header.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hex)) return 'malformed_signature';
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  return timingSafeEqual(Buffer.from(hex, 'hex'), expected) ? null : 'bad_signature';
}
