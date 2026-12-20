// Shapes of the API's JSON responses (see backend/src/recon, ingest, webhooks).
// Dates arrive as ISO strings; money is always integer paise.

export type Severity = "high" | "medium" | "low";

export interface Period {
  label: string; // "2026-11"
  orders: number;
}

export interface Waterfall {
  expectedPaise: number;
  extraCollectedPaise: number;
  notCollectedPaise: number;
  feesPaise: number;
  refundsPaise: number;
  chargebacksPaise: number;
  stuckPaise: number;
  inTransitPaise: number;
  receivedPaise: number;
}

export interface TieOut {
  receivedPerLedgerPaise: number;
  receivedPerBankPaise: number;
  differencePaise: number;
  balanced: boolean;
}

export interface ReconSummary {
  period: { label: string; start: string; end: string };
  asOf: string;
  waterfall: Waterfall;
  tieOut: TieOut;
  stats: {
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
  };
  exceptionCount: number;
  exceptionAmountPaise: number;
  exceptionsByType: Array<{ type: string; title: string; severity: Severity; count: number; amountPaise: number }>;
}

export interface ReconException {
  id: string;
  type: string;
  severity: Severity;
  title: string;
  orderId: string | null;
  reference: string | null;
  amountPaise: number;
  explanation: string;
}

export interface Source {
  file: string;
  line: number;
}

export interface OrderTrail {
  orderId: string;
  period?: string;
  order: null | {
    orderId: string;
    placedAt: string;
    subtotalPaise: number;
    discountPaise: number;
    shippingPaise: number;
    totalPaise: number;
    paymentMethod: "PREPAID" | "COD" | "NONE";
    gateway: string | null;
    financialStatus: string;
    fulfillmentStatus: string | null;
    deliveryStatus: string | null;
    deliveredAt: string | null;
    tags: string[];
    source: Source;
  };
  payments: Array<{
    gateway: string;
    paymentId: string;
    orderRef: string;
    amountPaise: number;
    status: "CAPTURED" | "FAILED";
    method: string | null;
    feePaise: number;
    taxPaise: number;
    attemptedAt: string;
    source: Source;
  }>;
  refunds: Array<{ refundId: string; gateway: string; paymentId: string; amountPaise: number; status: string; createdAt: string; source: Source }>;
  disputes: Array<{ disputeId: string; gateway: string; paymentId: string; amountPaise: number; reason: string | null; status: string; openedOn: string; source: Source }>;
  settlementLines: Array<{
    gateway: string;
    settlementId: string;
    type: string;
    entityId: string;
    amountPaise: number;
    feePaise: number;
    taxPaise: number;
    settledOn: string;
    utr: string;
    source: Source;
  }>;
  payouts: Array<{ gateway: string; settlementId: string; utr: string; settledOn: string; lines: number; netPaise: number }>;
  codRemittances: Array<{ awb: string; courier: string; collectedPaise: number; remittedPaise: number; remittanceRef: string; remittedOn: string; source: Source }>;
  bankLines: Array<{ postedOn: string; narration: string; creditPaise: number; debitPaise: number; reference: string | null; source: Source }>;
  webhookEvents: Array<{
    eventId: string;
    type: string;
    occurredAt: string | null;
    receivedAt: string;
    deliveries: number;
    paymentId: string | null;
    refundId: string | null;
    amountPaise: number | null;
    error: string | null;
  }>;
  exceptions: ReconException[];
}

export interface RowIssue {
  line: number | null;
  column?: string;
  message: string;
}

export interface ImportedFile {
  importFileId: number;
  filename: string;
  kind: string | null;
  label: string | null;
  status: "imported" | "partial" | "rejected";
  rowsImported: number;
  rowsRejected: number;
  errors: RowIssue[];
  warnings: RowIssue[];
}

export interface ImportResult {
  batchId: number;
  createdAt: string;
  files: ImportedFile[];
}

export interface ImportBatch {
  id: number;
  createdAt: string;
  source: string;
  files: Array<{ id: number; filename: string; kind: string | null; rowsImported: number; rowsRejected: number; createdAt: string }>;
}

interface Range {
  count: number;
  from: string | null;
  to: string | null;
}

export interface DataSummary {
  orders: Range;
  payments: Array<{ gateway: string; status: string; count: number }>;
  refunds: Array<{ status: string; count: number }>;
  disputes: Array<{ status: string; count: number }>;
  settlementLines: Range & { batches: number };
  codRemittances: Range;
  bankTransactions: Range;
}

export interface WebhookSummary {
  events: number;
  deliveries: number;
  duplicateDeliveries: number;
  arrivedOutOfOrder: number;
  unusable: number;
  byType: Array<{ type: string; count: number }>;
  rejected: { total: number; byReason: Array<{ reason: string; count: number }> };
  firstEventAt: string | null;
  lastEventAt: string | null;
  lastReceivedAt: string | null;
}

export interface WebhookEvent {
  id: number;
  eventId: string;
  type: string;
  occurredAt: string | null;
  receivedAt: string;
  lastReceivedAt: string;
  deliveries: number;
  gateway: string | null;
  paymentId: string | null;
  orderId: string | null;
  refundId: string | null;
  amountPaise: number | null;
  error: string | null;
}

export interface WebhookRejection {
  id: number;
  receivedAt: string;
  reason: string;
  claimedEventId: string | null;
  bodySha256: string | null;
  bodyBytes: number;
}

export type AlertStatus = "PENDING" | "SENT" | "FAILED" | "SKIPPED";

export interface Alert {
  id: number;
  kind: "EXCEPTIONS_CHANGED" | "WEBHOOKS_REJECTED" | "TEST";
  status: AlertStatus;
  summary: string;
  attempts: number;
  nextAttemptAt: string;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
}

export interface AlertList {
  slackConfigured: boolean;
  byStatus: Array<{ status: AlertStatus; count: number }>;
  alerts: Alert[];
}
