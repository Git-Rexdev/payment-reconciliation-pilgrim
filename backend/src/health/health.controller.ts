import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '../auth/public.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface HealthStatus {
  status: 'ok';
  db: 'up';
  time: string;
}

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  // 200 when the database answers, 503 when it doesn't, so Docker and
  // uptime checks can tell "API up but DB down" from "all good".
  @Public()
  @Get()
  async check(): Promise<HealthStatus> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException({
        status: 'degraded',
        db: 'down',
        time: new Date().toISOString(),
      });
    }
    return { status: 'ok', db: 'up', time: new Date().toISOString() };
  }
}
