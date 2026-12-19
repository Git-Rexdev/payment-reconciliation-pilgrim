import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import type { Env } from '../config/env.js';
import { IS_PUBLIC } from './public.decorator.js';

const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * Every route needs the API key unless marked @Public(). The key arrives as
 * "Authorization: Bearer <key>" or "X-API-Key: <key>". Comparing SHA-256
 * digests with timingSafeEqual keeps the check constant-time whatever the
 * length of the guess.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  private readonly expected: Buffer;

  constructor(
    private readonly reflector: Reflector,
    config: ConfigService<Env, true>,
  ) {
    this.expected = digest(config.get('API_KEY', { infer: true }));
  }

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const bearer = /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '')?.[1];
    const provided = bearer ?? request.headers['x-api-key'];
    if (typeof provided === 'string' && timingSafeEqual(digest(provided), this.expected)) {
      return true;
    }
    throw new UnauthorizedException('Missing or invalid API key');
  }
}
