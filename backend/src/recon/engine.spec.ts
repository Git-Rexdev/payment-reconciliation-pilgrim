import { reconcile, type ReconResult } from './engine.js';
import { periodFor } from './rules.js';
import {
  capturedEvent,
  credit,
  date,
  dispute,
  emptyInput,
  ist,
  net,
  order,
  payment,
  refund,
  remittance,
  settled,
  statementEnd,
} from './testing/fixtures.js';
import type { ReconInput } from './types.js';

const NOV = periodFor('2026-11');

function run(build: (input: ReconInput) => void): ReconResult {
  const input = emptyInput();
  input.bankTransactions.push(statementEnd());
  build(input);
  const result = reconcile(input, { period: NOV });
  // Every scenario must account for every rupee and agree with the bank.
  expect(result.tieOut).toMatchObject({ balanced: true, differencePaise: 0 });
  return result;
}

const types = (r: ReconResult) => r.exceptions.map((e) => e.type);

describe('reconcile', () => {
  describe('a clean prepaid order', () => {
    it('ends up received in the bank, net of fees, with no exceptions', () => {
      const p = payment({ paymentId: 'pay_1', orderRef: 'PG1' });
      const line = settled(p);
      const result = run((i) => {
        i.orders.push(order({ orderId: 'PG1' }));
        i.payments.push(p);
        i.settlementLines.push(line);
        i.bankTransactions.push(credit('UTR_A', net(line)));
      });
      expect(result.exceptions).toEqual([]);
      expect(result.waterfall).toMatchObject({
        expectedPaise: 100000,
        feesPaise: p.feePaise + p.taxPaise,
        receivedPaise: net(line),
        inTransitPaise: 0,
        stuckPaise: 0,
      });
    });
  });

  describe('collection', () => {
    it('flags an order marked paid whose only payment failed', () => {
      const result = run((i) => {
        i.orders.push(order({ orderId: 'PG1' }));
        i.payments.push(payment({ paymentId: 'pay_f', orderRef: 'PG1', status: 'FAILED' }));
      });
      expect(result.exceptions).toMatchObject([{ type: 'ORDER_PAID_PAYMENT_FAILED', orderId: 'PG1', reference: 'pay_f', amountPaise: 100000 }]);
      expect(result.waterfall.notCollectedPaise).toBe(100000);
    });

    it('expects nothing from an unpaid checkout the store calls pending', () => {
      const result = run((i) => i.orders.push(order({ orderId: 'PG1', financialStatus: 'pending' })));
      expect(result.exceptions).toEqual([]);
      expect(result.waterfall.expectedPaise).toBe(0);
    });

    it('flags an undercharge with the difference at stake', () => {
      const p = payment({ paymentId: 'pay_1', orderRef: 'PG1', amountPaise: 80000 });
      const line = settled(p);
      const result = run((i) => {
        i.orders.push(order({ orderId: 'PG1' }));
        i.payments.push(p);
        i.settlementLines.push(line);
        i.bankTransactions.push(credit('UTR_A', net(line)));
      });
      expect(result.exceptions).toMatchObject([{ type: 'AMOUNT_MISMATCH', amountPaise: 20000 }]);
    });

    it('flags a second capture that was never refunded', () => {
      const first = payment({ paymentId: 'pay_1', orderRef: 'PG1' });
      const second = payment({ paymentId: 'pay_2', orderRef: 'PG1', attemptedAt: ist('2026-11-10T12:05:00') });
      const lines = [settled(first), settled(second)];
      const result = run((i) => {
        i.orders.push(order({ orderId: 'PG1' }));
        i.payments.push(first, second);
        i.settlementLines.push(...lines);
        i.bankTransactions.push(credit('UTR_A', net(...lines)));
      });
      expect(result.exceptions).toMatchObject([{ type: 'DUPLICATE_PAYMENT', reference: 'pay_2', amountPaise: 100000 }]);
    });

    it('does not flag a duplicate charge that was already refunded', () => {
      const first = payment({ paymentId: 'pay_1', orderRef: 'PG1' });
      const second = payment({ paymentId: 'pay_2', orderRef: 'PG1', attemptedAt: ist('2026-11-10T12:05:00') });
      const r = refund({ refundId: 'rf_1', orderId: 'PG1', paymentId: 'pay_2' });
      const lines = [
        settled(first),
        settled(second),
        { ...settled(second), type: 'REFUND' as const, entityId: 'rf_1', amountPaise: -100000, feePaise: 0, taxPaise: 0 },
      ];
      const result = run((i) => {
        i.orders.push(order({ orderId: 'PG1' }));
        i.payments.push(first, second);
        i.refunds.push(r);
        i.settlementLines.push(...lines);
        i.bankTransactions.push(credit('UTR_A', net(...lines)));
      });
      expect(result.exceptions).toEqual([]);
      expect(result.waterfall.refundsPaise).toBe(100000);
    });

    it('flags a payment for an order the store does not have', () => {
      const p = payment({ paymentId: 'pay_x', orderRef: 'PG999' });
      const line = settled(p);
      const result = run((i) => {
        i.payments.push(p);
        i.settlementLines.push(line);
        i.bankTransactions.push(credit('UTR_A', net(line)));
      });
      expect(result.exceptions).toMatchObject([{ type: 'PAYMENT_WITHOUT_ORDER', orderId: 'PG999', reference: 'pay_x' }]);
      expect(result.waterfall.extraCollectedPaise).toBe(100000);
    });

    it('ignores zero-value replacement orders', () => {
      const result = run((i) => i.orders.push(order({ orderId: 'PG1', paymentMethod: 'NONE', gateway: null, totalPaise: 0 })));
      expect(result.exceptions).toEqual([]);
      expect(result.stats.zeroValueOrders).toBe(1);
    });
  });

  describe('settlement and bank timing', () => {
    it('treats a recent capture with no payout as in transit, not a problem', () => {
      const result = run((i) => {
        i.orders.push(order({ orderId: 'PG1', placedAt: ist('2026-11-30T20:00:00') }));
        // Captured 8 Dec: Razorpay pays out T+2, plus 2 days' grace, so not due yet on 9 Dec.
        i.payments.push(payment({ paymentId: 'pay_1', orderRef: 'PG1', attemptedAt: ist('2026-12-08T10:00:00') }));
      });
      expect(result.exceptions).toEqual([]);
      expect(result.waterfall.inTransitPaise).toBe(100000);
    });

    it('flags a capture that missed its payout window', () => {
      const result = run((i) => {
        i.orders.push(order({ orderId: 'PG1' }));
        i.payments.push(payment({ paymentId: 'pay_1', orderRef: 'PG1' }));
      });
      expect(result.exceptions).toMatchObject([{ type: 'CAPTURED_NOT_SETTLED', reference: 'pay_1', amountPaise: 100000 }]);
      expect(result.waterfall.stuckPaise).toBe(100000);
    });

    it('treats yesterday’s payout that is not in the bank yet as in transit', () => {
      const p = payment({ paymentId: 'pay_1', orderRef: 'PG1' });
      const result = run((i) => {
        i.orders.push(order({ orderId: 'PG1' }));
        i.payments.push(p);
        i.settlementLines.push(settled(p, { settledOn: date('2026-12-08') }));
      });
      expect(result.exceptions).toEqual([]);
      expect(result.waterfall.inTransitPaise).toBe(net(settled(p)));
    });

    it('flags a payout that never reached the bank, once, for the whole batch', () => {
      const a = payment({ paymentId: 'pay_1', orderRef: 'PG1' });
      const b = payment({ paymentId: 'pay_2', orderRef: 'PG2' });
      const result = run((i) => {
        i.orders.push(order({ orderId: 'PG1' }), order({ orderId: 'PG2' }));
        i.payments.push(a, b);
        i.settlementLines.push(settled(a), settled(b));
      });
      expect(result.exceptions).toMatchObject([
        { type: 'SETTLEMENT_NOT_IN_BANK', reference: 'setl_A', amountPaise: net(settled(a), settled(b)) },
      ]);
    });

    it('flags a bank credit short of the payout and keeps the totals tied', () => {
      const p = payment({ paymentId: 'pay_1', orderRef: 'PG1' });
      const line = settled(p);
      const result = run((i) => {
        i.orders.push(order({ orderId: 'PG1' }));
        i.payments.push(p);
        i.settlementLines.push(line);
        i.bankTransactions.push(credit('UTR_A', net(line) - 25000));
      });
      expect(result.exceptions).toMatchObject([{ type: 'SETTLEMENT_BANK_MISMATCH', amountPaise: 25000 }]);
      expect(result.waterfall.receivedPaise).toBe(net(line) - 25000);
      expect(result.waterfall.stuckPaise).toBe(25000);
    });
  });

  describe('cash on delivery', () => {
    const cod = (orderId: string, deliveredAt: string) =>
      order({ orderId, paymentMethod: 'COD', gateway: null, financialStatus: 'pending', deliveredAt: ist(deliveredAt) });

    it('is fine when remitted in full and credited', () => {
      const result = run((i) => {
        i.orders.push(cod('PG1', '2026-11-14T12:00:00'));
        i.codRemittances.push(remittance({ orderId: 'PG1' }));
        i.bankTransactions.push(credit('DEL-REM-1', 100000));
      });
      expect(result.exceptions).toEqual([]);
      expect(result.waterfall.receivedPaise).toBe(100000);
    });

    it('flags a short remittance by AWB', () => {
      const result = run((i) => {
        i.orders.push(cod('PG1', '2026-11-14T12:00:00'));
        i.codRemittances.push(remittance({ orderId: 'PG1', remittedPaise: 90000 }));
        i.bankTransactions.push(credit('DEL-REM-1', 90000));
      });
      expect(result.exceptions).toMatchObject([{ type: 'COD_SHORT_REMITTANCE', reference: 'AWB_PG1', amountPaise: 10000 }]);
    });

    it('waits the full 10 days after delivery before calling a remittance overdue', () => {
      const result = run((i) => {
        i.orders.push(cod('PG_DAY10', '2026-11-29T12:00:00')); // due 9 Dec: still on its way
        i.orders.push(cod('PG_DAY11', '2026-11-28T12:00:00')); // due 8 Dec: overdue on 9 Dec
      });
      expect(result.exceptions).toMatchObject([{ type: 'COD_REMITTANCE_OVERDUE', orderId: 'PG_DAY11' }]);
      expect(result.waterfall.inTransitPaise).toBe(100000);
    });
  });

  describe('refunds and disputes', () => {
    it('flags a failed refund the store believes went through', () => {
      const result = run((i) => {
        i.orders.push(order({ orderId: 'PG1', financialStatus: 'refunded' }));
        const p = payment({ paymentId: 'pay_1', orderRef: 'PG1' });
        i.payments.push(p);
        i.settlementLines.push(settled(p));
        i.bankTransactions.push(credit('UTR_A', net(settled(p))));
        i.refunds.push(refund({ refundId: 'rf_1', orderId: 'PG1', paymentId: 'pay_1', status: 'FAILED' }));
      });
      expect(result.exceptions).toMatchObject([{ type: 'REFUND_FAILED', orderId: 'PG1', reference: 'pay_1' }]);
      expect(result.exceptions[0].explanation).toMatch(/store marks the order refunded/);
    });

    it('does not flag a failed refund that was retried successfully', () => {
      const p = payment({ paymentId: 'pay_1', orderRef: 'PG1' });
      const refundLine = { ...settled(p), type: 'REFUND' as const, entityId: 'rf_2', amountPaise: -100000, feePaise: 0, taxPaise: 0 };
      const result = run((i) => {
        i.orders.push(order({ orderId: 'PG1', financialStatus: 'refunded' }));
        i.payments.push(p);
        i.refunds.push(
          refund({ refundId: 'rf_1', orderId: 'PG1', paymentId: 'pay_1', status: 'FAILED' }),
          refund({ refundId: 'rf_2', orderId: 'PG1', paymentId: 'pay_1', createdAt: ist('2026-11-16T10:00:00') }),
        );
        i.settlementLines.push(settled(p), refundLine);
        i.bankTransactions.push(credit('UTR_A', net(settled(p), refundLine)));
      });
      expect(result.exceptions).toEqual([]);
    });

    it('records lost and open disputes, and ignores a won one that was never deducted', () => {
      const p = payment({ paymentId: 'pay_1', orderRef: 'PG1' });
      const q = payment({ paymentId: 'pay_2', orderRef: 'PG2' });
      const r = payment({ paymentId: 'pay_3', orderRef: 'PG3' });
      const adjustment = { ...settled(p), type: 'ADJUSTMENT' as const, entityId: 'dp_lost', amountPaise: -100000, feePaise: 0, taxPaise: 0 };
      const lines = [settled(p), settled(q), settled(r), adjustment];
      const result = run((i) => {
        i.orders.push(order({ orderId: 'PG1' }), order({ orderId: 'PG2' }), order({ orderId: 'PG3' }));
        i.payments.push(p, q, r);
        i.disputes.push(
          dispute({ disputeId: 'dp_lost', paymentId: 'pay_1', status: 'LOST' }),
          dispute({ disputeId: 'dp_open', paymentId: 'pay_2', status: 'OPEN' }),
          dispute({ disputeId: 'dp_won', paymentId: 'pay_3', status: 'WON' }),
        );
        i.settlementLines.push(...lines);
        i.bankTransactions.push(credit('UTR_A', net(...lines)));
      });
      expect(types(result).sort()).toEqual(['CHARGEBACK_LOST', 'DISPUTE_OPEN']);
      expect(result.waterfall.chargebacksPaise).toBe(100000);
    });
  });

  describe('webhooks', () => {
    // A payment made at 01:00 IST on 1 Nov is still 31 Oct in UTC, so a
    // "November in UTC" export leaves it out. Only the webhook knows about it.
    const early = payment({ paymentId: 'pay_early', orderRef: 'PG1', attemptedAt: ist('2026-11-01T01:00:00') });
    const build = (i: ReconInput) => {
      i.orders.push(order({ orderId: 'PG1', placedAt: ist('2026-11-01T00:59:00') }));
      i.settlementLines.push(settled(early));
      i.bankTransactions.push(credit('UTR_A', net(settled(early))));
    };

    it('link a payout to its order when the payment export missed the payment', () => {
      const result = run((i) => {
        build(i);
        i.gatewayEvents.push(capturedEvent(early));
      });
      expect(result.exceptions).toEqual([]);
      expect(result.stats.paymentsFromWebhooksOnly).toBe(1);
    });

    it('without them, the same order looks unpaid and the payout looks unexplained', () => {
      const result = run(build);
      expect(types(result).sort()).toEqual(['ORDER_PAID_PAYMENT_FAILED', 'SETTLED_PAYMENT_UNKNOWN']);
    });

    const failed = (at: string) => ({ ...capturedEvent(early), status: 'FAILED' as const, at: ist(at) });

    it('take a late capture over an earlier failure, in whichever order they arrive', () => {
      for (const events of [
        [failed('2026-11-01T00:59:30'), capturedEvent(early)],
        [capturedEvent(early), failed('2026-11-01T00:59:30')],
      ]) {
        const result = run((i) => {
          build(i);
          i.gatewayEvents.push(...events);
        });
        expect(result.exceptions).toEqual([]);
      }
    });

    it('never let a "failed" event undo a capture, even one stamped later', () => {
      const result = run((i) => {
        build(i);
        i.gatewayEvents.push(failed('2026-11-01T02:00:00'), capturedEvent(early));
      });
      expect(result.exceptions).toEqual([]);
    });

    it('check only the final word against the export, not each event on the way', () => {
      const result = run((i) => {
        build(i);
        i.payments.push(early); // the export says captured
        i.gatewayEvents.push(failed('2026-11-01T00:59:30'), capturedEvent(early));
      });
      expect(result.exceptions).toEqual([]);
    });

    it('flag an export and a webhook that disagree on the amount', () => {
      const result = run((i) => {
        build(i);
        i.payments.push(early);
        i.gatewayEvents.push({ ...capturedEvent(early), amountPaise: early.amountPaise + 100 });
      });
      expect(types(result)).toEqual(['GATEWAY_RECORD_CONFLICT']);
    });
  });

  describe('periods', () => {
    it('counts orders by India time: 00:30 IST on 1 Nov is November; 1 Dec IST is not', () => {
      const result = run((i) => {
        i.orders.push(order({ orderId: 'PG_NOV', placedAt: ist('2026-11-01T00:30:00'), financialStatus: 'pending' }));
        i.orders.push(order({ orderId: 'PG_DEC', placedAt: ist('2026-12-01T00:30:00'), financialStatus: 'pending' }));
      });
      expect(result.stats.ordersInPeriod).toBe(1);
    });

    it('leaves a December payment for a December order out of November', () => {
      const result = run((i) => {
        i.payments.push(payment({ paymentId: 'pay_dec', orderRef: 'PG_DEC', attemptedAt: ist('2026-12-01T01:00:00') }));
      });
      expect(result.exceptions).toEqual([]);
      expect(result.stats.paymentsOutsidePeriod).toBe(1);
    });
  });
});
