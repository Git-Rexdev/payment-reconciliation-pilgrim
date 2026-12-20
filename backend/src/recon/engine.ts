import {
  DisputeStatus,
  Gateway,
  OrderPaymentMethod,
  PaymentStatus,
  RefundStatus,
  SettlementLineType,
} from '../generated/prisma/enums.js';
import { formatPaise } from '../common/money.js';
import { addDays, istDateOf } from '../common/time.js';
import { byPriority, makeException, type IssueType, type ReconException } from './issues.js';
import { DEFAULT_RULES, inferAsOf, inferPeriod } from './rules.js';
import type {
  CodRemittanceIn,
  DisputeIn,
  GatewayEventIn,
  OrderIn,
  PaymentIn,
  Period,
  ReconInput,
  ReconOptions,
  ReconRules,
  RefundIn,
  SettlementLineIn,
} from './types.js';

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/**
 * Where every rupee of the period went. It always balances:
 *   expected + extraCollected − notCollected − fees − refunds − chargebacks
 *   − stuck − inTransit = received
 */
export interface Waterfall {
  /** Order value the store expects to be paid: prepaid orders it marks paid, delivered COD orders. */
  expectedPaise: number;
  /** Money collected that no order accounts for: duplicate charges, overcharges, payments with no order. */
  extraCollectedPaise: number;
  /** Order value never collected: orders marked paid whose payment failed, undercharges. */
  notCollectedPaise: number;
  /** Gateway fees and GST on them. */
  feesPaise: number;
  /** Refunds deducted from payouts. */
  refundsPaise: number;
  /** Disputes deducted from payouts. */
  chargebacksPaise: number;
  /** Overdue: not paid out, not credited in the bank, or remitted short. */
  stuckPaise: number;
  /** Still within its normal window: settlement, bank credit or courier remittance pending. */
  inTransitPaise: number;
  /** Credited in the bank statement. */
  receivedPaise: number;
}

export interface TieOut {
  /** Received according to the per-order allocation. */
  receivedPerLedgerPaise: number;
  /** Received according to the bank lines matched to this period's payouts and remittances. */
  receivedPerBankPaise: number;
  differencePaise: number;
  /** True when the waterfall balances and the ledger agrees with the bank to the paisa. */
  balanced: boolean;
}

export interface ReconStats {
  ordersInPeriod: number;
  prepaidOrders: number;
  codOrders: number;
  zeroValueOrders: number;
  paymentsInPeriod: number;
  paymentsFromWebhooksOnly: number;
  paymentsOutsidePeriod: number;
  payoutBatches: number;
  codRemittanceBatches: number;
  bankCreditsMatched: number;
  bankCreditsUnmatched: number;
}

