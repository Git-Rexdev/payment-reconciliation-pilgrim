import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import type { PrismaService } from '../prisma/prisma.service.js';

function controllerWith(queryRaw: ReturnType<typeof vi.fn>) {
  const prisma = { $queryRaw: queryRaw } as unknown as PrismaService;
  return new HealthController(prisma);
}

describe('HealthController', () => {
  it('reports ok when the database answers', async () => {
    const controller = controllerWith(vi.fn().mockResolvedValue([{ '?column?': 1 }]));
    await expect(controller.check()).resolves.toMatchObject({ status: 'ok', db: 'up' });
  });

  it('returns 503 when the database is unreachable', async () => {
    const controller = controllerWith(vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    await expect(controller.check()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
