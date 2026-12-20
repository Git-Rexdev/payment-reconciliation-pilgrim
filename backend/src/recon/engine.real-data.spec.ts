import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { reconcile } from './engine.js';
import { toExceptionsCsv } from './exceptions-csv.js';
import { loadInputFromFolder } from './load-files.js';

// The challenge data is kept out of git, so this runs only where it exists.
const DATA_DIR = resolve(import.meta.dirname, '../../../02-payment-reconciliation/data');

describe.skipIf(!existsSync(DATA_DIR))('reconciling November 2026', () => {
  const input = loadInputFromFolder(DATA_DIR);
  const result = reconcile(input);
  const count = (r: typeof result) =>
    r.exceptions.reduce<Record<string, number>>((acc, e) => ({ ...acc, [e.type]: (acc[e.type] ?? 0) + 1 }), {});

  it('picks November and the last file date', () => {
    expect(result.period.label).toBe('2026-11');
    expect(result.asOf.toISOString().slice(0, 10)).toBe('2026-12-09');
  });

  it('ties out to the paisa against the bank', () => {
    expect(result.tieOut).toEqual({
      receivedPerLedgerPaise: 508472013,
      receivedPerBankPaise: 508472013,
      differencePaise: 0,
      balanced: true,
    });
  });

  it('accounts for every rupee', () => {
    expect(result.waterfall).toEqual({
      expectedPaise: 548052105,
      extraCollectedPaise: 1279790,
      notCollectedPaise: 475985,
      feesPaise: 8568556,
      refundsPaise: 3223423,
      chargebacksPaise: 342100,
      stuckPaise: 9717083,
      inTransitPaise: 18532735,
      receivedPaise: 508472013,
    });
  });

  it('finds each kind of problem planted in the data', () => {
    expect(count(result)).toEqual({
      SETTLEMENT_NOT_IN_BANK: 1,
      SETTLEMENT_BANK_MISMATCH: 1,
      CAPTURED_NOT_SETTLED: 7,
      ORDER_PAID_PAYMENT_FAILED: 5,
      DUPLICATE_PAYMENT: 4, // 4 more duplicates were already refunded
      REFUND_FAILED: 4,
      COD_REMITTANCE_OVERDUE: 10, // 163 more are still inside the 10-day window
      COD_SHORT_REMITTANCE: 5,
      AMOUNT_MISMATCH: 5,
      PAYMENT_WITHOUT_ORDER: 6, // the 9 December payments in the UTC export are left out, not flagged
      CHARGEBACK_LOST: 4,
      DISPUTE_OPEN: 1,
    });
  });

  it('puts the biggest, most urgent problem first', () => {
    expect(result.exceptions[0]).toMatchObject({ type: 'SETTLEMENT_NOT_IN_BANK', reference: 'setl_t7rhN3EfRde7', amountPaise: 7972043 });
  });

  it('needs the webhooks: without them, 22 early-1-November payments look missing', () => {
    const withoutWebhooks = reconcile({ ...input, gatewayEvents: [] });
    const counts = count(withoutWebhooks);
    expect(counts.ORDER_PAID_PAYMENT_FAILED).toBe(5 + 22);
    expect(counts.SETTLED_PAYMENT_UNKNOWN).toBe(22);
    expect(withoutWebhooks.tieOut.balanced).toBe(true);
  });

  it('gives the same answer when the webhooks arrive shuffled, and some twice', () => {
    // A fixed-seed shuffle (so a failure can be replayed), then every 30th event again.
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const messy = [...input.gatewayEvents];
    for (let i = messy.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [messy[i], messy[j]] = [messy[j]!, messy[i]!];
    }
    messy.push(...input.gatewayEvents.filter((_, i) => i % 30 === 0));

    const again = reconcile({ ...input, gatewayEvents: messy });
    expect(again.waterfall).toEqual(result.waterfall);
    expect(toExceptionsCsv(again.exceptions)).toBe(toExceptionsCsv(result.exceptions));
  });
});
