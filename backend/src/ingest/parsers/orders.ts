import { Gateway, OrderPaymentMethod } from '../../generated/prisma/enums.js';
import { formatPaise, rupeesToPaise } from '../../common/money.js';
import { parseIsoInstant } from '../../common/time.js';
import type { CsvRow } from '../csv.js';
import { oneOf, optional, required, text, type RowContext } from './row-parser.js';
import type { OrderRow } from './rows.js';

const PAYMENT_METHODS = {
  prepaid: OrderPaymentMethod.PREPAID,
  cod: OrderPaymentMethod.COD,
  none: OrderPaymentMethod.NONE,
};

export const GATEWAYS = { razorpay: Gateway.RAZORPAY, cashfree: Gateway.CASHFREE };

export function parseOrder(row: CsvRow, ctx: RowContext): OrderRow {
  const subtotalPaise = required(row, 'subtotal', rupeesToPaise);
  const discountPaise = required(row, 'discount', rupeesToPaise);
  const shippingPaise = required(row, 'shipping', rupeesToPaise);
  const totalPaise = required(row, 'total', rupeesToPaise);
  const paymentMethod = required(row, 'payment_method', oneOf(PAYMENT_METHODS));
  const gateway = optional(row, 'gateway', oneOf(GATEWAYS));

  const computed = subtotalPaise - discountPaise + shippingPaise;
  if (computed !== totalPaise) {
    ctx.warn(
      `total ${formatPaise(totalPaise)} differs from subtotal − discount + shipping (${formatPaise(computed)})`,
      'total',
    );
  }
  if (paymentMethod === OrderPaymentMethod.PREPAID && !gateway) {
    ctx.warn('prepaid order has no gateway', 'gateway');
  }

  return {
    orderId: required(row, 'order_id', text),
    placedAt: required(row, 'created_at', parseIsoInstant),
    customerEmail: optional(row, 'customer_email', text),
    subtotalPaise,
    discountPaise,
    shippingPaise,
    totalPaise,
    paymentMethod,
    gateway,
    financialStatus: required(row, 'financial_status', (v) => v.trim().toLowerCase()),
    fulfillmentStatus: optional(row, 'fulfillment_status', (v) => v.trim().toLowerCase()),
    deliveryStatus: optional(row, 'delivery_status', (v) => v.trim().toLowerCase()),
    deliveredAt: optional(row, 'delivered_at', parseIsoInstant),
    tags: (row['tags'] ?? '')
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean),
  };
}
