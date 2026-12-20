import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

const API_KEY = 'test-key-0123456789abcdef0123'; // matches vitest.config.e2e.ts

// SLACK_WEBHOOK_URL isn't set in the e2e environment, so this is the
// "recorded but not sent" mode. Delivery and retries are covered by unit tests
// of the Slack client and by the manual run described in BUILD_LOG.md.
describe('Alerts API (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = {
    alert: { create: vi.fn(), findMany: vi.fn(), groupBy: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
    $disconnect: vi.fn(),
  };
  const api = () => request(app.getHttpServer());

  beforeEach(async () => {
    vi.resetAllMocks();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(() => app.close());

  it('is behind the API key', async () => {
    await api().get('/alerts').expect(401);
    await api().post('/alerts/test').expect(401);
  });

  it('lists alerts and says whether Slack is set up', async () => {
    prisma.alert.findMany.mockResolvedValue([{ id: 1, kind: 'TEST', status: 'SKIPPED' }]);
    prisma.alert.groupBy.mockResolvedValue([{ status: 'SKIPPED', _count: { _all: 1 } }]);
    const res = await api().get('/alerts?limit=5').set('X-API-Key', API_KEY).expect(200);
    expect(res.body).toEqual({
      slackConfigured: false,
      byStatus: [{ status: 'SKIPPED', count: 1 }],
      alerts: [{ id: 1, kind: 'TEST', status: 'SKIPPED' }],
    });
    expect(prisma.alert.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 5, omit: { message: true } }));
  });

  it('records a test alert as not sent when Slack isn’t set up', async () => {
    prisma.alert.create.mockImplementation(({ data }) => Promise.resolve({ id: 7, ...data }));
    const res = await api().post('/alerts/test').set('X-API-Key', API_KEY).expect(201);
    expect(res.body).toMatchObject({ id: 7, kind: 'TEST', status: 'SKIPPED', lastError: 'Not sent: SLACK_WEBHOOK_URL is not set' });
    expect(prisma.alert.create.mock.calls[0]![0].data.message.text).toContain('Slack alerts are working');
  });

  it('won’t retry while Slack isn’t set up', async () => {
    const res = await api().post('/alerts/7/retry').set('X-API-Key', API_KEY).expect(400);
    expect(res.body.message).toContain('SLACK_WEBHOOK_URL');
    expect(prisma.alert.updateMany).not.toHaveBeenCalled();
  });
});
