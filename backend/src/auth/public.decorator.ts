import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'isPublic';

/** Lets a route skip the API key check (health checks, signed webhooks). */
export const Public = () => SetMetadata(IS_PUBLIC, true);
