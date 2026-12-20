import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { AlertsService } from './alerts/alerts.service.js';
import { AppModule } from './app.module.js';
import type { Env } from './config/env.js';

async function bootstrap() {
  // rawBody keeps the exact request bytes next to the parsed JSON. Webhook
  // signatures are an HMAC of those bytes, so re-serialised JSON won't do.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  app.enableCors({
    origin: config
      .get('CORS_ORIGINS', { infer: true })
      .split(',')
      .map((origin) => origin.trim()),
  });
  app.enableShutdownHooks();

  // No host: Node listens on every interface, IPv6 and IPv4 where it can, so
  // Caddy reaches it inside Docker and "localhost" (often ::1 first) is fast.
  // Binding 0.0.0.0 made each request to localhost wait ~2 s on Windows.
  await app.listen(config.get('PORT', { infer: true }));

  // Slack alerts: start the outbox sender and catch up on anything missed while down.
  app.get(AlertsService).start();
}
await bootstrap();
