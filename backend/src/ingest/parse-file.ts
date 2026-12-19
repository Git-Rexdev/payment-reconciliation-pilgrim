import { createHash } from 'node:crypto';
import { FileKind } from '../generated/prisma/enums.js';
import { readCsv } from './csv.js';
import { detectFileKind } from './file-kinds.js';
import { checkBalanceContinuity, parseBankTransaction } from './parsers/bank.js';
import { parseCodRemittance } from './parsers/cod.js';
import { parseOrder } from './parsers/orders.js';
import { parseCashfreePayment, parseRazorpayPayment } from './parsers/payments.js';
import { parseDispute, parseRefund } from './parsers/refunds.js';
import { parseRows, type ParsedRows, type RowIssue } from './parsers/row-parser.js';
import type {
  BankTransactionRow,
  CodRemittanceRow,
  DisputeRow,
  OrderRow,
  PaymentRow,
  RefundRow,
  SettlementLineRow,
} from './parsers/rows.js';
import {
  checkSettlementBatches,
  parseCashfreeSettlementLine,
  parseRazorpaySettlementLine,
} from './parsers/settlements.js';

/** Parsed rows, tagged with the table they belong in. */
export type ParsedData =
  | ({ table: 'order' } & ParsedRows<OrderRow>)
  | ({ table: 'payment' } & ParsedRows<PaymentRow>)
  | ({ table: 'refund' } & ParsedRows<RefundRow>)
  | ({ table: 'dispute' } & ParsedRows<DisputeRow>)
  | ({ table: 'settlementLine' } & ParsedRows<SettlementLineRow>)
  | ({ table: 'codRemittance' } & ParsedRows<CodRemittanceRow>)
  | ({ table: 'bankTransaction' } & ParsedRows<BankTransactionRow>);

export interface ParsedFile {
  filename: string;
  sha256: string;
  kind: FileKind | null;
  data: ParsedData | null;
  errors: RowIssue[];
  warnings: RowIssue[];
}

function parseByKind(kind: FileKind, rows: ReturnType<typeof readCsv>['rows']): ParsedData {
  switch (kind) {
    case FileKind.STORE_ORDERS:
      return { table: 'order', ...parseRows(rows, parseOrder, (r) => r.orderId, 'order_id') };
    case FileKind.RAZORPAY_PAYMENTS:
      return { table: 'payment', ...parseRows(rows, parseRazorpayPayment, (r) => r.paymentId, 'payment id') };
    case FileKind.CASHFREE_PAYMENTS:
      return { table: 'payment', ...parseRows(rows, parseCashfreePayment, (r) => r.paymentId, 'payment id') };
    case FileKind.REFUNDS:
      return { table: 'refund', ...parseRows(rows, parseRefund, (r) => r.refundId, 'refund_id') };
    case FileKind.CHARGEBACKS:
      return { table: 'dispute', ...parseRows(rows, parseDispute, (r) => r.disputeId, 'dispute_id') };
    case FileKind.RAZORPAY_SETTLEMENTS:
    case FileKind.CASHFREE_SETTLEMENTS: {
      const parser = kind === FileKind.RAZORPAY_SETTLEMENTS ? parseRazorpaySettlementLine : parseCashfreeSettlementLine;
      const parsed = parseRows(rows, parser, (r) => `${r.settlementId}/${r.entityId}`, 'settlement line');
      parsed.warnings.push(...checkSettlementBatches(parsed.rows));
      return { table: 'settlementLine', ...parsed };
    }
    case FileKind.COD_REMITTANCES:
      return { table: 'codRemittance', ...parseRows(rows, parseCodRemittance, (r) => r.awb, 'awb') };
    case FileKind.BANK_STATEMENT: {
      const parsed = parseRows(rows, parseBankTransaction, (r) => r.fingerprint, 'bank line');
      parsed.warnings.push(...checkBalanceContinuity(parsed.rows));
      return { table: 'bankTransaction', ...parsed };
    }
  }
}

/** Reads one uploaded file: works out what it is, then parses every row. Never throws for bad content. */
export function parseFile(filename: string, content: Buffer): ParsedFile {
  const sha256 = createHash('sha256').update(content).digest('hex');
  const base = { filename, sha256, kind: null, data: null, warnings: [] };

  let table;
  try {
    table = readCsv(content);
  } catch (err) {
    return { ...base, errors: [{ line: null, message: `Not a readable CSV file: ${(err as Error).message}` }] };
  }
  if (table.headers.length === 0) {
    return { ...base, errors: [{ line: null, message: 'File is empty' }] };
  }

  const detection = detectFileKind(table.headers);
  if (detection.kind === null) {
    return { ...base, errors: [{ line: null, message: detection.reason }] };
  }

  const data = parseByKind(detection.kind, table.rows);
  return { filename, sha256, kind: detection.kind, data, errors: data.errors, warnings: data.warnings };
}
