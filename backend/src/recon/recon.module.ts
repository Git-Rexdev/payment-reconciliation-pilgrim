import { Module } from '@nestjs/common';
import { ReconController } from './recon.controller.js';
import { ReconService } from './recon.service.js';

@Module({
  controllers: [ReconController],
  providers: [ReconService],
  exports: [ReconService],
})
export class ReconModule {}
