// Reconciles a folder of exports (and webhook_events.jsonl if present) without a database.
//   npm run recon -- ../02-payment-reconciliation/data --out ../output/exceptions.csv [--period 2026-11]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { formatPaise } from '../common/money.js';
import { formatDate } from '../common/time.js';
import { reconcile } from '../recon/engine.js';
import { toExceptionsCsv } from '../recon/exceptions-csv.js';
import { loadInputFromFolder } from '../recon/load-files.js';
import { periodFor } from '../recon/rules.js';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, period: { type: 'string' } },
});
if (!positionals[0]) {
  console.error('Usage: npm run recon -- <data folder> [--out exceptions.csv] [--period YYYY-MM]');
  process.exit(1);
}

const input = loadInputFromFolder(resolve(positionals[0]));
const result = reconcile(input, values.period ? { period: periodFor(values.period) } : {});
const w = result.waterfall;

console.log(`\nPeriod ${result.period.label}, files up to ${formatDate(result.asOf)}\n`);
console.table({
  'Expected (order value)': formatPaise(w.expectedPaise),
  '+ Extra collected': formatPaise(w.extraCollectedPaise),
  '− Never collected': formatPaise(w.notCollectedPaise),
  '− Gateway fees + GST': formatPaise(w.feesPaise),
  '− Refunds': formatPaise(w.refundsPaise),
  '− Chargebacks': formatPaise(w.chargebacksPaise),
  '− Stuck (overdue)': formatPaise(w.stuckPaise),
  '− In transit': formatPaise(w.inTransitPaise),
  '= Received in bank': formatPaise(w.receivedPaise),
});
console.log(
  `Tie-out: ledger ${formatPaise(result.tieOut.receivedPerLedgerPaise)} vs bank ${formatPaise(result.tieOut.receivedPerBankPaise)} → ${result.tieOut.balanced ? 'balanced' : `OFF BY ${formatPaise(result.tieOut.differencePaise)}`}`,
);

const byType = new Map<string, { count: number; paise: number }>();
for (const e of result.exceptions) {
  const t = byType.get(e.type) ?? { count: 0, paise: 0 };
  byType.set(e.type, { count: t.count + 1, paise: t.paise + e.amountPaise });
}
console.table(Object.fromEntries([...byType].map(([type, t]) => [type, { count: t.count, amount: formatPaise(t.paise) }])));
console.log(`${result.exceptions.length} exceptions`, result.stats);

if (values.out) {
  const out = resolve(values.out);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, toExceptionsCsv(result.exceptions));
  console.log(`Wrote ${out}`);
}
