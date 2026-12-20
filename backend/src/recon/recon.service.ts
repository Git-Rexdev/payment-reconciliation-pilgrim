import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { reconcile, type ReconResult } from './engine.js';
import { eventFromBody, type WebhookBody } from './gateway-events.js';
import { ISSUE_TYPES, type IssueType, type ReconException, type Severity } from './issues.js';
import { periodFor, periodsWithOrders } from './rules.js';
import type { ReconInput } from './types.js';

export interface ExceptionFilter {
  type?: string;
  severity?: string;
  search?: string;
}

/**
 * Runs the engine over what's in the database. The result is cached per
 * period until the data changes (a new import or a new webhook event),
 * because the dashboard asks for the summary and the exception list separately.
 */
@Injectable()
export class ReconService {
  private cache = new Map<string, { version: string; result: ReconResult }>();

  constructor(private readonly prisma: PrismaService) {}

  async periods() {
    const orders = await this.prisma.order.findMany({ select: { placedAt: true } });
    return periodsWithOrders(orders).sort((a, b) => b.label.localeCompare(a.label));
  }

  async run(periodLabel?: string): Promise<ReconResult> {
    const label = periodLabel ?? (await this.periods()).sort((a, b) => b.orders - a.orders)[0]?.label;
    if (!label) throw new NotFoundException('No orders loaded yet. Import the month’s files first.');
    let period;
    try {
      period = periodFor(label);
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }

    const version = await this.dataVersion();
    const cached = this.cache.get(label);
    if (cached?.version === version) return cached.result;

    const input = await this.loadInput();
    if (input.bankTransactions.length + input.settlementLines.length + input.codRemittances.length === 0) {
      throw new NotFoundException('No bank, settlement or remittance files loaded yet.');
    }
    const result = reconcile(input, { period });
    this.cache.set(label, { version, result });
    return result;
  }

  async exceptions(periodLabel: string | undefined, filter: ExceptionFilter): Promise<ReconException[]> {
    const { exceptions } = await this.run(periodLabel);
    if (filter.type && !(filter.type in ISSUE_TYPES)) throw new BadRequestException(`Unknown issue type "${filter.type}"`);
    const search = filter.search?.trim().toLowerCase();
    return exceptions.filter(
      (e) =>
        (!filter.type || e.type === (filter.type as IssueType)) &&
        (!filter.severity || e.severity === (filter.severity as Severity)) &&
        (!search ||
          [e.orderId, e.reference, e.explanation].some((field) => field?.toLowerCase().includes(search))),
    );
  }

  /**
   * Changes whenever new data lands, so cached results are never stale. A
   * repeated webhook adds no row, so it doesn't force a re-run.
   */
  private async dataVersion(): Promise<string> {
    const [file, event] = await Promise.all([
      this.prisma.importFile.aggregate({ _max: { id: true } }),
      this.prisma.webhookEvent.aggregate({ _max: { id: true } }),
    ]);
    return `import:${file._max.id ?? 0}:webhook:${event._max.id ?? 0}`;
  }

  private async loadInput(): Promise<ReconInput> {
    const p = this.prisma;
    const [orders, payments, refunds, disputes, settlementLines, codRemittances, bankTransactions, webhooks] = await Promise.all([
      p.order.findMany({
        select: { orderId: true, placedAt: true, totalPaise: true, paymentMethod: true, gateway: true, financialStatus: true, deliveryStatus: true, deliveredAt: true },
      }),
      p.payment.findMany({
        select: { gateway: true, paymentId: true, orderRef: true, amountPaise: true, status: true, feePaise: true, taxPaise: true, attemptedAt: true },
      }),
      p.refund.findMany({
        select: { refundId: true, gateway: true, orderId: true, paymentId: true, amountPaise: true, status: true, createdAt: true },
      }),
      p.dispute.findMany({
        select: { disputeId: true, gateway: true, paymentId: true, amountPaise: true, reason: true, status: true, openedOn: true },
      }),
      p.settlementLine.findMany({
        select: { gateway: true, settlementId: true, type: true, entityId: true, amountPaise: true, feePaise: true, taxPaise: true, settledOn: true, utr: true },
        orderBy: { id: 'asc' },
      }),
      p.codRemittance.findMany({
        select: { awb: true, courier: true, orderId: true, collectedPaise: true, remittedPaise: true, remittanceRef: true, remittedOn: true },
      }),
      p.bankTransaction.findMany({
        select: { postedOn: true, narration: true, creditPaise: true, debitPaise: true, reference: true },
        orderBy: { id: 'asc' },
      }),
      // Verified events only (forged ones are never stored); unusable ones are skipped.
      p.webhookEvent.findMany({ where: { error: null }, select: { payload: true }, orderBy: { id: 'asc' } }),
    ]);
    // The same conversion as on arrival and in file mode, so all three agree.
    const gatewayEvents = webhooks.map((w) => eventFromBody(w.payload as unknown as WebhookBody));
    return { orders, payments, refunds, disputes, settlementLines, codRemittances, bankTransactions, gatewayEvents };
  }
}

/** The summary the dashboard shows at the top: totals, tie-out and exceptions grouped by type. */
export function summarise(result: ReconResult) {
  const groups = new Map<IssueType, { type: IssueType; title: string; severity: Severity; count: number; amountPaise: number }>();
  for (const e of result.exceptions) {
    const g = groups.get(e.type) ?? { type: e.type, title: e.title, severity: e.severity, count: 0, amountPaise: 0 };
    g.count++;
    g.amountPaise += e.amountPaise;
    groups.set(e.type, g);
  }
  return {
    period: result.period,
    asOf: result.asOf,
    waterfall: result.waterfall,
    tieOut: result.tieOut,
    stats: result.stats,
    exceptionCount: result.exceptions.length,
    exceptionAmountPaise: result.exceptions.reduce((sum, e) => sum + e.amountPaise, 0),
    exceptionsByType: [...groups.values()],
  };
}