export interface ReconResult {
  period: Period;
  asOf: Date;
  rules: ReconRules;
  waterfall: Waterfall;
  tieOut: TieOut;
  exceptions: ReconException[];
  stats: ReconStats;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const GATEWAY_NAME: Record<Gateway, string> = { RAZORPAY: 'Razorpay', CASHFREE: 'Cashfree' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_MS = 24 * 60 * 60 * 1000;

const rs = formatPaise;
/** Calendar date (stored at 00:00 UTC) → "13 Nov 2026". */
const day = (date: Date) => `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
/** Instant → its IST calendar day, "13 Nov 2026". */
const istDay = (instant: Date) => day(istDateOf(instant));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pkey = (gateway: Gateway, id: string) => `${gateway}:${id}`;

type Bucket = 'received' | 'inTransit' | 'stuck';

class Ledger implements Waterfall {
  expectedPaise = 0;
  extraCollectedPaise = 0;
  notCollectedPaise = 0;
  feesPaise = 0;
  refundsPaise = 0;
  chargebacksPaise = 0;
  stuckPaise = 0;
  inTransitPaise = 0;
  receivedPaise = 0;

  add(bucket: Bucket, paise: number): void {
    if (bucket === 'received') this.receivedPaise += paise;
    else if (bucket === 'inTransit') this.inTransitPaise += paise;
    else this.stuckPaise += paise;
  }

  /** Should always be zero: the allocation is built so every rupee lands in exactly one bucket. */
  imbalance(): number {
    return (
      this.expectedPaise +
      this.extraCollectedPaise -
      this.notCollectedPaise -
      this.feesPaise -
      this.refundsPaise -
      this.chargebacksPaise -
      this.stuckPaise -
      this.inTransitPaise -
      this.receivedPaise
    );
  }

  snapshot(): Waterfall {
    const { expectedPaise, extraCollectedPaise, notCollectedPaise, feesPaise, refundsPaise, chargebacksPaise, stuckPaise, inTransitPaise, receivedPaise } = this;
    return { expectedPaise, extraCollectedPaise, notCollectedPaise, feesPaise, refundsPaise, chargebacksPaise, stuckPaise, inTransitPaise, receivedPaise };
  }
}

interface PaymentRecord extends PaymentIn {
  fromReport: boolean;
  fromWebhook: boolean;
}

/** A bank transfer the money should arrive in: a gateway payout batch or a courier remittance. */
interface Transfer {
  kind: 'payout' | 'cod';
  ref: string; // UTR or remittance ref, as it appears in the bank narration
  id: string; // settlement id or remittance ref
  label: string; // "Razorpay payout setl_…" / "Delhivery remittance DEL-REM-…"
  date: Date;
  netPaise: number;
  items: number;
  creditPaise: number | null;
  status: 'credited' | 'mismatch' | 'pending' | 'missing';
  inScopeNetPaise: number;
  touched: boolean;
}

function bucketOf(transfer: Transfer): Bucket {
  if (transfer.status === 'credited' || transfer.status === 'mismatch') return 'received';
  return transfer.status === 'pending' ? 'inTransit' : 'stuck';
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

/**
 * Reconciles one month: follows every order's money from the store to the
 * gateway or courier, into a payout, and into the bank, and reports each
 * place it didn't arrive. Pure: no I/O, same input → same output.
 */
export function reconcile(input: ReconInput, options: ReconOptions = {}): ReconResult {
  const rules: ReconRules = { ...DEFAULT_RULES, ...options.rules };
  const period = options.period ?? inferPeriod(input.orders);
  const asOf = options.asOf ?? inferAsOf(input);
  const asOfDay = istDateOf(asOf);
  /** A due date has passed if the files run beyond it. */
  const overdue = (dueDay: Date) => asOfDay.getTime() > dueDay.getTime();

  const ledger = new Ledger();
  const exceptions = new Map<string, ReconException>();
  const raise = (type: IssueType, fields: Parameters<typeof makeException>[1]) => {
    const exception = makeException(type, fields);
    if (!exceptions.has(exception.id)) exceptions.set(exception.id, exception);
  };

  const inPeriod = (instant: Date) => instant >= period.start && instant < period.end;

  // ---- 1. Index ------------------------------------------------------------

  const orders = new Map(input.orders.map((o) => [o.orderId, o]));
  const payments = mergePayments(input.payments, input.gatewayEvents, raise);
  const refunds = mergeRefunds(input.refunds, input.gatewayEvents, raise);

  const capturedByOrder = new Map<string, PaymentRecord[]>();
  const failedByOrder = new Map<string, PaymentRecord[]>();
  for (const p of payments.values()) {
    const target = p.status === PaymentStatus.CAPTURED ? capturedByOrder : failedByOrder;
    target.set(p.orderRef, [...(target.get(p.orderRef) ?? []), p]);
  }

  const processedRefundsByPayment = new Map<string, number>();
  for (const r of refunds) {
    if (r.status !== RefundStatus.PROCESSED) continue;
    const k = pkey(r.gateway, r.paymentId);
    processedRefundsByPayment.set(k, (processedRefundsByPayment.get(k) ?? 0) + r.amountPaise);
  }
  const refundedOn = (p: PaymentRecord) => processedRefundsByPayment.get(pkey(p.gateway, p.paymentId)) ?? 0;

  /** Is this payment part of the period? Through its order, or by its own date if it has none. */
  const paymentInScope = (p: Pick<PaymentRecord, 'orderRef' | 'attemptedAt'>) => {
    const order = orders.get(p.orderRef);
    return order ? inPeriod(order.placedAt) : inPeriod(p.attemptedAt);
  };

  // Settlement lines by what they settle.
  const paymentLines = new Map<string, SettlementLineIn>();
  const refundLines = new Map<string, SettlementLineIn>();
  const adjustmentLines = new Map<string, SettlementLineIn>();
  for (const line of input.settlementLines) {
    const k = pkey(line.gateway, line.entityId);
    if (line.type === SettlementLineType.PAYMENT) paymentLines.set(k, line);
    else if (line.type === SettlementLineType.REFUND) refundLines.set(k, line);
    else adjustmentLines.set(k, line);
  }
  const usedLines = new Set<SettlementLineIn>();

  // ---- 2. Bank: which transfers arrived ----------------------------------

  const bankByRef = new Map<string, number[]>();
  input.bankTransactions.forEach((t, i) => {
    if (t.reference && t.creditPaise !== 0) bankByRef.set(t.reference, [...(bankByRef.get(t.reference) ?? []), i]);
  });
  const matchedBankLines = new Set<number>();

  const settleTransfer = (transfer: Omit<Transfer, 'creditPaise' | 'status' | 'inScopeNetPaise' | 'touched'>, graceFrom: Date): Transfer => {
    const lines = bankByRef.get(transfer.ref) ?? [];
    lines.forEach((i) => matchedBankLines.add(i));
    const creditPaise = lines.length ? lines.reduce((sum, i) => sum + input.bankTransactions[i].creditPaise, 0) : null;
    const status: Transfer['status'] =
      creditPaise !== null
        ? creditPaise === transfer.netPaise
          ? 'credited'
          : 'mismatch'
        : overdue(addDays(graceFrom, rules.bankGraceDays))
          ? 'missing'
          : 'pending';
    return { ...transfer, creditPaise, status, inScopeNetPaise: 0, touched: false };
  };

  const payouts = new Map<string, Transfer>();
  const linesByBatch = new Map<string, SettlementLineIn[]>();
  for (const line of input.settlementLines) {
    const k = pkey(line.gateway, line.settlementId);
    linesByBatch.set(k, [...(linesByBatch.get(k) ?? []), line]);
  }
  for (const [k, lines] of linesByBatch) {
    const first = lines[0];
    payouts.set(
      k,
      settleTransfer(
        {
          kind: 'payout',
          ref: first.utr,
          id: first.settlementId,
          label: `${GATEWAY_NAME[first.gateway]} payout ${first.settlementId}`,
          date: first.settledOn,
          netPaise: lines.reduce((sum, l) => sum + l.amountPaise - l.feePaise - l.taxPaise, 0),
          items: lines.length,
        },
        first.settledOn,
      ),
    );
  }
  const payoutOf = (line: SettlementLineIn) => payouts.get(pkey(line.gateway, line.settlementId))!;

  const remittances = new Map<string, Transfer>();
  const codByRef = new Map<string, CodRemittanceIn[]>();
  for (const r of input.codRemittances) codByRef.set(r.remittanceRef, [...(codByRef.get(r.remittanceRef) ?? []), r]);
  for (const [ref, lines] of codByRef) {
    remittances.set(
      ref,
      settleTransfer(
        {
          kind: 'cod',
          ref,
          id: ref,
          label: `${lines[0].courier} remittance ${ref}`,
          date: lines[0].remittedOn,
          netPaise: lines.reduce((sum, l) => sum + l.remittedPaise, 0),
          items: lines.length,
        },
        lines[0].remittedOn,
      ),
    );
  }
  const codByOrder = new Map(input.codRemittances.map((r) => [r.orderId, r]));

  /** Puts money into whichever bucket its transfer is in: received, on its way, or stuck. */
  const allocate = (transfer: Transfer, paise: number) => {
    ledger.add(bucketOf(transfer), paise);
    transfer.inScopeNetPaise += paise;
    transfer.touched = true;
  };

  // ---- 3. Follow each captured payment into a payout ---------------------

  const flowPayment = (p: PaymentRecord) => {
    const line = paymentLines.get(pkey(p.gateway, p.paymentId));
    if (line) {
      usedLines.add(line);
      ledger.feesPaise += line.feePaise + line.taxPaise;
      allocate(payoutOf(line), line.amountPaise - line.feePaise - line.taxPaise);
      const gap = p.amountPaise - line.amountPaise;
      if (gap !== 0) {
        // The payout carried a different amount than was captured.
        if (gap > 0) ledger.stuckPaise += gap;
        else ledger.extraCollectedPaise += -gap;
        raise('SETTLEMENT_LINE_MISMATCH', {
          orderId: orders.has(p.orderRef) ? p.orderRef : null,
          reference: p.paymentId,
          amountPaise: gap,
          explanation: `${GATEWAY_NAME[p.gateway]} payout ${line.settlementId} paid out ${rs(line.amountPaise)} for payment ${p.paymentId}, but the payment captured ${rs(p.amountPaise)}.`,
        });
      }
      return;
    }
    const due = addDays(istDateOf(p.attemptedAt), rules.settlementDays[p.gateway] + rules.settlementGraceDays);
    if (!overdue(due)) {
      ledger.inTransitPaise += p.amountPaise;
      return;
    }
    ledger.stuckPaise += p.amountPaise;
    const days = Math.round((asOfDay.getTime() - istDateOf(p.attemptedAt).getTime()) / DAY_MS);
    raise('CAPTURED_NOT_SETTLED', {
      orderId: orders.has(p.orderRef) ? p.orderRef : null,
      reference: p.paymentId,
      amountPaise: p.amountPaise,
      explanation: `${GATEWAY_NAME[p.gateway]} captured ${rs(p.amountPaise)} for ${p.orderRef} on ${istDay(p.attemptedAt)} (payment ${p.paymentId}), but it is in no payout ${days} days later, although ${GATEWAY_NAME[p.gateway]} normally pays out ${plural(rules.settlementDays[p.gateway], 'day')} after capture.`,
    });
  };

  // ---- 4. Orders ------------------------------------------------------------

  const stats: ReconStats = {
    ordersInPeriod: 0,
    prepaidOrders: 0,
    codOrders: 0,
    zeroValueOrders: 0,
    paymentsInPeriod: 0,
    paymentsFromWebhooksOnly: 0,
    paymentsOutsidePeriod: 0,
    payoutBatches: 0,
    codRemittanceBatches: 0,
    bankCreditsMatched: 0,
    bankCreditsUnmatched: 0,
  };
  const STORE_SAYS_PAID = new Set(['paid', 'refunded', 'partially_refunded']);

  for (const order of input.orders) {
    if (!inPeriod(order.placedAt)) continue;
    stats.ordersInPeriod++;
    const total = order.totalPaise;

    // Replacements and other zero-value orders carry no money.
    if (order.paymentMethod === OrderPaymentMethod.NONE || total === 0) {
      stats.zeroValueOrders++;
      continue;
    }

    if (order.paymentMethod === OrderPaymentMethod.COD) {
      if (!order.deliveredAt) continue; // no cash collected until delivery
      stats.codOrders++;
      ledger.expectedPaise += total;
      reconcileCod(order);
      continue;
    }

    // Prepaid.
    const captured = [...(capturedByOrder.get(order.orderId) ?? [])].sort((a, b) => a.attemptedAt.getTime() - b.attemptedAt.getTime() || a.paymentId.localeCompare(b.paymentId));
    if (captured.length === 0) {
      if (!STORE_SAYS_PAID.has(order.financialStatus)) continue; // abandoned checkout: nothing expected
      stats.prepaidOrders++;
      ledger.expectedPaise += total;
      ledger.notCollectedPaise += total;
      const failed = [...(failedByOrder.get(order.orderId) ?? [])].sort((a, b) => b.attemptedAt.getTime() - a.attemptedAt.getTime() || a.paymentId.localeCompare(b.paymentId));
      const gateway = failed[0]?.gateway ?? order.gateway;
      raise('ORDER_PAID_PAYMENT_FAILED', {
        orderId: order.orderId,
        reference: failed[0]?.paymentId ?? null,
        amountPaise: total,
        explanation: failed.length
          ? `The store marks ${order.orderId} as ${order.financialStatus} (${rs(total)}), but ${failed.length === 1 ? `its only ${gateway ? GATEWAY_NAME[gateway] : 'gateway'} payment attempt ${failed[0].paymentId} failed` : `all ${failed.length} payment attempts failed`} and no payment was captured, so the money was never collected.`
          : `The store marks ${order.orderId} as ${order.financialStatus} (${rs(total)}), but neither gateway has any payment for it, so the money was never collected.`,
      });
      continue;
    }

    stats.prepaidOrders++;
    ledger.expectedPaise += total;

    // The charge that pays for the order: one not refunded away as a duplicate, preferably for the exact total.
    const live = captured.filter((p) => refundedOn(p) < p.amountPaise);
    const primary = live.find((p) => p.amountPaise === total) ?? live[0] ?? captured[0];

    const diff = primary.amountPaise - total;
    if (diff < 0) ledger.notCollectedPaise += -diff;
    if (diff > 0) ledger.extraCollectedPaise += diff;
    if (diff !== 0) {
      raise('AMOUNT_MISMATCH', {
        orderId: order.orderId,
        reference: primary.paymentId,
        amountPaise: diff,
        explanation: `${GATEWAY_NAME[primary.gateway]} payment ${primary.paymentId} captured ${rs(primary.amountPaise)} for ${order.orderId}, ${rs(Math.abs(diff))} ${diff < 0 ? 'less' : 'more'} than the order total of ${rs(total)}.`,
      });
    }

    for (const extra of captured) {
      if (extra === primary) continue;
      ledger.extraCollectedPaise += extra.amountPaise;
      const owed = extra.amountPaise - refundedOn(extra);
      if (owed > 0) {
        raise('DUPLICATE_PAYMENT', {
          orderId: order.orderId,
          reference: extra.paymentId,
          amountPaise: owed,
          explanation: `${order.orderId} was charged twice on ${GATEWAY_NAME[extra.gateway]}: ${primary.paymentId} and ${extra.paymentId} both captured ${rs(extra.amountPaise)} on ${istDay(extra.attemptedAt)}, and ${refundedOn(extra) > 0 ? `only ${rs(refundedOn(extra))} of the second charge has been refunded` : 'the second charge has not been refunded'}.`,
        });
      }
    }

    for (const p of captured) flowPayment(p);
  }

  function reconcileCod(order: OrderIn) {
    const total = order.totalPaise;
    const remittance = codByOrder.get(order.orderId);
    if (!remittance) {
      const delivered = istDateOf(order.deliveredAt!);
      const due = addDays(delivered, rules.codRemitDays);
      if (!overdue(due)) {
        ledger.inTransitPaise += total;
        return;
      }
      ledger.stuckPaise += total;
      const days = Math.round((asOfDay.getTime() - delivered.getTime()) / DAY_MS);
      raise('COD_REMITTANCE_OVERDUE', {
        orderId: order.orderId,
        amountPaise: total,
        explanation: `${order.orderId} was delivered cash-on-delivery on ${day(delivered)}, but ${days} days later no courier has remitted its ${rs(total)}, past the ${rules.codRemitDays}-day remittance deadline.`,
      });
      return;
    }

    const collectedGap = remittance.collectedPaise - total;
    if (collectedGap < 0) ledger.notCollectedPaise += -collectedGap;
    if (collectedGap > 0) ledger.extraCollectedPaise += collectedGap;
    if (collectedGap !== 0) {
      raise('COD_COLLECTED_MISMATCH', {
        orderId: order.orderId,
        reference: remittance.awb,
        amountPaise: collectedGap,
        explanation: `${remittance.courier} reports collecting ${rs(remittance.collectedPaise)} for ${order.orderId} (AWB ${remittance.awb}), but the order total is ${rs(total)}.`,
      });
    }

    const short = remittance.collectedPaise - remittance.remittedPaise;
    if (short > 0) {
      ledger.stuckPaise += short;
      raise('COD_SHORT_REMITTANCE', {
        orderId: order.orderId,
        reference: remittance.awb,
        amountPaise: short,
        explanation: `${remittance.courier} collected ${rs(remittance.collectedPaise)} in cash for ${order.orderId} (AWB ${remittance.awb}) but remitted only ${rs(remittance.remittedPaise)} in ${remittance.remittanceRef} on ${day(remittance.remittedOn)}, ${rs(short)} short.`,
      });
    } else if (short < 0) {
      ledger.extraCollectedPaise += -short;
    }
    allocate(remittances.get(remittance.remittanceRef)!, remittance.remittedPaise);
  }

  // ---- 5. Payments with no order -------------------------------------------

  for (const p of payments.values()) {
    if (p.status !== PaymentStatus.CAPTURED) continue;
    const inScope = paymentInScope(p);
    if (!inScope) {
      stats.paymentsOutsidePeriod++;
      continue;
    }
    stats.paymentsInPeriod++;
    if (!p.fromReport) stats.paymentsFromWebhooksOnly++;
    if (orders.has(p.orderRef)) continue; // handled with its order

    ledger.extraCollectedPaise += p.amountPaise;
    const settled = paymentLines.has(pkey(p.gateway, p.paymentId));
    raise('PAYMENT_WITHOUT_ORDER', {
      orderId: p.orderRef,
      reference: p.paymentId,
      amountPaise: p.amountPaise,
      explanation: `${GATEWAY_NAME[p.gateway]} payment ${p.paymentId} captured ${rs(p.amountPaise)} on ${istDay(p.attemptedAt)} for order ${p.orderRef}, which does not exist in the store${settled ? ', and the money has been paid out' : ''}.`,
    });
    flowPayment(p);
  }

  // ---- 6. Refunds ----------------------------------------------------------

  const orderOfPayment = (gateway: Gateway, paymentId: string) => payments.get(pkey(gateway, paymentId))?.orderRef ?? null;
  const refundInScope = (r: RefundIn) => {
    const order = orders.get(r.orderId);
    if (order) return inPeriod(order.placedAt);
    const p = payments.get(pkey(r.gateway, r.paymentId));
    return p ? paymentInScope(p) : inPeriod(r.createdAt);
  };

  for (const r of refunds) {
    if (!refundInScope(r)) continue;
    const line = refundLines.get(pkey(r.gateway, r.refundId));
    if (line) {
      usedLines.add(line);
      ledger.refundsPaise += -line.amountPaise;
      ledger.feesPaise += line.feePaise + line.taxPaise;
      allocate(payoutOf(line), line.amountPaise - line.feePaise - line.taxPaise);
    }

    if (r.status === RefundStatus.FAILED) {
      const retried = refunds.some(
        (other) => other !== r && other.status === RefundStatus.PROCESSED && other.paymentId === r.paymentId && other.createdAt > r.createdAt,
      );
      if (retried) continue;
      const store = orders.get(r.orderId)?.financialStatus;
      raise('REFUND_FAILED', {
        orderId: r.orderId,
        reference: r.paymentId,
        amountPaise: r.amountPaise,
        explanation: `Refund ${r.refundId} of ${rs(r.amountPaise)} for ${r.orderId} failed on ${GATEWAY_NAME[r.gateway]} on ${istDay(r.createdAt)}${store === 'refunded' || store === 'partially_refunded' ? `, yet the store marks the order ${store.replace('_', ' ')}` : ''}, so the customer has not been paid back.`,
      });
      continue;
    }

    if (!line) {
      const due = addDays(istDateOf(r.createdAt), rules.settlementDays[r.gateway] + rules.settlementGraceDays);
      if (overdue(due)) {
        raise('REFUND_NOT_DEDUCTED', {
          orderId: r.orderId,
          reference: r.paymentId,
          amountPaise: r.amountPaise,
          explanation: `Refund ${r.refundId} of ${rs(r.amountPaise)} for ${r.orderId} is marked processed, but ${GATEWAY_NAME[r.gateway]} has not deducted it from any payout up to ${day(asOfDay)}, so check the customer actually received it.`,
        });
      }
    }
  }

  // ---- 7. Disputes ---------------------------------------------------------

  for (const d of input.disputes) {
    const payment = payments.get(pkey(d.gateway, d.paymentId));
    const inScope = payment ? paymentInScope(payment) : inPeriod(d.openedOn);
    if (!inScope) continue;
    const orderId = orderOfPayment(d.gateway, d.paymentId);
    const line = adjustmentLines.get(pkey(d.gateway, d.disputeId));
    if (line) {
      usedLines.add(line);
      ledger.chargebacksPaise += -line.amountPaise;
      ledger.feesPaise += line.feePaise + line.taxPaise;
      allocate(payoutOf(line), line.amountPaise - line.feePaise - line.taxPaise);
    }
    raiseDispute(d, orderId, line);
  }

  function raiseDispute(d: DisputeIn, orderId: string | null, line: SettlementLineIn | undefined) {
    const what = `Dispute ${d.disputeId}${d.reason ? ` (${d.reason.replace(/_/g, ' ')})` : ''} on ${GATEWAY_NAME[d.gateway]} payment ${d.paymentId}${orderId ? ` for ${orderId}` : ''}`;
    const deducted = line ? ` ${rs(-line.amountPaise)} was deducted from payout ${line.settlementId} on ${day(line.settledOn)}` : '';
    if (d.status === DisputeStatus.WON) {
      if (!line) return; // won and never deducted: nothing to do
      raise('WON_DISPUTE_DEDUCTED', {
        orderId,
        reference: d.paymentId,
        amountPaise: -line.amountPaise,
        explanation: `${what} was won, but${deducted}, so ask ${GATEWAY_NAME[d.gateway]} to reverse it.`,
      });
    } else if (d.status === DisputeStatus.LOST) {
      raise('CHARGEBACK_LOST', {
        orderId,
        reference: d.paymentId,
        amountPaise: d.amountPaise,
        explanation: line
          ? `${what} was lost and${deducted}.`
          : `${what} was lost; ${rs(d.amountPaise)} has not been deducted yet, so expect it in a future ${GATEWAY_NAME[d.gateway]} payout.`,
      });
    } else {
      raise('DISPUTE_OPEN', {
        orderId,
        reference: d.paymentId,
        amountPaise: d.amountPaise,
        explanation: line
          ? `${what} is still open, so ${GATEWAY_NAME[d.gateway]} has held back ${rs(-line.amountPaise)} from payout ${line.settlementId} (${day(line.settledOn)}) until it is decided.`
          : `${what} is still open, putting ${rs(d.amountPaise)} at risk if it is lost.`,
      });
    }
  }

  // ---- 8. Payout lines nothing explained -----------------------------------

  for (const line of input.settlementLines) {
    if (usedLines.has(line)) continue;
    const k = pkey(line.gateway, line.entityId);
    if (line.type === SettlementLineType.PAYMENT) {
      const known = payments.get(k);
      if (known) continue; // a known payment from another period
    } else if (line.type === SettlementLineType.REFUND) {
      const known = refunds.find((r) => r.gateway === line.gateway && r.refundId === line.entityId);
      if (known) continue; // refund for an order in another period
    } else if (input.disputes.some((d) => d.gateway === line.gateway && d.disputeId === line.entityId)) {
      continue;
    }
    // Unknown entity: count it with this period if its payout is otherwise part of it.
    const payout = payoutOf(line);
    if (!payout.touched && !inPeriod(payout.date)) continue;
    const net = line.amountPaise - line.feePaise - line.taxPaise;
    ledger.feesPaise += line.feePaise + line.taxPaise;
    if (line.type === SettlementLineType.PAYMENT) {
      ledger.extraCollectedPaise += line.amountPaise;
      raise('SETTLED_PAYMENT_UNKNOWN', {
        reference: line.entityId,
        amountPaise: line.amountPaise,
        explanation: `${GATEWAY_NAME[line.gateway]} payout ${line.settlementId} includes payment ${line.entityId} (${rs(line.amountPaise)}) that appears in no payment export or webhook, so it cannot be tied to an order.`,
      });
    } else {
      if (line.type === SettlementLineType.REFUND) ledger.refundsPaise += -line.amountPaise;
      else ledger.chargebacksPaise += -line.amountPaise;
      raise('UNEXPLAINED_DEDUCTION', {
        reference: line.settlementId,
        amountPaise: line.amountPaise,
        explanation: `${GATEWAY_NAME[line.gateway]} payout ${line.settlementId} deducted ${rs(-line.amountPaise)} for ${line.type.toLowerCase()} ${line.entityId}, which matches no known refund or dispute.`,
      });
    }
    allocate(payout, net);
  }

  // ---- 9. Transfers vs the bank --------------------------------------------

  let receivedPerBank = 0;
  for (const transfer of [...payouts.values(), ...remittances.values()]) {
    if (!transfer.touched) continue;
    if (transfer.kind === 'payout') stats.payoutBatches++;
    else stats.codRemittanceBatches++;
    const notInScope = transfer.netPaise - transfer.inScopeNetPaise;
    const cod = transfer.kind === 'cod';

    if (transfer.status === 'missing') {
      raise(cod ? 'COD_REMITTANCE_NOT_IN_BANK' : 'SETTLEMENT_NOT_IN_BANK', {
        reference: transfer.id,
        amountPaise: transfer.netPaise,
        explanation: `${transfer.label} (${plural(transfer.items, cod ? 'order' : 'item')}, net ${rs(transfer.netPaise)}) was ${cod ? 'remitted' : 'paid out'} on ${day(transfer.date)}${cod ? '' : ` under UTR ${transfer.ref}`}, but no matching credit appears in the bank statement up to ${day(asOfDay)}.`,
      });
    }

    if (transfer.creditPaise === null) continue;
    receivedPerBank += transfer.creditPaise - notInScope;
    if (transfer.status === 'mismatch') {
      const short = transfer.netPaise - transfer.creditPaise;
      ledger.receivedPaise -= short;
      if (short > 0) ledger.stuckPaise += short;
      else ledger.extraCollectedPaise += -short;
      raise(cod ? 'COD_BANK_MISMATCH' : 'SETTLEMENT_BANK_MISMATCH', {
        reference: transfer.id,
        amountPaise: short,
        explanation: `${transfer.label} should have credited ${rs(transfer.netPaise)}${cod ? '' : ` under UTR ${transfer.ref}`} on ${day(transfer.date)}, but the bank received ${rs(transfer.creditPaise)}, ${rs(Math.abs(short))} ${short > 0 ? 'short' : 'more than expected'}.`,
      });
    }
  }

  // Credits the bank received that no payout or remittance explains.
  input.bankTransactions.forEach((t, i) => {
    if (t.creditPaise === 0) return;
    if (matchedBankLines.has(i)) {
      stats.bankCreditsMatched++;
      return;
    }
    if (t.postedOn < istDateOf(period.start) || t.postedOn > asOfDay) return;
    stats.bankCreditsUnmatched++;
    raise('UNMATCHED_BANK_CREDIT', {
      reference: t.reference,
      amountPaise: t.creditPaise,
      explanation: `The bank received ${rs(t.creditPaise)} on ${day(t.postedOn)} ("${t.narration}"), which matches no gateway payout or courier remittance.`,
    });
  });

  // ---- 10. Tie-out ---------------------------------------------------------

  const difference = ledger.receivedPaise - receivedPerBank;
  return {
    period,
    asOf: asOfDay,
    rules,
    waterfall: ledger.snapshot(),
    tieOut: {
      receivedPerLedgerPaise: ledger.receivedPaise,
      receivedPerBankPaise: receivedPerBank,
      differencePaise: difference,
      balanced: difference === 0 && ledger.imbalance() === 0,
    },
    exceptions: [...exceptions.values()].sort(byPriority),
    stats,
  };
}

// ---------------------------------------------------------------------------
// Merging gateway reports with webhooks
// ---------------------------------------------------------------------------

type Raise = (type: IssueType, fields: Parameters<typeof makeException>[1]) => void;

type PaymentEvent = Extract<GatewayEventIn, { kind: 'payment' }>;
type RefundEvent = Extract<GatewayEventIn, { kind: 'refund' }>;

/** Which of two events about the same thing is the gateway's final word. Positive: a wins. */
type Precedence<E> = (a: E, b: E) => number;

/**
 * A capture is final: a payment that failed can still be captured late, but a
 * captured one never fails. Otherwise the latest event wins. The remaining
 * ties only make the choice the same whatever order the events came in.
 */
const paymentPrecedence: Precedence<PaymentEvent> = (a, b) =>
  Number(a.status === 'CAPTURED') - Number(b.status === 'CAPTURED') ||
  a.at.getTime() - b.at.getTime() ||
  a.amountPaise - b.amountPaise ||
  a.orderId.localeCompare(b.orderId);

/** For refunds the latest event wins (a processed refund can still bounce); on a tie, processed. */
const refundPrecedence: Precedence<RefundEvent> = (a, b) =>
  a.at.getTime() - b.at.getTime() ||
  Number(a.status === 'PROCESSED') - Number(b.status === 'PROCESSED') ||
  a.amountPaise - b.amountPaise ||
  a.orderId.localeCompare(b.orderId);

/**
 * The final word from the webhooks on each payment or refund. It depends only
 * on which events exist, not on the order they arrived in or how many times
 * each one did, so messy delivery can't change the reconciliation.
 */
function finalEvents<E extends GatewayEventIn>(events: E[], key: (e: E) => string, precedence: Precedence<E>): E[] {
  const final = new Map<string, E>();
  for (const e of events) {
    const k = key(e);
    const current = final.get(k);
    if (!current || precedence(e, current) > 0) final.set(k, e);
  }
  return [...final.values()].sort((a, b) => key(a).localeCompare(key(b)));
}

/**
 * One record per payment. The gateway's export is the authority (it carries
 * fees); webhooks fill in payments the export missed (e.g. outside its date
 * window), and where both exist they are checked against each other.
 */
function mergePayments(report: PaymentIn[], events: GatewayEventIn[], raise: Raise): Map<string, PaymentRecord> {
  const merged = new Map<string, PaymentRecord>();
  for (const p of report) merged.set(pkey(p.gateway, p.paymentId), { ...p, fromReport: true, fromWebhook: false });

  const paymentEvents = events.filter((e): e is PaymentEvent => e.kind === 'payment');
  for (const e of finalEvents(paymentEvents, (x) => pkey(x.gateway, x.paymentId), paymentPrecedence)) {
    const k = pkey(e.gateway, e.paymentId);
    const status = e.status === 'CAPTURED' ? PaymentStatus.CAPTURED : PaymentStatus.FAILED;
    const existing = merged.get(k);
    if (!existing) {
      merged.set(k, {
        gateway: e.gateway,
        paymentId: e.paymentId,
        orderRef: e.orderId,
        amountPaise: e.amountPaise,
        status,
        feePaise: 0,
        taxPaise: 0,
        attemptedAt: e.at,
        fromReport: false,
        fromWebhook: true,
      });
      continue;
    }
    existing.fromWebhook = true;
    if (existing.status !== status || existing.amountPaise !== e.amountPaise || existing.orderRef !== e.orderId) {
      raise('GATEWAY_RECORD_CONFLICT', {
        orderId: existing.orderRef,
        reference: existing.paymentId,
        amountPaise: Math.max(existing.amountPaise, e.amountPaise),
        explanation: `${GATEWAY_NAME[e.gateway]}'s export says payment ${existing.paymentId} was ${existing.status.toLowerCase()} for ${rs(existing.amountPaise)} on ${existing.orderRef}, but its webhook says ${status.toLowerCase()} for ${rs(e.amountPaise)} on ${e.orderId}.`,
      });
    }
  }
  return merged;
}

