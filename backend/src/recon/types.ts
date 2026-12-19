import type {
  DisputeStatus,
  Gateway,
  OrderPaymentMethod,
  PaymentStatus,
  RefundStatus,
  SettlementLineType,
} from '../generated/prisma/enums.js';

// The engine's inputs: only the fields it reads. Database rows and freshly
// parsed CSV rows both fit these shapes, so the same engine runs on either.

export interface OrderIn {
  orderId: string;
  placedAt: Date;
  totalPaise: number;
  paymentMethod: OrderPaymentMethod;
  gateway: Gateway | null;
  financialStatus: string;
  deliveryStatus: string | null;
  deliveredAt: Date | null;
}

export interface PaymentIn {
  gateway: Gateway;
  paymentId: string;
  orderRef: string;
  amountPaise: number;
  status: PaymentStatus;
  feePaise: number;
  taxPaise: number;
  attemptedAt: Date;
}

export interface RefundIn {
  refundId: string;
  gateway: Gateway;
  orderId: string;
  paymentId: string;
  amountPaise: number;
  status: RefundStatus;
  createdAt: Date;
}

export interface DisputeIn {
  disputeId: string;
  gateway: Gateway;
  paymentId: string;
  amountPaise: number;
  reason: string | null;
  status: DisputeStatus;
  openedOn: Date;
}

export interface SettlementLineIn {
  gateway: Gateway;
  settlementId: string;
  type: SettlementLineType;
  entityId: string;
  amountPaise: number;
  feePaise: number;
  taxPaise: number;
  settledOn: Date;
  utr: string;
}

export interface CodRemittanceIn {
  awb: string;
  courier: string;
  orderId: string;
  collectedPaise: number;
  remittedPaise: number;
  remittanceRef: string;
  remittedOn: Date;
}

export interface BankTransactionIn {
  postedOn: Date;
  narration: string;
  creditPaise: number;
  debitPaise: number;
  reference: string | null;
}

/** A verified gateway webhook, reduced to what reconciliation needs. */
export type GatewayEventIn =
  | {
      kind: 'payment';
      gateway: Gateway;
      paymentId: string;
      orderId: string;
      amountPaise: number;
      status: 'CAPTURED' | 'FAILED';
      at: Date;
    }
  | {
      kind: 'refund';
      gateway: Gateway;
      refundId: string;
      paymentId: string;
      orderId: string;
      amountPaise: number;
      status: 'PROCESSED' | 'FAILED';
      at: Date;
    };

export interface ReconInput {
  orders: OrderIn[];
  payments: PaymentIn[];
  refunds: RefundIn[];
  disputes: DisputeIn[];
  settlementLines: SettlementLineIn[];
  codRemittances: CodRemittanceIn[];
  bankTransactions: BankTransactionIn[];
  gatewayEvents: GatewayEventIn[];
}

/** Timing rules: when money that hasn't arrived stops being "on its way" and becomes a problem. */
export interface ReconRules {
  /** Days after capture (IST) that each gateway pays out. Observed: Razorpay T+2, Cashfree T+1. */
  settlementDays: Record<Gateway, number>;
  /** Extra days allowed before an unsettled payment is flagged. */
  settlementGraceDays: number;
  /** Days after a payout or remittance date for the bank credit to appear. */
  bankGraceDays: number;
  /** Couriers agree to remit COD cash within this many days of delivery. */
  codRemitDays: number;
}

export interface Period {
  /** "2026-11" */
  label: string;
  /** First instant of the month in IST. */
  start: Date;
  /** First instant of the next month in IST. */
  end: Date;
}

export interface ReconOptions {
  period?: Period;
  /** Last day the files cover. Defaults to the latest bank, settlement or remittance date. */
  asOf?: Date;
  rules?: Partial<ReconRules>;
}
