import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.js';
import type { AlertKind, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ReconResult } from '../recon/engine.js';
import type { ReconException } from '../recon/issues.js';
import { ReconService } from '../recon/recon.service.js';
import { AlertSender } from './alert-sender.service.js';
import { Debounced } from './debounced.js';
import { exceptionsChangedMessage, rejectionsMessage, testMessage, type SlackMessage } from './slack-messages.js';
import { SlackClient } from './slack.client.js';

/** Advisory lock id: one check at a time decides what's new, across processes. */
const ALERT_LOCK = 20261220;
const NOT_CONFIGURED = 'Not sent: SLACK_WEBHOOK_URL is not set';

// When to look for new exceptions after something changes.
const AFTER_IMPORT = { quietMs: 1_000, maxWaitMs: 1_000 };
// Webhooks come in bursts, often out of order: wait for the burst to settle so
// an event whose partner hasn't arrived yet doesn't raise a passing exception.
const AFTER_WEBHOOK = { quietMs: 30_000, maxWaitMs: 10 * 60_000 };
const AFTER_REJECTION = { quietMs: 10_000, maxWaitMs: 60_000 };
const AT_STARTUP = { quietMs: 5_000, maxWaitMs: 5_000 };
const AFTER_FAILURE = { quietMs: 60_000, maxWaitMs: 60_000 };
// A check may queue behind an import's transaction for a free connection.
const TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 };

/**
 * Decides what to alert on and queues it in the outbox (the Alert table) for
 * AlertSender to post to Slack:
 * - changes to a month's exceptions (new ones, and alerted ones that newer
 *   data has cleared), each reported once: after an import, after webhooks
 *   settle, and at startup to catch up on anything missed;
 * - webhook requests that were turned away, grouped per burst.
 * Nothing here runs inside a request: a slow or broken Slack can't hold up an
 * import or a webhook.
 */
