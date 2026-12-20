import { MAX_ATTEMPTS, retryDelayMs } from './retry.js';

describe('retryDelayMs', () => {
  it('doubles from 30 s', () => {
    expect([1, 2, 3, 4].map((n) => retryDelayMs(n))).toEqual([30_000, 60_000, 120_000, 240_000]);
  });

  it('never waits more than an hour', () => {
    expect(retryDelayMs(20)).toBe(3_600_000);
  });

  it('waits at least as long as Slack asked', () => {
    expect(retryDelayMs(1, 90_000)).toBe(90_000);
    expect(retryDelayMs(4, 5_000)).toBe(240_000);
  });

  it('gives up after about an hour of trying', () => {
    const waited = Array.from({ length: MAX_ATTEMPTS - 1 }, (_, i) => retryDelayMs(i + 1)).reduce((a, b) => a + b, 0);
    expect(waited / 60_000).toBeCloseTo(63.5, 0);
  });
});
