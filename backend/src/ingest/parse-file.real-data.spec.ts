import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { FileKind } from '../generated/prisma/enums.js';
import { parseFile } from './parse-file.js';

// The challenge data is kept out of git, so this runs only where it exists.
const DATA_DIR = resolve(import.meta.dirname, '../../../02-payment-reconciliation/data');

describe.skipIf(!existsSync(DATA_DIR))('parsing the November 2026 files', () => {
  const parsed = readdirSync(DATA_DIR)
    .filter((name) => name.endsWith('.csv'))
    .map((name) => parseFile(name, readFileSync(join(DATA_DIR, name))));
  const byKind = new Map(parsed.map((file) => [file.kind, file]));

  it('recognises every file by its columns', () => {
    const byName = (a: string, b: string) => a.localeCompare(b);
    expect(parsed.map((file) => String(file.kind)).sort(byName)).toEqual(Object.values(FileKind).sort(byName));
  });

  it('parses every row without rejecting any', () => {
    for (const file of parsed) {
      expect({ file: file.filename, errors: file.errors }).toEqual({ file: file.filename, errors: [] });
    }
  });

  it.each([
    [FileKind.STORE_ORDERS, 5000],
    [FileKind.RAZORPAY_PAYMENTS, 2506],
    [FileKind.CASHFREE_PAYMENTS, 1041],
    [FileKind.REFUNDS, 48],
    [FileKind.CHARGEBACKS, 6],
    [FileKind.RAZORPAY_SETTLEMENTS, 2409],
    [FileKind.CASHFREE_SETTLEMENTS, 994],
    [FileKind.COD_REMITTANCES, 1413],
    [FileKind.BANK_STATEMENT, 227],
  ])('%s has %i rows', (kind, count) => {
    expect(byKind.get(kind)?.data?.rows).toHaveLength(count);
  });

  it('raises no warnings on this month (totals add up, batches are consistent, balance is continuous)', () => {
    for (const file of parsed) {
      expect({ file: file.filename, warnings: file.warnings }).toEqual({ file: file.filename, warnings: [] });
    }
  });

  it('pulls transfer references out of bank narrations', () => {
    const bank = byKind.get(FileKind.BANK_STATEMENT)!.data!;
    const refs = bank.rows.map((row) => (row as { reference: string | null }).reference);
    expect(refs).toContain('UTR128753348080');
    expect(refs).toContain('XPR-REM-81364');
    // Salary, GST, ads and vendor lines carry no transfer reference.
    expect(refs.filter((ref) => ref === null).length).toBeGreaterThan(0);
  });
});
