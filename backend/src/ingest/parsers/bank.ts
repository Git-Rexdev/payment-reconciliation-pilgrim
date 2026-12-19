import { createHash } from 'node:crypto';
import { formatPaise, rupeesToPaise } from '../../common/money.js';
import { formatDate, parseBankDate } from '../../common/time.js';
import type { CsvRow } from '../csv.js';
import { FieldError, optional, required, type RowIssue, type WithSource } from './row-parser.js';
import type { BankTransactionRow } from './rows.js';

// Narrations look like NEFT/UTR128753348080/CASHFREE PAYMENTS INDIA or
// IMPS/XPR-REM-81364/XPRESSBEES COD REMIT. The middle part is the transfer
// reference when it looks like one (no spaces); lines such as
// NEFT/SALARY BATCH have none.
const REFERENCE = /^[A-Za-z0-9-]+$/;

export function parseBankTransaction(row: CsvRow): BankTransactionRow {
  const postedOn = required(row, 'date', parseBankDate);
  const narration = required(row, 'narration', (v) => v.trim());
  const creditPaise = optional(row, 'credit', rupeesToPaise);
  const debitPaise = optional(row, 'debit', rupeesToPaise);
  const balancePaise = required(row, 'balance', rupeesToPaise);
  if (creditPaise === null && debitPaise === null) {
    throw new FieldError('credit', 'and debit are both empty');
  }

  const parts = narration.split('/').map((part) => part.trim());
  const reference = parts.length >= 3 && REFERENCE.test(parts[1]) ? parts[1] : null;

  return {
    fingerprint: createHash('sha256')
      .update([formatDate(postedOn), narration, creditPaise ?? '', debitPaise ?? '', balancePaise].join('|'))
      .digest('hex'),
    postedOn,
    narration,
    creditPaise: creditPaise ?? 0,
    debitPaise: debitPaise ?? 0,
    balancePaise: BigInt(balancePaise),
    channel: parts.length > 1 ? parts[0].toUpperCase() : null,
    reference,
    counterparty: parts.length > 1 ? parts[parts.length - 1] : null,
  };
}

/**
 * Each line's balance should equal the previous balance plus credit minus
 * debit. A break means lines are missing from the statement, which would hide
 * money that did or didn't arrive.
 */
export function checkBalanceContinuity(rows: Array<WithSource<BankTransactionRow>>): RowIssue[] {
  const issues: RowIssue[] = [];
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1];
    const row = rows[i];
    const expected = BigInt(prev.balancePaise) + BigInt(row.creditPaise ?? 0) - BigInt(row.debitPaise ?? 0);
    const actual = BigInt(row.balancePaise);
    if (expected !== actual) {
      issues.push({
        line: row.sourceLine,
        column: 'balance',
        message: `Balance doesn't follow from line ${prev.sourceLine} (off by ${formatPaise(Number(actual - expected))}); lines may be missing from the statement`,
      });
    }
  }
  return issues;
}
