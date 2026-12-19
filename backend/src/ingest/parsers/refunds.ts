import { DisputeStatus, RefundStatus } from '../../generated/prisma/enums.js';
import { rupeesToPaise } from '../../common/money.js';
import { parseIsoDate, parseIsoInstant } from '../../common/time.js';
import type { CsvRow } from '../csv.js';
import { GATEWAYS } from './orders.js';
import { oneOf, optional, required, text } from './row-parser.js';
import type { DisputeRow, RefundRow } from './rows.js';

export function parseRefund(row: CsvRow): RefundRow {
  return {
    refundId: required(row, 'refund_id', text),
    gateway: required(row, 'gateway', oneOf(GATEWAYS)),
    orderId: required(row, 'order_id', text),
    paymentId: required(row, 'payment_id', text),
    amountPaise: required(row, 'amount', rupeesToPaise),
    status: required(
      row,
      'status',
      oneOf({ processed: RefundStatus.PROCESSED, failed: RefundStatus.FAILED }),
    ),
    createdAt: required(row, 'created_at', parseIsoInstant),
  };
}

export function parseDispute(row: CsvRow): DisputeRow {
  return {
    disputeId: required(row, 'dispute_id', text),
    gateway: required(row, 'gateway', oneOf(GATEWAYS)),
    paymentId: required(row, 'payment_id', text),
    amountPaise: required(row, 'amount', rupeesToPaise),
    reason: optional(row, 'reason', text),
    status: required(
      row,
      'status',
      oneOf({ open: DisputeStatus.OPEN, won: DisputeStatus.WON, lost: DisputeStatus.LOST }),
    ),
    openedOn: required(row, 'opened_at', parseIsoDate),
  };
}
