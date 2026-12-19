// Every kind of exception the engine can raise. The label is what goes in
// exceptions.csv; severity orders the list for finance.

export type Severity = 'high' | 'medium' | 'low';

export const ISSUE_TYPES = {
  SETTLEMENT_NOT_IN_BANK: { severity: 'high', title: 'Payout missing from bank' },
  SETTLEMENT_BANK_MISMATCH: { severity: 'high', title: 'Bank credit differs from payout' },
  CAPTURED_NOT_SETTLED: { severity: 'high', title: 'Payment never paid out' },
  ORDER_PAID_PAYMENT_FAILED: { severity: 'high', title: 'Order marked paid, payment failed' },
  DUPLICATE_PAYMENT: { severity: 'high', title: 'Customer charged twice' },
  REFUND_FAILED: { severity: 'high', title: 'Refund failed' },
  COD_REMITTANCE_OVERDUE: { severity: 'high', title: 'COD cash not remitted' },
  COD_SHORT_REMITTANCE: { severity: 'high', title: 'COD remitted short' },
  COD_REMITTANCE_NOT_IN_BANK: { severity: 'high', title: 'COD remittance missing from bank' },
  COD_BANK_MISMATCH: { severity: 'high', title: 'Bank credit differs from COD remittance' },
  WON_DISPUTE_DEDUCTED: { severity: 'high', title: 'Won dispute still deducted' },
  AMOUNT_MISMATCH: { severity: 'medium', title: 'Charged amount differs from order total' },
  PAYMENT_WITHOUT_ORDER: { severity: 'medium', title: 'Payment for an unknown order' },
  CHARGEBACK_LOST: { severity: 'medium', title: 'Chargeback lost' },
  DISPUTE_OPEN: { severity: 'medium', title: 'Dispute open, money held' },
  SETTLED_PAYMENT_UNKNOWN: { severity: 'medium', title: 'Payout includes an unknown payment' },
  SETTLEMENT_LINE_MISMATCH: { severity: 'medium', title: 'Payout amount differs from payment' },
  UNEXPLAINED_DEDUCTION: { severity: 'medium', title: 'Unexplained payout deduction' },
  REFUND_NOT_DEDUCTED: { severity: 'medium', title: 'Refund not deducted by gateway' },
  GATEWAY_RECORD_CONFLICT: { severity: 'medium', title: 'Gateway records disagree' },
  COD_COLLECTED_MISMATCH: { severity: 'medium', title: 'COD collected differs from order total' },
  UNMATCHED_BANK_CREDIT: { severity: 'low', title: 'Bank credit with no known source' },
} as const satisfies Record<string, { severity: Severity; title: string }>;

export type IssueType = keyof typeof ISSUE_TYPES;

const SEVERITY_RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

export interface ReconException {
  /** Stable across runs, so statuses and alerts can follow an exception. */
  id: string;
  type: IssueType;
  severity: Severity;
  title: string;
  orderId: string | null;
  /** Payment id, settlement id, AWB or remittance ref: what best identifies the problem. */
  reference: string | null;
  amountPaise: number;
  explanation: string;
}

export function makeException(
  type: IssueType,
  fields: { orderId?: string | null; reference?: string | null; amountPaise: number; explanation: string },
): ReconException {
  const { severity, title } = ISSUE_TYPES[type];
  const orderId = fields.orderId ?? null;
  const reference = fields.reference ?? null;
  return {
    id: `${type}:${reference ?? orderId ?? 'none'}${reference && orderId ? `:${orderId}` : ''}`,
    type,
    severity,
    title,
    orderId,
    reference,
    amountPaise: Math.abs(fields.amountPaise),
    explanation: fields.explanation,
  };
}

/** Most urgent first: severity, then money at stake, then id for a stable order. */
export function byPriority(a: ReconException, b: ReconException): number {
  return (
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
    b.amountPaise - a.amountPaise ||
    a.id.localeCompare(b.id)
  );
}
