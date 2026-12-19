import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

const API_KEY = 'test-key-0123456789abcdef0123'; // matches vitest.config.e2e.ts

describe('API (e2e)', () => {
  let app: INestApplication<App>;
  const prisma = { $queryRaw: vi.fn(), $disconnect: vi.fn() };

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  describe('GET /health (public)', () => {
    it('returns 200 when the database is up', () => {
      prisma.$queryRaw.mockResolvedValueOnce([{ '?column?': 1 }]);
      return request(app.getHttpServer())
        .get('/health')
        .expect(200)
        .expect((res) => expect(res.body).toMatchObject({ status: 'ok', db: 'up' }));
    });

    it('returns 503 when the database is down', () => {
      prisma.$queryRaw.mockRejectedValueOnce(new Error('ECONNREFUSED'));
      return request(app.getHttpServer())
        .get('/health')
        .expect(503)
        .expect((res) => expect(res.body).toMatchObject({ db: 'down' }));
    });
  });

  describe('API key', () => {
    it('rejects a request without a key', () => {
      return request(app.getHttpServer()).get('/imports/summary').expect(401);
    });

    it('rejects a wrong key', () => {
      return request(app.getHttpServer()).get('/imports/summary').set('Authorization', 'Bearer nope').expect(401);
    });

    it('accepts the key as a bearer token or X-API-Key', async () => {
      // No files attached, so the request gets past the guard and fails validation.
      await request(app.getHttpServer()).post('/imports').set('Authorization', `Bearer ${API_KEY}`).expect(400);
      await request(app.getHttpServer()).post('/imports').set('X-API-Key', API_KEY).expect(400);
    });
  });
});
