/**
 * How many events arrived out of order: the fewest you would have to pull out
 * for the rest to be in the order they happened. One event delivered a week
 * early counts as 1, not as every event that came after it.
 *
 * That is the count minus the longest subsequence already in time order,
 * found in O(n log n): tails[k] is the smallest last time of any in-order run
 * of length k + 1 seen so far.
 */
export function outOfOrderCount(timesInArrivalOrder: number[]): number {
  const tails: number[] = [];
  for (const time of timesInArrivalOrder) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid]! <= time) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = time;
  }
  return timesInArrivalOrder.length - tails.length;
}
