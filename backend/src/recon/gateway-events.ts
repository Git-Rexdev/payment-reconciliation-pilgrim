import { Gateway } from '../generated/prisma/enums.js';
import { rupeesToPaise } from '../common/money.js';
import { parseIsoInstant } from '../common/time.js';
import type { GatewayEventIn } from './types.js';

/** The `data` object of a gateway webhook body. */
export interface WebhookData {
  gateway?: unknown;
  payment_id?: unknown;
  order_id?: unknown;
  amount?: unknown;
  refund_id?: unknown;
}

const GATEWAYS: Record<string, Gateway> = { razorpay: Gateway.RAZORPAY, cashfree: Gateway.CASHFREE };

const STATUSES = {
  'payment.captured': { kind: 'payment', status: 'CAPTURED' },
  'payment.failed': { kind: 'payment', status: 'FAILED' },
  'refund.processed': { kind: 'refund', status: 'PROCESSED' },
  'refund.failed': { kind: 'refund', status: 'FAILED' },
} as const;

export type EventType = keyof typeof STATUSES;
export const EVENT_TYPES = Object.keys(STATUSES) as EventType[];

function text(value: unknown, field: string): string {
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  throw new Error(`data.${field} is missing`);
}

/**
 * Turns one webhook (type, event time, data) into what the engine needs.
 * Throws with a readable message when the payload is unusable.
 */
export function toGatewayEvent(type: string, createdAt: string, data: WebhookData): GatewayEventIn {
  const mapping = STATUSES[type as EventType];
  if (!mapping) throw new Error(`Unknown event type "${type}"`);
  const gateway = GATEWAYS[text(data.gateway, 'gateway').toLowerCase()];
  if (!gateway) throw new Error(`Unknown gateway "${String(data.gateway)}"`);
  if (typeof data.amount !== 'number' && typeof data.amount !== 'string') throw new Error('data.amount is missing');

  const base = {
    gateway,
    paymentId: text(data.payment_id, 'payment_id'),
    orderId: text(data.order_id, 'order_id'),
    amountPaise: rupeesToPaise(String(data.amount)), // webhook amounts are rupees
    at: parseIsoInstant(createdAt),
  };
  if (mapping.kind === 'payment') return { kind: 'payment', status: mapping.status, ...base };
  return { kind: 'refund', status: mapping.status, refundId: text(data.refund_id, 'refund_id'), ...base };
}

/** A webhook request body: {id, type, created_at, data}. Only `id` is checked on arrival. */
export interface WebhookBody {
  id: string;
  type?: unknown;
  created_at?: unknown;
  data?: unknown;
}

/** The engine's view of a webhook body, as received or as stored. Throws like toGatewayEvent. */
export function eventFromBody(body: WebhookBody): GatewayEventIn {
  const data = typeof body.data === 'object' && body.data !== null ? (body.data as WebhookData) : {};
  return toGatewayEvent(String(body.type), String(body.created_at), data);
}
