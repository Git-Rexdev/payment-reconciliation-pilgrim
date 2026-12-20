import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { AlertsService } from '../alerts/alerts.service.js';
import type { Env } from '../config/env.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { eventFromBody, type WebhookBody } from '../recon/gateway-events.js';
import type { GatewayEventIn } from '../recon/types.js';
import { outOfOrderCount } from './out-of-order.js';
import { signatureProblem } from './signature.js';

export interface IncomingWebhook {
  /** The exact bytes received. The signature is over these, not over parsed JSON. */
  rawBody: Buffer | undefined;
  signature: string | undefined;
  eventIdHeader: string | undefined;
}

export interface ReceiveResult {
  status: 'accepted' | 'duplicate';
  eventId: string;
  /** Set when the event is genuine but can't be used (unknown type, missing field). */
  warning?: string;
}

type RejectionReason = 'not_json' | 'missing_signature' | 'malformed_signature' | 'bad_signature' | 'invalid_body' | 'event_id_mismatch';

const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

/** JSON with object keys sorted, so the same content always hashes the same. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => [key, canonical(item)]),
  );
}

/** The same event whatever id it arrives under: type, time and data. */
export function fingerprintOf(body: WebhookBody): string {
  return sha256(JSON.stringify(canonical([body.type ?? null, body.created_at ?? null, body.data ?? null])));
}

function parseBody(rawBody: Buffer): WebhookBody | null {
  try {
    const body: unknown = JSON.parse(rawBody.toString('utf8'));
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
    const { id } = body as { id?: unknown };
    return typeof id === 'string' && id.trim() !== '' && id.length <= 200 ? (body as WebhookBody) : null;
  } catch {
    return null;
  }
}

/**
 * Receives gateway webhooks. The order matters:
 *   1. check the signature over the raw bytes; until then nothing in the
 *      request is trusted (a forged event gets 401 and is only logged);
 *   2. parse those same bytes;
 *   3. store the event once. A repeat (same id, or same content under a new
 *      id) is acknowledged with 200 and only counted, so the gateway stops
 *      retrying and nothing is applied twice.
 * Nothing is computed here, so the gateway gets its 2xx straight away.
 * What the events mean is worked out by the reconciliation engine from the
 * whole set, in the order they happened rather than the order they arrived.
 */
