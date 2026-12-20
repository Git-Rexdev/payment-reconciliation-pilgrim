// Loads every CSV in a folder through the same import code the upload endpoint uses.
//   npm run seed -- ../02-payment-reconciliation/data
import { NestFactory } from '@nestjs/core';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AlertsService } from '../alerts/alerts.service.js';
import { AppModule } from '../app.module.js';
import { IngestService } from '../ingest/ingest.service.js';

const dir = process.argv[2];
if (!dir) {
  console.error('Usage: npm run seed -- <folder with CSV files>');
  process.exit(1);
}

const folder = resolve(dir);
const files = readdirSync(folder)
  .filter((name) => name.toLowerCase().endsWith('.csv'))
  .sort()
  .map((name) => ({ filename: name, content: readFileSync(join(folder, name)) }));

if (files.length === 0) {
  console.error(`No .csv files in ${folder}`);
  process.exit(1);
}

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
try {
  const summary = await app.get(IngestService).importFiles(files, 'seed');
  console.table(
    summary.files.map((f) => ({
      file: f.filename,
      kind: f.label ?? '(unrecognised)',
      status: f.status,
      imported: f.rowsImported,
      rejected: f.rowsRejected,
      warnings: f.warnings.length,
    })),
  );
  for (const f of summary.files) {
    for (const e of f.errors.slice(0, 5)) console.error(`${f.filename}:${e.line ?? '-'} ${e.message}`);
  }
  // Queued only: the running API server posts them to Slack within a minute.
  const queued = await app.get(AlertsService).checkExceptions();
  console.log(queued ? `Queued ${queued} Slack alert(s): the exception list changed.` : 'Exception list unchanged since the last alert.');
} finally {
  await app.close();
}
