import { FileKind } from '../generated/prisma/enums.js';
import { parseFile } from './parse-file.js';

const csv = (...lines: string[]) => Buffer.from(lines.join('\r\n') + '\r\n');

describe('parseFile', () => {
  describe('recognising files', () => {
    it('ignores the file name and reads the columns', () => {
      const file = parseFile(
        'export (3).csv',
        csv('date,narration,credit,debit,balance', '02-Nov-2026,NEFT/UTR1/CASHFREE,100.00,,1100.00'),
      );
      expect(file.kind).toBe(FileKind.BANK_STATEMENT);
    });

    it('says what a file looks like and which columns are missing', () => {
      const file = parseFile('cf.csv', csv('settlement_id,transfer_type,reference_id,amount,service_charge,service_tax,settlement_date'));
      expect(file.kind).toBeNull();
      expect(file.errors[0].message).toMatch(/Cashfree settlements.*utr_no/);
    });

    it('rejects an unrelated file', () => {
      const file = parseFile('notes.csv', csv('foo,bar', '1,2'));
      expect(file.kind).toBeNull();
      expect(file.errors[0].message).toMatch(/Unrecognised file/);
    });

    it('handles a UTF-8 BOM and upper-case headers', () => {
      const file = parseFile('x.csv', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), csv('DATE,Narration,CREDIT,Debit,Balance')]));
      expect(file.kind).toBe(FileKind.BANK_STATEMENT);
    });
  });

  describe('row problems', () => {
    const header =
      'order_id,created_at,customer_email,subtotal,discount,shipping,total,payment_method,gateway,financial_status,fulfillment_status,delivery_status,delivered_at,tags';

    it('rejects a bad row with its line and column, and keeps the good rows', () => {
      const file = parseFile(
        'orders.csv',
        csv(
          header,
          'PG1,2026-11-01T00:01:32+05:30,a@example.com,999.00,199.80,0.00,799.20,prepaid,razorpay,paid,fulfilled,delivered,,',
          'PG2,2026-11-01T00:05:00+05:30,b@example.com,abc,0.00,0.00,799.20,prepaid,razorpay,paid,fulfilled,delivered,,',
          'PG3,2026-11-01T00:06:00+05:30,c@example.com,500.00,0.00,0.00,500.00,upi_later,razorpay,paid,fulfilled,delivered,,',
        ),
      );
      expect(file.data?.rows.map((r) => (r as { orderId: string }).orderId)).toEqual(['PG1']);
      expect(file.errors).toEqual([
        { line: 3, column: 'subtotal', message: 'subtotal "abc" is not a rupee amount' },
        { line: 4, column: 'payment_method', message: expect.stringContaining('"upi_later" is not one of') },
      ]);
    });

    it('imports but warns when an order total does not add up', () => {
      const file = parseFile(
        'orders.csv',
        csv(header, 'PG1,2026-11-01T00:01:32+05:30,,999.00,199.80,0.00,800.00,prepaid,razorpay,paid,,,,'),
      );
      expect(file.data?.rows).toHaveLength(1);
      expect(file.warnings[0]).toMatchObject({ line: 2, column: 'total' });
    });

    it('keeps the first of two rows with the same key', () => {
      const row = 'pay_A,PG1,79920,INR,captured,upi,1598,288,1793489711';
      const file = parseFile('rzp.csv', csv('id,order_receipt,amount,currency,status,method,fee,tax,created_at', row, row));
      expect(file.data?.rows).toHaveLength(1);
      expect(file.warnings[0].message).toMatch(/Duplicate payment id pay_A \(first seen on line 2\)/);
    });

    it('refuses non-INR payments', () => {
      const file = parseFile(
        'rzp.csv',
        csv('id,order_receipt,amount,currency,status,method,fee,tax,created_at', 'pay_A,PG1,1000,USD,captured,card,20,4,1793489711'),
      );
      expect(file.errors[0].message).toMatch(/only INR/);
    });
  });

  describe('gateway differences', () => {
    it('reads Razorpay paise and Cashfree rupees into the same paise values', () => {
      const rzp = parseFile(
        'rzp.csv',
        csv('id,order_receipt,amount,currency,status,method,fee,tax,created_at', 'pay_A,PG1,79920,INR,captured,upi,1598,288,1793489711'),
      );
      const cf = parseFile(
        'cf.csv',
        csv(
          'cf_payment_id,order_id,payment_amount,payment_currency,payment_status,payment_group,payment_time,service_charge,service_tax',
          '1089658079,PG1,799.20,INR,SUCCESS,upi,01-11-2026 00:23:16,15.98,2.88',
        ),
      );
      for (const file of [rzp, cf]) {
        expect(file.data?.rows[0]).toMatchObject({ amountPaise: 79920, feePaise: 1598, taxPaise: 288, status: 'CAPTURED' });
      }
      // Cashfree times are IST: 00:23 on 1 Nov in India is 18:53 on 31 Oct UTC.
      expect((cf.data!.rows[0] as { attemptedAt: Date }).attemptedAt.toISOString()).toBe('2026-10-31T18:53:16.000Z');
    });

    it('keeps refund and dispute deductions negative in settlements', () => {
      const file = parseFile(
        'rzp_settle.csv',
        csv(
          'settlement_id,type,entity_id,amount,fee,tax,settled_on,utr',
          'setl_1,payment,pay_A,49900,998,180,2026-11-03,UTR1',
          'setl_1,adjustment,disp_1,-49900,0,0,2026-11-03,UTR1',
        ),
      );
      expect(file.data?.rows.map((r) => (r as { amountPaise: number }).amountPaise)).toEqual([49900, -49900]);
      expect(file.warnings).toEqual([]);
    });

    it('flags a settlement batch split across two UTRs', () => {
      const file = parseFile(
        'rzp_settle.csv',
        csv(
          'settlement_id,type,entity_id,amount,fee,tax,settled_on,utr',
          'setl_1,payment,pay_A,49900,998,180,2026-11-03,UTR1',
          'setl_1,payment,pay_B,49900,998,180,2026-11-03,UTR2',
        ),
      );
      expect(file.warnings[0].message).toMatch(/Batch setl_1 has a different UTR or date/);
    });
  });

  describe('bank statement', () => {
    const header = 'date,narration,credit,debit,balance';

    it('accepts negative credits (a payout whose deductions exceeded its payments)', () => {
      const file = parseFile(
        'bank.csv',
        csv(header, '01-Nov-2026,NEFT/SALARY BATCH,,100.00,900.00', '04-Dec-2026,NEFT/UTR840144979057/RAZORPAY SOFTWARE PVT LTD,-2157.51,,-1257.51'),
      );
      expect(file.errors).toEqual([]);
      expect(file.data?.rows[1]).toMatchObject({ creditPaise: -215751, reference: 'UTR840144979057', channel: 'NEFT' });
      expect(file.data?.rows[0]).toMatchObject({ reference: null, counterparty: 'SALARY BATCH' });
    });

    it('warns when the running balance jumps (missing lines)', () => {
      const file = parseFile(
        'bank.csv',
        csv(header, '01-Nov-2026,NEFT/SALARY BATCH,,100.00,900.00', '02-Nov-2026,NEFT/UTR1/CASHFREE,50.00,,1000.00'),
      );
      expect(file.warnings[0]).toMatchObject({ line: 3, column: 'balance' });
      expect(file.warnings[0].message).toMatch(/off by ₹50.00/);
    });
  });
});
