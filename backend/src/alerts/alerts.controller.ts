import { Controller, Get, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { AlertsService } from './alerts.service.js';

const limitOf = (raw: string | undefined, fallback: number) => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? Math.min(n, 500) : fallback;
};

@Controller('alerts')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  /** Latest alerts with their delivery status, and whether Slack is set up. */
  @Get()
  list(@Query('limit') limit?: string) {
    return this.alerts.list(limitOf(limit, 50));
  }

  /** Queues a test message, to check the Slack webhook works. */
  @Post('test')
  test() {
    return this.alerts.sendTest();
  }

  /** Queues a failed or unsent alert again. */
  @Post(':id/retry')
  retry(@Param('id', ParseIntPipe) id: number) {
    return this.alerts.retry(id);
  }
}
