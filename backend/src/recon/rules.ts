import { Gateway } from '../generated/prisma/enums.js';
import { formatDate, istDateOf } from '../common/time.js';
import type { OrderIn, Period, ReconInput, ReconRules } from './types.js';

export const DEFAULT_RULES: ReconRules = {
  settlementDays: { [Gateway.RAZORPAY]: 2, [Gateway.CASHFREE]: 1 },
  settlementGraceDays: 2,
  bankGraceDays: 1,
  codRemitDays: 10,
};

/** The IST calendar month "YYYY-MM" as a half-open range of instants. */
export function periodFor(label: string): Period {
  const match = /^(\d{4})-(\d{2})$/.exec(label);
  if (!match) throw new Error(`Period must look like 2026-11, got "${label}"`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) throw new Error(`Period must look like 2026-11, got "${label}"`);
  const next = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
  return {
    label,
    start: new Date(`${label}-01T00:00:00+05:30`),
    end: new Date(`${next}-01T00:00:00+05:30`),
  };
}

/** Months (IST) that have orders, most orders first. */
export function periodsWithOrders(orders: Pick<OrderIn, 'placedAt'>[]): Array<{ label: string; orders: number }> {
  const counts = new Map<string, number>();
  for (const order of orders) {
    const label = formatDate(istDateOf(order.placedAt)).slice(0, 7);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, orders: count }))
    .sort((a, b) => b.orders - a.orders || b.label.localeCompare(a.label));
}

/** The month the files are mostly about: the one with the most orders. */
export function inferPeriod(orders: Pick<OrderIn, 'placedAt'>[]): Period {
  const [busiest] = periodsWithOrders(orders);
  if (!busiest) throw new Error('No orders loaded, so there is no period to reconcile');
  return periodFor(busiest.label);
}

/** The last calendar day the money files cover. */
export function inferAsOf(input: Pick<ReconInput, 'bankTransactions' | 'settlementLines' | 'codRemittances'>): Date {
  let latest = 0;
  for (const t of input.bankTransactions) latest = Math.max(latest, t.postedOn.getTime());
  for (const l of input.settlementLines) latest = Math.max(latest, l.settledOn.getTime());
  for (const r of input.codRemittances) latest = Math.max(latest, r.remittedOn.getTime());
  if (latest === 0) throw new Error('No bank, settlement or remittance data loaded');
  return new Date(latest);
}
