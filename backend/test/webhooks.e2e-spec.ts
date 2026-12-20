import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import type { MockInstance } from 'vitest';
import { AlertsService } from './../src/alerts/alerts.service.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { sign } from './../src/webhooks/signature.js';

const SECRET = 'test-webhook-secret-0123'; // matches vitest.config.e2e.ts

// Shaped and serialised the way webhook_emitter.py sends it.
const captured = {
  id: 'evt_7_000000',
  type: 'payment.captured',
  created_at: '2026-11-01T00:02:18.564915+05:30',
  data: { gateway: 'razorpay', payment_id: 'pay_B7qtMcKir5gZvh', order_id: 'PG101533', amount: 799.2 },
};

describe('POST /webhooks/payments (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = {
    webhookEvent: { createMany: vi.fn(), updateMany: vi.fn() },
    webhookRejection: { create: vi.fn() },
    $disconnect: vi.fn(),
  };

  // Alert triggers: a new event or a rejection asks for a check later.
  let eventStored: MockInstance;
  let rejected: MockInstance;

  beforeEach(async () => {
    vi.resetAllMocks();
    prisma.webhookEvent.createMany.mockResolvedValue({ count: 1 });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true }); // as in main.ts
    await app.init();
    const alerts = app.get(AlertsService);
    eventStored = vi.spyOn(alerts, 'webhookEventStored');
    rejected = vi.spyOn(alerts, 'webhookRejected');
  });

  afterEach(() => app.close());

  const post = (event: object, options: { secret?: string; signature?: string | null; eventId?: string } = {}) => {
    const body = JSON.stringify(event);
    const req = request(app.getHttpServer())
      .post('/webhooks/payments')
      .set('Content-Type', 'application/json')
      .set('X-Event-Id', options.eventId ?? (event as { id: string }).id);
    const signature = options.signature === undefined ? sign(options.secret ?? SECRET, Buffer.from(body)) : options.signature;
    if (signature !== null) req.set('X-Signature', signature);
    return req.send(body);
  };

  it('stores a correctly signed event and answers 200 at once, with no API key', async () => {
    const res = await post(captured).expect(200);
    expect(res.body).toEqual({ status: 'accepted', eventId: 'evt_7_000000' });
    const [args] = prisma.webhookEvent.createMany.mock.calls[0]!;
    expect(args.skipDuplicates).toBe(true);
    expect(args.data[0]).toMatchObject({
      eventId: 'evt_7_000000',
      type: 'payment.captured',
      gateway: 'RAZORPAY',
      paymentId: 'pay_B7qtMcKir5gZvh',
      orderId: 'PG101533',
      amountPaise: 79920,
      occurredAt: new Date('2026-10-31T18:32:18.564Z'),
      error: null,
    });
    expect(eventStored).toHaveBeenCalledTimes(1); // check for new exceptions once things settle
  });

  it('acknowledges a repeat with 200 but only counts it', async () => {
    prisma.webhookEvent.createMany.mockResolvedValue({ count: 0 });
    const res = await post(captured).expect(200);
    expect(res.body).toEqual({ status: 'duplicate', eventId: 'evt_7_000000' });
    expect(prisma.webhookEvent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ deliveries: { increment: 1 } }) }),
    );
    expect(eventStored).not.toHaveBeenCalled(); // nothing new to look at
  });

  it('gives a repeat under a new id the same fingerprint, so it is caught too', async () => {
    await post(captured).expect(200);
    await post({ ...captured, id: 'evt_8_000000' }).expect(200);
    const [first, second] = prisma.webhookEvent.createMany.mock.calls.map(([args]) => args.data[0]);
    expect(second.fingerprint).toBe(first.fingerprint);
    expect(second.eventId).not.toBe(first.eventId);
  });

  it('turns away a forged event with 401 and stores nothing from it', async () => {
    const forged = { ...captured, id: 'evt_forged_000001', data: { ...captured.data, payment_id: 'pay_FORGED000000001', amount: 99999.0 } };
    await post(forged, { secret: `${SECRET}x` }).expect(401);
    expect(prisma.webhookEvent.createMany).not.toHaveBeenCalled();
    expect(prisma.webhookRejection.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ reason: 'bad_signature', claimedEventId: 'evt_forged_000001' }),
    });
    expect(rejected).toHaveBeenCalledTimes(1); // reported to Slack
    expect(eventStored).not.toHaveBeenCalled();
  });

  it('turns away an unsigned or malformed request with 401', async () => {
    await post(captured, { signature: null }).expect(401);
    await post(captured, { signature: 'not-a-signature' }).expect(401);
    expect(prisma.webhookEvent.createMany).not.toHaveBeenCalled();
  });

  it('rejects a signed body whose X-Event-Id header says something else (the header is not signed)', async () => {
    await post(captured, { eventId: 'evt_other' }).expect(400);
    expect(prisma.webhookEvent.createMany).not.toHaveBeenCalled();
  });

  it('keeps a genuine event it cannot use, flagged, and still says 200 so it is not retried forever', async () => {
    const res = await post({ ...captured, id: 'evt_new', type: 'payment.authorized' }).expect(200);
    expect(res.body).toMatchObject({ status: 'accepted', warning: 'Unknown event type "payment.authorized"' });
    expect(prisma.webhookEvent.createMany.mock.calls[0]![0].data[0]).toMatchObject({ error: 'Unknown event type "payment.authorized"', gateway: null });
  });

  it('wants JSON', async () => {
    await request(app.getHttpServer()).post('/webhooks/payments').set('Content-Type', 'text/plain').send('hello').expect(415);
  });

  it('keeps the read endpoints behind the API key', async () => {
    await request(app.getHttpServer()).get('/webhooks/summary').expect(401);
    await request(app.getHttpServer()).get('/webhooks/events').expect(401);
  });
});
