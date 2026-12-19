import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// DATABASE_URL is read with process.env (not env()) so `prisma generate`
// works without a database, e.g. during the Docker image build.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env['DATABASE_URL'],
  },
});
