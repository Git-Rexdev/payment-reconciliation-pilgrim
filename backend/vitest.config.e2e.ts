import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Env validation runs at import time; the database itself is mocked.
    env: {
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
      API_KEY: 'test-key-0123456789abcdef0123',
      WEBHOOK_SECRET: 'test-webhook-secret-0123',
      // Empty means unset, whatever a local env file says: alerts are recorded, not sent.
      SLACK_WEBHOOK_URL: '',
      DASHBOARD_URL: '',
    },
  },
});
