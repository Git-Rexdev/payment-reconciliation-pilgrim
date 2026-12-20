import { Module } from '@nestjs/common';
import { ReconModule } from '../recon/recon.module.js';
import { AlertSender } from './alert-sender.service.js';
import { AlertsController } from './alerts.controller.js';
import { AlertsService } from './alerts.service.js';
import { SlackClient } from './slack.client.js';

@Module({
  imports: [ReconModule],
  controllers: [AlertsController],
  providers: [AlertsService, AlertSender, SlackClient],
  exports: [AlertsService],
})
export class AlertsModule {}
