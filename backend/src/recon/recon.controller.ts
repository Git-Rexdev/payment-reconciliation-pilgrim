import { Controller, Get, Header, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { toExceptionsCsv } from './exceptions-csv.js';
import { OrderTrailService } from './order-trail.service.js';
import { ReconService, summarise } from './recon.service.js';

@Controller('recon')
export class ReconController {
  constructor(
    private readonly recon: ReconService,
    private readonly orders: OrderTrailService,
  ) {}

  /** Months that have orders, newest first. */
  @Get('periods')
  periods() {
    return this.recon.periods();
  }

  /** Totals, tie-out and exception counts for a month (?period=2026-11; defaults to the busiest month). */
  @Get('summary')
  async summary(@Query('period') period?: string) {
    return summarise(await this.recon.run(period));
  }

  /** The prioritised exception list, optionally filtered by type, severity or a search term. */
  @Get('exceptions')
  exceptions(
    @Query('period') period?: string,
    @Query('type') type?: string,
    @Query('severity') severity?: string,
    @Query('q') search?: string,
  ) {
    return this.recon.exceptions(period, { type, severity, search });
  }

  /** exceptions.csv in the brief's exact format. */
  @Get('exceptions.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  async exceptionsCsv(@Res({ passthrough: true }) res: Response, @Query('period') period?: string) {
    const result = await this.recon.run(period);
    res.setHeader('Content-Disposition', `attachment; filename="exceptions-${result.period.label}.csv"`);
    return toExceptionsCsv(result.exceptions);
  }

  /** Everything about one order, with the file and line each record came from, and its exceptions. */
  @Get('orders/:orderId')
  order(@Param('orderId') orderId: string) {
    return this.orders.trail(orderId);
  }
}
