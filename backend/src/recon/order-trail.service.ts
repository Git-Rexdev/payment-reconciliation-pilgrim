import { Injectable, NotFoundException } from '@nestjs/common';
import { formatDate, istDateOf } from '../common/time.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReconService } from './recon.service.js';

interface Provenance {
  importFileId: number;
  sourceLine: number;
}

/**
 * Everything the data says about one order, for the drill-down page: the
 * order, every payment attempt (from the export or only from webhooks), its
 * refunds and disputes, the payout lines that carried its money, the bank
 * credits for those payouts or for its COD remittance, its webhook events and
 * the exceptions raised for it. Each source row names the file and line it
 * came from, so a reviewer can check the evidence behind an exception.
 */
@Injectable()
export class OrderTrailService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recon: ReconService,
  ) {}

  async trail(orderId: string) {
    const p = this.prisma;
    const [order, payments, refunds, codRemittances, webhookEvents] = await Promise.all([
      p.order.findUnique({ where: { orderId }, omit: { customerEmail: true } }),
      p.payment.findMany({ where: { orderRef: orderId }, orderBy: { attemptedAt: 'asc' }, omit: { id: true } }),
      p.refund.findMany({ where: { orderId }, orderBy: { createdAt: 'asc' } }),
      p.codRemittance.findMany({ where: { orderId } }),
      p.webhookEvent.findMany({
        where: { orderId },
        orderBy: { occurredAt: 'asc' },
        select: { eventId: true, type: true, occurredAt: true, receivedAt: true, deliveries: true, paymentId: true, refundId: true, amountPaise: true, error: true },
      }),
    ]);

    // Payments known only from webhooks (outside the export's window) still settle.
    const paymentIds = [
      ...new Set([...payments.map((x) => x.paymentId), ...refunds.map((r) => r.paymentId), ...webhookEvents.flatMap((e) => (e.paymentId ? [e.paymentId] : []))]),
    ];
    const disputes = await p.dispute.findMany({ where: { paymentId: { in: paymentIds } }, orderBy: { openedOn: 'asc' } });

    const entityIds = [...paymentIds, ...refunds.map((r) => r.refundId), ...disputes.map((d) => d.disputeId)];
    const settlementLines = await p.settlementLine.findMany({
      where: { entityId: { in: entityIds } },
      orderBy: [{ settledOn: 'asc' }, { id: 'asc' }],
      omit: { id: true },
    });

    // A payout carries many orders; show each batch's size and net, and its bank credit.
    const batchIds = [...new Set(settlementLines.map((l) => l.settlementId))];
    const refs = [...new Set([...settlementLines.map((l) => l.utr), ...codRemittances.map((c) => c.remittanceRef)])];
    const [batches, bankLines] = await Promise.all([
      p.settlementLine.groupBy({
        by: ['gateway', 'settlementId', 'utr', 'settledOn'],
        where: { settlementId: { in: batchIds } },
        _count: { _all: true },
        _sum: { amountPaise: true, feePaise: true, taxPaise: true },
      }),
      p.bankTransaction.findMany({
        where: { reference: { in: refs } },
        orderBy: { postedOn: 'asc' },
        // balancePaise is a BigInt (not JSON-serialisable) and isn't needed here.
        select: { postedOn: true, narration: true, creditPaise: true, debitPaise: true, reference: true, importFileId: true, sourceLine: true },
      }),
    ]);

    if (!order && payments.length + refunds.length + codRemittances.length + webhookEvents.length === 0) {
      throw new NotFoundException(`Nothing in the data mentions order ${orderId}`);
    }

    // Exceptions come from the reconciliation of the order's month.
    const firstSeen = order?.placedAt ?? payments[0]?.attemptedAt ?? webhookEvents[0]?.occurredAt ?? refunds[0]?.createdAt;
    const period = firstSeen ? formatDate(istDateOf(firstSeen)).slice(0, 7) : undefined;
    let exceptions: Awaited<ReturnType<ReconService['exceptions']>> = [];
    if (period) {
      try {
        exceptions = (await this.recon.run(period)).exceptions.filter((e) => e.orderId === orderId);
      } catch {
        // Not enough data loaded to reconcile that month yet; the trail still stands.
      }
    }

    const withSource = await this.sourceNamer([order, ...payments, ...refunds, ...disputes, ...settlementLines, ...codRemittances, ...bankLines]);
    return {
      orderId,
      period,
      order: order ? withSource(order) : null,
      payments: payments.map(withSource),
      refunds: refunds.map(withSource),
      disputes: disputes.map(withSource),
      settlementLines: settlementLines.map(withSource),
      payouts: batches.map((b) => ({
        gateway: b.gateway,
        settlementId: b.settlementId,
        utr: b.utr,
        settledOn: b.settledOn,
        lines: b._count._all,
        netPaise: (b._sum.amountPaise ?? 0) - (b._sum.feePaise ?? 0) - (b._sum.taxPaise ?? 0),
      })),
      codRemittances: codRemittances.map(withSource),
      bankLines: bankLines.map(withSource),
      webhookEvents,
      exceptions,
    };
  }

  /** Replaces importFileId/sourceLine with { file, line } for display. */
  private async sourceNamer(rows: Array<Provenance | null>) {
    const ids = [...new Set(rows.flatMap((r) => (r ? [r.importFileId] : [])))];
    const files = await this.prisma.importFile.findMany({ where: { id: { in: ids } }, select: { id: true, filename: true } });
    const names = new Map(files.map((f) => [f.id, f.filename]));
    return <T extends Provenance>({ importFileId, sourceLine, ...rest }: T) => ({
      ...rest,
      source: { file: names.get(importFileId) ?? `import #${importFileId}`, line: sourceLine },
    });
  }
}
