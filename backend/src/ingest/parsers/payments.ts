import { Gateway, PaymentStatus } from '../../generated/prisma/enums.js';
import { parsePaise, rupeesToPaise } from '../../common/money.js';
import { parseIstDayFirstDateTime, parseUnixSeconds } from '../../common/time.js';
import type { CsvRow } from '../csv.js';
import { FieldError, oneOf, optional, required, text } from './row-parser.js';
import type { PaymentRow } from './rows.js';

function requireInr(row: CsvRow, column: string): void {
  const currency = (row[column] ?? '').trim().toUpperCase();
  if (currency && currency !== 'INR') {
    throw new FieldError(column, `is ${currency}; only INR payments can be reconciled`);
  }
}

/** Razorpay: amounts in paise, created_at in Unix seconds (UTC). */
export function parseRazorpayPayment(row: CsvRow): PaymentRow {
  requireInr(row, 'currency');
  return {
    gateway: Gateway.RAZORPAY,
    paymentId: required(row, 'id', text),
    orderRef: required(row, 'order_receipt', text),
    amountPaise: required(row, 'amount', parsePaise),
    status: required(
      row,
      'status',
      oneOf({ captured: PaymentStatus.CAPTURED, failed: PaymentStatus.FAILED }),
    ),
    method: optional(row, 'method', text),
    feePaise: required(row, 'fee', parsePaise),
    taxPaise: required(row, 'tax', parsePaise),
    attemptedAt: required(row, 'created_at', parseUnixSeconds),
  };
}

/** Cashfree: amounts in rupees, payment_time as DD-MM-YYYY HH:MM:SS in IST. */
export function parseCashfreePayment(row: CsvRow): PaymentRow {
  requireInr(row, 'payment_currency');
  return {
    gateway: Gateway.CASHFREE,
    paymentId: required(row, 'cf_payment_id', text),
    orderRef: required(row, 'order_id', text),
    amountPaise: required(row, 'payment_amount', rupeesToPaise),
    // Anything other than SUCCESS means no money was taken.
    status: required(
      row,
      'payment_status',
      oneOf({
        success: PaymentStatus.CAPTURED,
        failed: PaymentStatus.FAILED,
        user_dropped: PaymentStatus.FAILED,
        cancelled: PaymentStatus.FAILED,
      }),
    ),
    method: optional(row, 'payment_group', text),
    feePaise: required(row, 'service_charge', rupeesToPaise),
    taxPaise: required(row, 'service_tax', rupeesToPaise),
    attemptedAt: required(row, 'payment_time', parseIstDayFirstDateTime),
  };
}
