import { paiseToRupeeString } from '../common/money.js';
import type { ReconException } from './issues.js';

export const EXCEPTIONS_CSV_HEADER = 'issue_type,order_id,payment_id,amount,explanation';

function cell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * The CSV is plain ASCII so any reader opens it cleanly, whatever its default
 * encoding: the rupee sign in explanations becomes "Rs ".
 */
function ascii(text: string): string {
  return text.replace(/₹/g, 'Rs ').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');
}

/** exceptions.csv in the exact format the brief asks for, most urgent first. */
export function toExceptionsCsv(exceptions: ReconException[]): string {
  const rows = exceptions.map((e) =>
    [e.type, e.orderId ?? '', e.reference ?? '', paiseToRupeeString(e.amountPaise), ascii(e.explanation)].map(cell).join(','),
  );
  return [EXCEPTIONS_CSV_HEADER, ...rows].join('\n') + '\n';
}