@Injectable()
export class AlertsService implements OnModuleDestroy {
  private readonly logger = new Logger(AlertsService.name);
  private readonly dashboardUrl: string | undefined;
  private readonly exceptionsCheck: Debounced;
  private readonly rejectionsCheck: Debounced;
  private started = false;
  private importsRunning = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly recon: ReconService,
    private readonly sender: AlertSender,
    private readonly slack: SlackClient,
    config: ConfigService<Env, true>,
  ) {
    this.dashboardUrl = config.get('DASHBOARD_URL', { infer: true });
    // A failed check (database busy or down) is tried again a minute later.
    const retryLater = (what: string, check: () => Debounced) => (err: unknown) => {
      this.logger.error(`Checking for ${what} failed: ${(err as Error).message}. Trying again in a minute.`);
      check().request(AFTER_FAILURE.quietMs, AFTER_FAILURE.maxWaitMs);
    };
    this.exceptionsCheck = new Debounced(
      () => this.checkExceptions(),
      retryLater('exception changes', () => this.exceptionsCheck),
    );
    this.rejectionsCheck = new Debounced(
      () => this.checkRejections(),
      retryLater('rejected webhooks', () => this.rejectionsCheck),
    );
  }

  /**
   * Called by main.ts once the server is up. One-off scripts (the seed) don't
   * call it, so they never start timers or post to Slack themselves.
   */
  start(): void {
    this.started = true;
    this.sender.start();
    this.exceptionsCheck.request(AT_STARTUP.quietMs, AT_STARTUP.maxWaitMs);
    this.rejectionsCheck.request(AT_STARTUP.quietMs, AT_STARTUP.maxWaitMs);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([this.exceptionsCheck.stop(), this.rejectionsCheck.stop()]);
  }

  // ---------- triggers ----------

  importStarted(): void {
    this.importsRunning++;
  }

  importFinished(): void {
    this.importsRunning--;
    if (this.started) this.exceptionsCheck.request(AFTER_IMPORT.quietMs, AFTER_IMPORT.maxWaitMs);
  }

  /** A new, usable webhook event was stored. Repeats don't count: they change nothing. */
  webhookEventStored(): void {
    if (this.started) this.exceptionsCheck.request(AFTER_WEBHOOK.quietMs, AFTER_WEBHOOK.maxWaitMs);
  }

  webhookRejected(): void {
    if (this.started) this.rejectionsCheck.request(AFTER_REJECTION.quietMs, AFTER_REJECTION.maxWaitMs);
  }

  // ---------- checks ----------

  /**
   * Compares each month's exceptions with what has been alerted, and queues
   * one alert per month that changed: exceptions not alerted before, and
   * alerted ones that newer data has cleared. Returns how many were queued.
   */
  async checkExceptions(): Promise<number> {
    // Half-imported data raises exceptions that aren't real (orders in, payouts
    // not yet). The import's end asks for another check.
    if (this.importsRunning > 0) return 0;
    let queued = 0;
    for (const { label } of await this.recon.periods()) {
      let result: ReconResult;
      try {
        result = await this.recon.run(label);
      } catch (err) {
        if (err instanceof NotFoundException) continue; // no money files yet
        throw err;
      }
      if (this.importsRunning > 0) return queued; // an import began while we were reading
      if (await this.queueExceptionChanges(result)) queued++;
    }
    if (queued) this.sender.kick();
    return queued;
  }

  private queueExceptionChanges({ period, exceptions }: ReconResult): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ALERT_LOCK})`;
      const tracked = await tx.alertedException.findMany({ where: { period: period.label } });
      const known = new Map(tracked.map((t) => [t.exceptionId, t]));
      const current = new Set(exceptions.map((e) => e.id));

      // New, or back after being cleared. Still in priority order.
      const raised = exceptions.filter((e) => !known.has(e.id) || known.get(e.id)!.clearedAt !== null);
      const cleared = tracked
        .filter((t) => t.clearedAt === null && !current.has(t.exceptionId))
        .sort((a, b) => b.amountPaise - a.amountPaise || a.exceptionId.localeCompare(b.exceptionId));
      if (raised.length === 0 && cleared.length === 0) return false;

      const message = exceptionsChangedMessage(
        { periodLabel: period.label, raised, cleared, openCount: exceptions.length },
        this.dashboardUrl,
      );
      const alert = await tx.alert.create({ data: this.outboxRow('EXCEPTIONS_CHANGED', message) });

      const snapshot = (e: ReconException) => ({
        type: e.type,
        orderId: e.orderId,
        reference: e.reference,
        amountPaise: e.amountPaise,
        alertId: alert.id,
        clearedAt: null,
      });
      await tx.alertedException.createMany({
        data: raised.filter((e) => !known.has(e.id)).map((e) => ({ period: period.label, exceptionId: e.id, ...snapshot(e) })),
      });
      for (const e of raised.filter((e) => known.has(e.id))) {
        await tx.alertedException.update({
          where: { period_exceptionId: { period: period.label, exceptionId: e.id } },
          data: snapshot(e),
        });
      }
      if (cleared.length) {
        await tx.alertedException.updateMany({
          where: { period: period.label, exceptionId: { in: cleared.map((c) => c.exceptionId) } },
          data: { clearedAt: new Date() },
        });
      }
      this.logger.log(`Queued alert ${alert.id}: ${alert.summary}`);
      return true;
    }, TX_OPTIONS);
  }

  /** Queues one alert for every webhook rejection not yet reported. */
  async checkRejections(): Promise<boolean> {
    const queued = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ALERT_LOCK})`;
      const rejections = await tx.webhookRejection.findMany({
        where: { alertId: null },
        orderBy: { id: 'asc' },
        take: 1000,
        select: { id: true, reason: true, claimedEventId: true },
      });
      if (rejections.length === 0) return false;

      const alert = await tx.alert.create({
        data: this.outboxRow('WEBHOOKS_REJECTED', rejectionsMessage(rejections, this.dashboardUrl)),
      });
      await tx.webhookRejection.updateMany({
        where: { id: { in: rejections.map((r) => r.id) } },
        data: { alertId: alert.id },
      });
      this.logger.log(`Queued alert ${alert.id}: ${alert.summary}`);
      return true;
    }, TX_OPTIONS);
    if (queued) this.sender.kick();
    return queued;
  }

  // ---------- for the dashboard ----------

  async list(limit: number) {
    const [alerts, byStatus] = await Promise.all([
      this.prisma.alert.findMany({ orderBy: { id: 'desc' }, take: limit, omit: { message: true } }),
      this.prisma.alert.groupBy({ by: ['status'], _count: { _all: true }, orderBy: { status: 'asc' } }),
    ]);
    return {
      slackConfigured: this.slack.configured,
      byStatus: byStatus.map((s) => ({ status: s.status, count: s._count._all })),
      alerts,
    };
  }

  async sendTest() {
    const alert = await this.prisma.alert.create({
      data: this.outboxRow('TEST', testMessage(this.dashboardUrl)),
      omit: { message: true },
    });
    this.sender.kick();
    return alert;
  }

  /** Puts a failed or unsent alert back in the queue, with a fresh set of attempts. */
  async retry(id: number) {
    if (!this.slack.configured) throw new BadRequestException('Slack isn’t set up: set SLACK_WEBHOOK_URL first');
    const { count } = await this.prisma.alert.updateMany({
      where: { id, status: { in: ['FAILED', 'SKIPPED'] } },
      data: { status: 'PENDING', attempts: 0, nextAttemptAt: new Date(), lastError: null },
    });
    if (count === 0) {
      const alert = await this.prisma.alert.findUnique({ where: { id }, select: { status: true } });
      if (!alert) throw new NotFoundException(`No alert ${id}`);
      throw new ConflictException(`Alert ${id} is ${alert.status.toLowerCase()}, so there’s nothing to retry`);
    }
    this.sender.kick();
    return this.prisma.alert.findUniqueOrThrow({ where: { id }, omit: { message: true } });
  }

  private outboxRow(kind: AlertKind, message: SlackMessage): Prisma.AlertCreateInput {
    return {
      kind,
      summary: message.text,
      message: message as unknown as Prisma.InputJsonValue,
      ...(this.slack.configured ? {} : { status: 'SKIPPED' as const, lastError: NOT_CONFIGURED }),
    };
  }
}
