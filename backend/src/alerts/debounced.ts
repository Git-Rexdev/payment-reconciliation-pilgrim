/**
 * Runs a task once things have gone quiet. Each request moves the run to
 * `quietMs` after it, but never later than `maxWaitMs` after the first request
 * still waiting, so a steady stream of requests can't put the run off forever.
 * Runs never overlap: a run that comes due while one is going starts right
 * after it.
 *
 * Used to check for new exceptions once a burst of webhooks has settled,
 * instead of after every one of the thousands of events.
 */
export class Debounced {
  private timer: NodeJS.Timeout | undefined;
  private deadline = Infinity;
  private running: Promise<void> | undefined;
  private runAgain = false;
  private stopped = false;

  constructor(
    private readonly task: () => Promise<unknown>,
    private readonly onError: (err: unknown) => void,
  ) {}

  request(quietMs: number, maxWaitMs: number): void {
    if (this.stopped) return;
    const now = Date.now();
    this.deadline = Math.min(this.deadline, now + maxWaitMs);
    const runAt = Math.min(now + quietMs, this.deadline);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.fire(), Math.max(0, runAt - now));
    this.timer.unref(); // a pending check doesn't keep the process alive
  }

  /** Cancels anything waiting and lets a run in progress finish. */
  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.running;
  }

  private fire(): void {
    this.timer = undefined;
    this.deadline = Infinity;
    if (this.running) {
      this.runAgain = true;
      return;
    }
    this.running = this.runLoop().finally(() => {
      this.running = undefined;
    });
  }

  private async runLoop(): Promise<void> {
    do {
      this.runAgain = false;
      try {
        await this.task();
      } catch (err) {
        this.onError(err);
      }
    } while (this.runAgain && !this.stopped);
  }
}
