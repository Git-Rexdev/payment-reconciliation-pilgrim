// All money is held as integer paise. Floats can't represent 0.1 exactly, and
// totals have to tie out to the rupee, so rupee strings are converted by
// splitting on the decimal point, never by multiplying a float by 100.

const RUPEES = /^(-)?(\d{1,15})(?:\.(\d{1,2}))?$/;
const PAISE = /^-?\d{1,17}$/;

/** "1,234.5" → 123450. Accepts thousands separators and up to 2 decimals. */
export function rupeesToPaise(value: string): number {
  const cleaned = value.trim().replace(/,/g, '');
  const match = RUPEES.exec(cleaned);
  if (!match) throw new Error(`"${value}" is not a rupee amount`);
  const [, minus, whole, fraction = ''] = match;
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return minus ? -paise : paise;
}

/** "49900" → 49900. For files that already report amounts in paise. */
export function parsePaise(value: string): number {
  const cleaned = value.trim();
  if (!PAISE.test(cleaned)) throw new Error(`"${value}" is not a whole number of paise`);
  const paise = Number(cleaned);
  if (!Number.isSafeInteger(paise)) throw new Error(`"${value}" is too large`);
  return paise;
}

const INR = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
});

/** 123450 → "₹1,234.50" */
export function formatPaise(paise: number): string {
  return INR.format(paise / 100);
}

/** 123450 → "1234.50" (for CSV export: plain number, no symbol or grouping). */
export function paiseToRupeeString(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
