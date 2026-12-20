/** Tries per alert before it's marked failed: about an hour of retrying in all. */
export const MAX_ATTEMPTS = 8;

const FIRST_DELAY_MS = 30_000;
const MAX_DELAY_MS = 60 * 60_000;

/**
 * How long to wait after a failed attempt (1-based): 30 s, 1 min, 2 min, 4 min…
 * up to an hour, and never sooner than Slack asked for with Retry-After.
 */
export function retryDelayMs(attempt: number, retryAfterMs = 0): number {
  const backoff = Math.min(FIRST_DELAY_MS * 2 ** Math.max(0, attempt - 1), MAX_DELAY_MS);
  return Math.max(backoff, retryAfterMs);
}
