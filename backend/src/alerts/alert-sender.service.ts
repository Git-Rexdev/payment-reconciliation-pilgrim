import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { Alert } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MAX_ATTEMPTS, retryDelayMs } from './retry.js';
import type { SlackMessage } from './slack-messages.js';
import { SLACK_TIMEOUT_MS, SlackClient } from './slack.client.js';

/** How often to look for retries that have come due. */
const POLL_MS = 30_000;
/** A claimed alert is left alone this long; if the sender dies mid-send, it comes due again after. */
const LEASE_MS = SLACK_TIMEOUT_MS + 60_000;
/** Slack takes about one message a second per webhook. */
const SLACK_GAP_MS = 1_100;

/**
 * Sends the outbox: every PENDING alert whose time has come, oldest first.
 * Delivery is at least once. An alert is claimed before it's posted, so two
 * senders never post the same row, but if the process dies after Slack took
 * the message and before the row is marked sent, it's posted again later.
 */
@Injectable()
export class AlertSender implements OnModuleDestroy {
  private readonly logger = new Logger(AlertSender.name);
  private interval: NodeJS.Timeout | undefined;
  private draining: Promise<void> | undefined;
  private drainAgain = false;
  private lastPostAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly slack: SlackClient,
  ) {}

  start(): void {
    if (!this.slack.configured) {
      this.logger.warn('SLACK_WEBHOOK_URL is not set: alerts will be recorded but not sent');
      return;
    }
    this.interval = setInterval(() => this.kick(), POLL_MS);
    this.interval.unref();
    this.kick();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.interval);
    await this.draining;
  }

  /** Sends whatever is due. Cheap to call often: only one drain runs at a time. */
  kick(): void {
    if (!this.slack.configured) return;
    if (this.draining) {
      this.drainAgain = true;
      return;
    }
    this.draining = this.drain()
      .catch((err: unknown) => this.logger.error(`Sending alerts failed: ${(err as Error).message}`))
      .finally(() => {
        this.draining = undefined;
      });
  }

  private async drain(): Promise<void> {
    do {
      this.drainAgain = false;
      for (;;) {
        const due = await this.prisma.alert.findFirst({
          where: { status: 'PENDING', nextAttemptAt: { lte: new Date() } },
          orderBy: { id: 'asc' },
        });
        if (!due) break;
        await this.deliver(due);
      }
    } while (this.drainAgain);
  }

  private async deliver(alert: Alert): Promise<void> {
    // Claim it: the update only matches if nobody else has tried it since we read it.
    const { count } = await this.prisma.alert.updateMany({
      where: { id: alert.id, status: 'PENDING', attempts: alert.attempts },
      data: { attempts: { increment: 1 }, nextAttemptAt: new Date(Date.now() + LEASE_MS) },
    });
    if (count === 0) return;
    const attempt = alert.attempts + 1;

    const wait = this.lastPostAt + SLACK_GAP_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    const result = await this.slack.send(alert.message as unknown as SlackMessage);
    this.lastPostAt = Date.now();

    if (result.ok) {
      await this.prisma.alert.update({
        where: { id: alert.id },
        data: { status: 'SENT', sentAt: new Date(), lastError: null },
      });
      this.logger.log(`Alert ${alert.id} posted to Slack: ${alert.summary}`);
      return;
    }

    const giveUp = !result.retry || attempt >= MAX_ATTEMPTS;
    const delay = retryDelayMs(attempt, result.retryAfterMs);
    await this.prisma.alert.update({
      where: { id: alert.id },
      data: giveUp
        ? { status: 'FAILED', lastError: result.error }
        : { lastError: result.error, nextAttemptAt: new Date(Date.now() + delay) },
    });
    this.logger.warn(
      `Alert ${alert.id}, attempt ${attempt}: ${result.error}. ` +
        (giveUp ? 'Giving up; retry it from the dashboard.' : `Trying again in ${Math.round(delay / 1000)} s.`),
    );
  }
}
