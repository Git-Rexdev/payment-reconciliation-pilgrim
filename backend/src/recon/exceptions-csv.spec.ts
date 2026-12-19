import { toExceptionsCsv } from './exceptions-csv.js';
import { makeException } from './issues.js';

describe('toExceptionsCsv', () => {
  const csv = toExceptionsCsv([
    makeException('DUPLICATE_PAYMENT', {
      orderId: 'PG1',
      reference: 'pay_2',
      amountPaise: 123450,
      explanation: 'PG1 was charged twice: ₹1,234.50, "again".',
    }),
    makeException('SETTLEMENT_NOT_IN_BANK', { reference: 'setl_A', amountPaise: -5, explanation: 'Missing.' }),
  ]);
  const lines = csv.trimEnd().split('\n');

  it('has exactly the columns the brief asks for', () => {
    expect(lines[0]).toBe('issue_type,order_id,payment_id,amount,explanation');
  });

  it('writes positive rupee amounts, blank ids and quoted explanations', () => {
    expect(lines[1]).toBe('DUPLICATE_PAYMENT,PG1,pay_2,1234.50,"PG1 was charged twice: Rs 1,234.50, ""again""."');
    expect(lines[2]).toBe('SETTLEMENT_NOT_IN_BANK,,setl_A,0.05,Missing.');
  });

  it('is plain ASCII', () => {
    expect(/[^\t\n\r\x20-\x7E]/.test(csv)).toBe(false);
  });
});
