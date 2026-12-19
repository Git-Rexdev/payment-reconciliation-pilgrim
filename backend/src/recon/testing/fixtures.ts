import type {
  BankTransactionIn,
  CodRemittanceIn,
  DisputeIn,
  GatewayEventIn,
  OrderIn,
  PaymentIn,
  ReconInput,
  RefundIn,
  SettlementLineIn,
} from '../types.js';

// Small builders for engine tests. Defaults describe a clean November 2026
// Razorpay order; each test overrides only what its scenario is about.

export const ist = (local: string) => new Date(`${local}+05:30`);
export const date = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
/** 2% fee and 18% GST on it, like the November data. */
export const fee = (amountPaise: number, rate = 0.02) => Math.round(amountPaise * rate);
export const gst = (feePaise: number) => Math.round(feePaise * 0.18);

export function emptyInput(): ReconInput {
  return {
    orders: [],
    payments: [],
    refunds: [],
    disputes: [],
    settlementLines: [],
    codRemittances: [],
    bankTransactions: [],
    gatewayEvents: [],
  };
}

export const order = (o: Partial<OrderIn> & { orderId: string }): OrderIn => ({
  placedAt: ist('2026-11-10T12:00:00'),
  totalPaise: 100000,
  paymentMethod: 'PREPAID',
  gateway: 'RAZORPAY',
  financialStatus: 'paid',
  deliveryStatus: 'delivered',
  deliveredAt: ist('2026-11-14T12:00:00'),
  ...o,
});

export const payment = (p: Partial<PaymentIn> & { paymentId: string; orderRef: string }): PaymentIn => {
  const amountPaise = p.amountPaise ?? 100000;
  const feePaise = p.feePaise ?? fee(amountPaise);
  return {
    gateway: 'RAZORPAY',
    amountPaise,
    status: 'CAPTURED',
    feePaise,
    taxPaise: p.taxPaise ?? gst(feePaise),
    attemptedAt: ist('2026-11-10T12:01:00'),
    ...p,
  };
};

/** The payout line for a payment, with the same amount and fees. */
export const settled = (p: PaymentIn, s: Partial<SettlementLineIn> = {}): SettlementLineIn => ({
  gateway: p.gateway,
  settlementId: 'setl_A',
  type: 'PAYMENT',
  entityId: p.paymentId,
  amountPaise: p.amountPaise,
  feePaise: p.feePaise,
  taxPaise: p.taxPaise,
  settledOn: date('2026-11-12'),
  utr: 'UTR_A',
  ...s,
});

export const refund = (r: Partial<RefundIn> & { refundId: string; orderId: string; paymentId: string }): RefundIn => ({
  gateway: 'RAZORPAY',
  amountPaise: 100000,
  status: 'PROCESSED',
  createdAt: ist('2026-11-15T10:00:00'),
  ...r,
});

export const dispute = (d: Partial<DisputeIn> & { disputeId: string; paymentId: string }): DisputeIn => ({
  gateway: 'RAZORPAY',
  amountPaise: 100000,
  reason: 'fraudulent',
  status: 'LOST',
  openedOn: date('2026-11-20'),
  ...d,
});

export const remittance = (r: Partial<CodRemittanceIn> & { orderId: string }): CodRemittanceIn => ({
  awb: `AWB_${r.orderId}`,
  courier: 'Delhivery',
  collectedPaise: 100000,
  remittedPaise: r.remittedPaise ?? r.collectedPaise ?? 100000,
  remittanceRef: 'DEL-REM-1',
  remittedOn: date('2026-11-20'),
  ...r,
});

export const credit = (reference: string, creditPaise: number, postedOn = date('2026-11-12')): BankTransactionIn => ({
  postedOn,
  narration: `NEFT/${reference}/SOMEONE`,
  creditPaise,
  debitPaise: 0,
  reference,
});

/** A bank line far enough out that "as of" sits on 9 Dec 2026, like the real files. */
export const statementEnd = (): BankTransactionIn => ({
  postedOn: date('2026-12-09'),
  narration: 'NEFT/SALARY BATCH',
  creditPaise: 0,
  debitPaise: 100,
  reference: null,
});

export const capturedEvent = (p: PaymentIn): GatewayEventIn => ({
  kind: 'payment',
  gateway: p.gateway,
  paymentId: p.paymentId,
  orderId: p.orderRef,
  amountPaise: p.amountPaise,
  status: 'CAPTURED',
  at: p.attemptedAt,
});

/** Net of a set of payout lines: what the bank should receive. */
export const net = (...lines: SettlementLineIn[]) => lines.reduce((sum, l) => sum + l.amountPaise - l.feePaise - l.taxPaise, 0);
