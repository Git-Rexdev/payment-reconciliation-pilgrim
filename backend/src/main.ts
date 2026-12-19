import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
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

  // 0.0.0.0 so the API is reachable from Caddy inside the Docker network.
  await app.listen(config.get('PORT', { infer: true }), '0.0.0.0');
}
await bootstrap();
