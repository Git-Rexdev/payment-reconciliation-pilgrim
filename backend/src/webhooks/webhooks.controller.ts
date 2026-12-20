import { Controller, Get, Headers, HttpCode, Post, Query, Req, type RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../auth/public.decorator.js';
import { EVENT_TYPES } from '../recon/gateway-events.js';
import { WebhooksService, type ReceiveResult } from './webhooks.service.js';

const limitOf = (raw: string | undefined, fallback: number) => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 500) : fallback;
};

@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  /**
   * Where the gateway sends events. No API key: the HMAC signature in
   * X-Signature is the proof of origin. 200 for new and repeated events,
   * 401 for a bad signature, 400 for a signed body we can't read.
   */
  @Public()
  @Post('payments')
  @HttpCode(200)
  receive(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-signature') signature: string | undefined,
    @Headers('x-event-id') eventIdHeader: string | undefined,
  ): Promise<ReceiveResult> {
    return this.webhooks.receive({ rawBody: req.rawBody, signature, eventIdHeader });
  }

  /** Counts: events stored, repeated deliveries, late arrivals, rejected requests. */
  @Get('summary')
  summary() {
    return this.webhooks.summary();
  }

  /** Latest events. ?q= an order, payment, refund or event id; ?type= payment.captured etc. */
  @Get('events')
  events(@Query('limit') limit?: string, @Query('q') q?: string, @Query('type') type?: string) {
    const knownType = type && (EVENT_TYPES as string[]).includes(type) ? type : undefined;
    return this.webhooks.events({ limit: limitOf(limit, 50), q, type: knownType });
  }

  /** Latest rejected requests (forged or malformed). */
  @Get('rejections')
  rejections(@Query('limit') limit?: string) {
    return this.webhooks.rejections(limitOf(limit, 50));
  }
}