@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);
  private readonly secret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly alerts: AlertsService,
    config: ConfigService<Env, true>,
  ) {
    this.secret = config.get('WEBHOOK_SECRET', { infer: true });
  }

  async receive({ rawBody, signature, eventIdHeader }: IncomingWebhook): Promise<ReceiveResult> {
    // No raw body means it wasn't sent as JSON (express only keeps it for JSON).
    if (!rawBody) {
      await this.reject('not_json', undefined, eventIdHeader);
      throw new UnsupportedMediaTypeException('Send the event as application/json');
    }

    const problem = signatureProblem(this.secret, rawBody, signature);
    if (problem) {
      await this.reject(problem, rawBody, eventIdHeader);
      throw new UnauthorizedException('Webhook signature is missing or wrong');
    }

    // Genuine from here on. Parse the bytes that were signed.
    const body = parseBody(rawBody);
    if (!body) {
      await this.reject('invalid_body', rawBody, eventIdHeader);
      throw new BadRequestException('Body must be a JSON object with an "id"');
    }
    // The header isn't covered by the signature; the body's id is.
    if (eventIdHeader !== undefined && eventIdHeader !== body.id) {
      await this.reject('event_id_mismatch', rawBody, eventIdHeader);
      throw new BadRequestException('X-Event-Id does not match the id in the body');
    }

    let event: GatewayEventIn | null = null;
    let error: string | null = null;
    try {
      event = eventFromBody(body);
    } catch (err) {
      error = (err as Error).message;
      this.logger.warn(`Webhook ${body.id} is genuine but unusable: ${error}`);
    }

    const fingerprint = fingerprintOf(body);
    // ON CONFLICT DO NOTHING on either unique key: safe if two copies arrive at once.
    const { count } = await this.prisma.webhookEvent.createMany({
      data: [
        {
          eventId: body.id,
          fingerprint,
          type: typeof body.type === 'string' ? body.type.slice(0, 100) : 'unknown',
          occurredAt: event?.at ?? null,
          gateway: event?.gateway ?? null,
          paymentId: event?.paymentId ?? null,
          orderId: event?.orderId ?? null,
          refundId: event?.kind === 'refund' ? event.refundId : null,
          amountPaise: event?.amountPaise ?? null,
          error,
          payload: body as unknown as Prisma.InputJsonValue,
        },
      ],
      skipDuplicates: true,
    });

    if (count === 0) {
      // Seen before. Keep the first copy; just count the delivery.
      await this.prisma.webhookEvent.updateMany({
        where: { OR: [{ eventId: body.id }, { fingerprint }] },
        data: { deliveries: { increment: 1 }, lastReceivedAt: new Date() },
      });
      return { status: 'duplicate', eventId: body.id };
    }
    // New information: look for new exceptions once the burst settles.
    if (!error) this.alerts.webhookEventStored();
    return error ? { status: 'accepted', eventId: body.id, warning: error } : { status: 'accepted', eventId: body.id };
  }

  /** Counts for the dashboard: what arrived, how much was repeated or late, what was turned away. */
  async summary() {
    const [totals, byType, unusable, rejections, arrivals] = await Promise.all([
      this.prisma.webhookEvent.aggregate({
        _count: { _all: true },
        _sum: { deliveries: true },
        _min: { occurredAt: true },
        _max: { occurredAt: true, lastReceivedAt: true },
      }),
      this.prisma.webhookEvent.groupBy({ by: ['type'], _count: { _all: true }, orderBy: { type: 'asc' } }),
      this.prisma.webhookEvent.count({ where: { error: { not: null } } }),
      this.prisma.webhookRejection.groupBy({ by: ['reason'], _count: { _all: true }, orderBy: { reason: 'asc' } }),
      // Event times in arrival order (ids follow the arrival of each event's first copy).
      this.prisma.webhookEvent.findMany({
        where: { occurredAt: { not: null } },
        select: { occurredAt: true },
        orderBy: { id: 'asc' },
      }),
    ]);
    const events = totals._count._all;
    const deliveries = totals._sum.deliveries ?? 0;
    return {
      events,
      deliveries,
      duplicateDeliveries: deliveries - events,
      arrivedOutOfOrder: outOfOrderCount(arrivals.map((a) => a.occurredAt!.getTime())),
      unusable,
      byType: byType.map((t) => ({ type: t.type, count: t._count._all })),
      rejected: {
        total: rejections.reduce((sum, r) => sum + r._count._all, 0),
        byReason: rejections.map((r) => ({ reason: r.reason, count: r._count._all })),
      },
      firstEventAt: totals._min.occurredAt,
      lastEventAt: totals._max.occurredAt,
      lastReceivedAt: totals._max.lastReceivedAt,
    };
  }

  /** Latest events first. `q` matches an order, payment, refund or event id. */
  events(options: { limit: number; q?: string; type?: string }) {
    const q = options.q?.trim();
    return this.prisma.webhookEvent.findMany({
      where: {
        ...(options.type ? { type: options.type } : {}),
        ...(q ? { OR: [{ orderId: q }, { paymentId: q }, { refundId: q }, { eventId: q }] } : {}),
      },
      orderBy: { id: 'desc' },
      take: options.limit,
      omit: { payload: true, fingerprint: true },
    });
  }

  rejections(limit: number) {
    return this.prisma.webhookRejection.findMany({ orderBy: { id: 'desc' }, take: limit });
  }

  private async reject(reason: RejectionReason, rawBody: Buffer | undefined, claimedEventId: string | undefined) {
    this.logger.warn(`Rejected webhook ${claimedEventId ?? '(no id)'}: ${reason}`);
    await this.prisma.webhookRejection.create({
      data: {
        reason,
        claimedEventId: claimedEventId?.slice(0, 200) ?? null,
        bodySha256: rawBody ? sha256(rawBody) : null,
        bodyBytes: rawBody?.length ?? 0,
      },
    });
    this.alerts.webhookRejected();
  }
}
