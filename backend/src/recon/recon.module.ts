import { Module } from '@nestjs/common';
import { ReconController } from './recon.controller.js';
import { OrderTrailService } from './order-trail.service.js';
import { ReconService } from './recon.service.js';

@Module({
  controllers: [ReconController],
  providers: [ReconService, OrderTrailService],
  exports: [ReconService],
})
export class ReconModule {}
