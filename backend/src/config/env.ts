import { z } from 'zod';

// Every setting the API reads, checked once at startup so a missing or
// malformed secret fails the boot instead of a request at 2 a.m.
const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  // Comma-separated list of frontend origins allowed to call the API.
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  // Shared key for the dashboard and scripts. Long and random: openssl rand -hex 24
  API_KEY: z.string().min(24, 'must be at least 24 characters (try: openssl rand -hex 24)'),
  // Shared with the payment gateway, which signs every webhook body with it (HMAC-SHA256).
  WEBHOOK_SECRET: z.string().min(16, 'must be at least 16 characters (try: openssl rand -hex 24)'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return result.data;
}
