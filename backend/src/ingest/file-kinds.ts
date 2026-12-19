import { FileKind } from '../generated/prisma/enums.js';

// Files are recognised by their columns, not their names: next month's export
// may be called anything. Only the columns the parser needs are listed, so
// extra columns in a new export don't stop it being recognised.
export const REQUIRED_COLUMNS: Record<FileKind, readonly string[]> = {
  STORE_ORDERS: ['order_id', 'created_at', 'subtotal', 'discount', 'shipping', 'total', 'payment_method', 'gateway', 'financial_status'],
  RAZORPAY_PAYMENTS: ['id', 'order_receipt', 'amount', 'currency', 'status', 'fee', 'tax', 'created_at'],
  CASHFREE_PAYMENTS: ['cf_payment_id', 'order_id', 'payment_amount', 'payment_status', 'payment_time', 'service_charge', 'service_tax'],
  REFUNDS: ['refund_id', 'gateway', 'order_id', 'payment_id', 'amount', 'status', 'created_at'],
  CHARGEBACKS: ['dispute_id', 'gateway', 'payment_id', 'amount', 'status', 'opened_at'],
  RAZORPAY_SETTLEMENTS: ['settlement_id', 'type', 'entity_id', 'amount', 'fee', 'tax', 'settled_on', 'utr'],
  CASHFREE_SETTLEMENTS: ['settlement_id', 'transfer_type', 'reference_id', 'amount', 'service_charge', 'service_tax', 'settlement_date', 'utr_no'],
  COD_REMITTANCES: ['courier', 'awb', 'order_id', 'cod_collected', 'remitted_amount', 'remittance_ref', 'remittance_date'],
  BANK_STATEMENT: ['date', 'narration', 'credit', 'debit', 'balance'],
};

export const FILE_KIND_LABELS: Record<FileKind, string> = {
  STORE_ORDERS: 'Store orders',
  RAZORPAY_PAYMENTS: 'Razorpay payments',
  CASHFREE_PAYMENTS: 'Cashfree payments',
  REFUNDS: 'Refunds',
  CHARGEBACKS: 'Chargebacks',
  RAZORPAY_SETTLEMENTS: 'Razorpay settlements',
  CASHFREE_SETTLEMENTS: 'Cashfree settlements',
  COD_REMITTANCES: 'COD remittances',
  BANK_STATEMENT: 'Bank statement',
};

export type Detection = { kind: FileKind } | { kind: null; reason: string };

export function detectFileKind(headers: readonly string[]): Detection {
  const present = new Set(headers);
  const scored = (Object.keys(REQUIRED_COLUMNS) as FileKind[]).map((kind) => {
    const required = REQUIRED_COLUMNS[kind];
    const missing = required.filter((column) => !present.has(column));
    return { kind, required, missing };
  });

  // Every required column present; if several match, the most specific wins.
  const matches = scored.filter((s) => s.missing.length === 0);
  if (matches.length > 0) {
    matches.sort((a, b) => b.required.length - a.required.length);
    return { kind: matches[0].kind };
  }

  // Otherwise say what it most looks like and what's missing, so the person
  // uploading can fix the export instead of guessing.
  scored.sort(
    (a, b) =>
      b.required.length - b.missing.length - (a.required.length - a.missing.length) ||
      a.missing.length - b.missing.length,
  );
  const best = scored[0];
  const overlap = best.required.length - best.missing.length;
  if (overlap >= 2) {
    return {
      kind: null,
      reason: `Looks like ${FILE_KIND_LABELS[best.kind]} but is missing column(s): ${best.missing.join(', ')}`,
    };
  }
  return {
    kind: null,
    reason: `Unrecognised file. Columns found: ${headers.join(', ') || '(none)'}`,
  };
}
