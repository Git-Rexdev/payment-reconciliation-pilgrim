import { outOfOrderCount } from './out-of-order.js';

describe('outOfOrderCount', () => {
  it('is 0 when events arrive in the order they happened (ties included)', () => {
    expect(outOfOrderCount([])).toBe(0);
    expect(outOfOrderCount([1, 2, 2, 3])).toBe(0);
  });

  it('counts one event delivered far too early as 1, not as everything after it', () => {
    expect(outOfOrderCount([1, 99, 2, 3, 4, 5])).toBe(1);
  });

  it('counts one late event as 1', () => {
    expect(outOfOrderCount([2, 3, 4, 1, 5])).toBe(1);
  });

  it('counts a swapped pair as 1 and a reversed run of n as n - 1', () => {
    expect(outOfOrderCount([1, 3, 2, 4])).toBe(1);
    expect(outOfOrderCount([4, 3, 2, 1])).toBe(3);
  });
});
