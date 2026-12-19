import { Gateway, SettlementLineType } from '../../generated/prisma/enums.js';
import { parsePaise, rupeesToPaise } from '../../common/money.js';
import { formatDate, parseIsoDate, parseSlashDate } from '../../common/time.js';
import type { CsvRow } from '../csv.js';
import { oneOf, required, text, type RowContext, type RowIssue, type WithSource } from './row-parser.js';
import type { SettlementLineRow } from './rows.js';

const LINE_TYPES = {
  payment: SettlementLineType.PAYMENT,
  refund: SettlementLineType.REFUND,
  adjustment: SettlementLineType.ADJUSTMENT,
};

function checkSign(line: SettlementLineRow, ctx: RowContext): void {
  const credit = line.type === SettlementLineType.PAYMENT;
  if (credit ? line.amountPaise < 0 : line.amountPaise > 0) {
    ctx.warn(`${line.type.toLowerCase()} line has an unexpected ${credit ? 'negative' : 'positive'} amount`, 'amount');
  }
}

/** Razorpay: amounts in paise, settled_on as YYYY-MM-DD. */
export function parseRazorpaySettlementLine(row: CsvRow, ctx: RowContext): SettlementLineRow {
  const line: SettlementLineRow = {
    gateway: Gateway.RAZORPAY,
    settlementId: required(row, 'settlement_id', text),
    type: required(row, 'type', oneOf(LINE_TYPES)),
    entityId: required(row, 'entity_id', text),
    amountPaise: required(row, 'amount', parsePaise),
    feePaise: required(row, 'fee', parsePaise),
    taxPaise: required(row, 'tax', parsePaise),
    settledOn: required(row, 'settled_on', parseIsoDate),
    utr: required(row, 'utr', text),
  };
  checkSign(line, ctx);
  return line;
}

/** Cashfree: amounts in rupees, settlement_date as DD/MM/YYYY. */
export function parseCashfreeSettlementLine(row: CsvRow, ctx: RowContext): SettlementLineRow {
  const line: SettlementLineRow = {
    gateway: Gateway.CASHFREE,
    settlementId: required(row, 'settlement_id', text),
    type: required(row, 'transfer_type', oneOf(LINE_TYPES)),
    entityId: required(row, 'reference_id', text),
    amountPaise: required(row, 'amount', rupeesToPaise),
    feePaise: required(row, 'service_charge', rupeesToPaise),
    taxPaise: required(row, 'service_tax', rupeesToPaise),
    settledOn: required(row, 'settlement_date', parseSlashDate),
    utr: required(row, 'utr_no', text),
  };
  checkSign(line, ctx);
  return line;
}

/** A batch is paid as one bank transfer, so all its lines must share one UTR and date. */
export function checkSettlementBatches(rows: Array<WithSource<SettlementLineRow>>): RowIssue[] {
  const batches = new Map<string, WithSource<SettlementLineRow>>();
  const issues: RowIssue[] = [];
  for (const row of rows) {
    const first = batches.get(row.settlementId);
    if (!first) {
      batches.set(row.settlementId, row);
      continue;
    }
    if (first.utr !== row.utr || formatDate(first.settledOn as Date) !== formatDate(row.settledOn as Date)) {
      issues.push({
        line: row.sourceLine,
        message: `Batch ${row.settlementId} has a different UTR or date here than on line ${first.sourceLine}`,
      });
    }
  }
  return issues;
}
