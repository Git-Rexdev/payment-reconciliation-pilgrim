import { Debounced } from './debounced.js';

describe('Debounced', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('runs once, after the requests stop for the quiet period', async () => {
    const task = vi.fn().mockResolvedValue(undefined);
    const d = new Debounced(task, vi.fn());
    for (let i = 0; i < 100; i++) {
      d.request(1_000, 60_000);
      await vi.advanceTimersByTimeAsync(500); // a burst: never quiet for a whole second
    }
    expect(task).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('runs by the deadline even if the requests never stop', async () => {
    const task = vi.fn().mockResolvedValue(undefined);
    const d = new Debounced(task, vi.fn());
    for (let i = 0; i < 25; i++) {
      d.request(1_000, 10_000);
      await vi.advanceTimersByTimeAsync(500);
    }
    // 12.5 s of steady requests: one run at the 10 s deadline, the next not yet due.
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('lets a shorter wait bring the run forward, but not a longer one push it back', async () => {
    const task = vi.fn().mockResolvedValue(undefined);
    const d = new Debounced(task, vi.fn());
    d.request(30_000, 600_000); // webhook
    d.request(1_000, 1_000); // import finished
    d.request(30_000, 600_000); // another webhook can't delay past the import's deadline
    await vi.advanceTimersByTimeAsync(1_000);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('never overlaps runs: a request during a run gets a run after it', async () => {
    let finish!: () => void;
    const task = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const d = new Debounced(task, vi.fn());
    d.request(0, 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(task).toHaveBeenCalledTimes(1);

    d.request(0, 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(task).toHaveBeenCalledTimes(1); // still running
    finish();
    await vi.advanceTimersByTimeAsync(0);
    expect(task).toHaveBeenCalledTimes(2);
    finish();
  });

  it('reports a failing run and keeps working', async () => {
    const onError = vi.fn();
    const task = vi.fn().mockRejectedValueOnce(new Error('database down')).mockResolvedValue(undefined);
    const d = new Debounced(task, onError);
    d.request(0, 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledWith(new Error('database down'));
    d.request(0, 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('does nothing once stopped', async () => {
    const task = vi.fn().mockResolvedValue(undefined);
    const d = new Debounced(task, vi.fn());
    d.request(1_000, 1_000);
    await d.stop();
    d.request(0, 0);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(task).not.toHaveBeenCalled();
  });
});