/** Refunds from the refunds export, plus any only seen by webhook. Conflicts are raised. */
function mergeRefunds(report: RefundIn[], events: GatewayEventIn[], raise: Raise): RefundIn[] {
  const merged = new Map(report.map((r) => [pkey(r.gateway, r.refundId), { ...r }]));
  const refundEvents = events.filter((e): e is RefundEvent => e.kind === 'refund');
  for (const e of finalEvents(refundEvents, (x) => pkey(x.gateway, x.refundId), refundPrecedence)) {
    const status = e.status === 'PROCESSED' ? RefundStatus.PROCESSED : RefundStatus.FAILED;
    const existing = merged.get(pkey(e.gateway, e.refundId));
    if (!existing) {
      merged.set(pkey(e.gateway, e.refundId), {
        refundId: e.refundId,
        gateway: e.gateway,
        orderId: e.orderId,
        paymentId: e.paymentId,
        amountPaise: e.amountPaise,
        status,
        createdAt: e.at,
      });
    } else if (existing.status !== status || existing.amountPaise !== e.amountPaise) {
      raise('GATEWAY_RECORD_CONFLICT', {
        orderId: existing.orderId,
        reference: existing.paymentId,
        amountPaise: Math.max(existing.amountPaise, e.amountPaise),
        explanation: `The refunds export says refund ${existing.refundId} was ${existing.status.toLowerCase()} for ${rs(existing.amountPaise)}, but ${GATEWAY_NAME[e.gateway]}'s webhook says ${status.toLowerCase()} for ${rs(e.amountPaise)}.`,
      });
    }
  }
  return [...merged.values()];
}
