import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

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

  it('GET /health returns 200 when the database is up', () => {
    prisma.$queryRaw.mockResolvedValueOnce([{ '?column?': 1 }]);
    return request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect((res) => expect(res.body).toMatchObject({ status: 'ok', db: 'up' }));
  });

  it('GET /health returns 503 when the database is down', () => {
    prisma.$queryRaw.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    return request(app.getHttpServer())
      .get('/health')
      .expect(503)
      .expect((res) => expect(res.body).toMatchObject({ db: 'down' }));
  });

  afterEach(async () => {
    await app.close();
  });
});
