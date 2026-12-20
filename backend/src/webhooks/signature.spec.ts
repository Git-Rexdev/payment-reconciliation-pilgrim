import { createHmac } from 'node:crypto';
import { sign, signatureProblem } from './signature.js';

const SECRET = 'test-webhook-secret-0123';
const body = Buffer.from('{"id":"evt_1","type":"payment.captured"}');

describe('webhook signatures', () => {
  it('signs like the gateway: hex HMAC-SHA256 of the raw body', () => {
    expect(sign(SECRET, body)).toBe(createHmac('sha256', SECRET).update(body).digest('hex'));
  });

  it('accepts the right signature, in either case and with stray whitespace', () => {
    expect(signatureProblem(SECRET, body, sign(SECRET, body))).toBeNull();
    expect(signatureProblem(SECRET, body, ` ${sign(SECRET, body).toUpperCase()} `)).toBeNull();
  });

  it('rejects a signature made with another secret (the forged event)', () => {
    expect(signatureProblem(SECRET, body, sign(`${SECRET}x`, body))).toBe('bad_signature');
  });

  it('rejects a body changed after signing, even by one byte', () => {
    const tampered = Buffer.from(body.toString().replace('evt_1', 'evt_2'));
    expect(signatureProblem(SECRET, tampered, sign(SECRET, body))).toBe('bad_signature');
  });

  it('rejects the same JSON re-serialised: only the exact bytes count', () => {
    const reformatted = Buffer.from(JSON.stringify(JSON.parse(body.toString()), null, 2));
    expect(signatureProblem(SECRET, reformatted, sign(SECRET, body))).toBe('bad_signature');
  });

  it('tells a missing signature from a malformed one', () => {
    expect(signatureProblem(SECRET, body, undefined)).toBe('missing_signature');
    expect(signatureProblem(SECRET, body, '')).toBe('missing_signature');
    expect(signatureProblem(SECRET, body, 'abc123')).toBe('malformed_signature');
    expect(signatureProblem(SECRET, body, `sha256=${sign(SECRET, body)}`)).toBe('malformed_signature');
    expect(signatureProblem(SECRET, body, 'z'.repeat(64))).toBe('malformed_signature');
  });
});
