import { makeException } from '../recon/issues.js';
import { escapeText, exceptionsChangedMessage, monthName, rejectionsMessage, testMessage, type SlackMessage } from './slack-messages.js';

const texts = (m: SlackMessage) => JSON.stringify(m.blocks);

const duplicate = makeException('DUPLICATE_PAYMENT', {
  orderId: 'PG101234',
  reference: 'pay_X1',
  amountPaise: 79_920,
  explanation: 'Order PG101234 was charged twice: pay_X1 and pay_X2 were both captured.',
});
const unmatched = makeException('UNMATCHED_BANK_CREDIT', {
  reference: 'UTR <script>&',
  amountPaise: 1_000_00,
  explanation: 'A credit of ₹1,000.00 on 3 Nov has no payout or remittance behind it.',
});

describe('Slack messages', () => {
  it('names the month', () => {
    expect(monthName('2026-11')).toBe('November 2026');
  });

  it('escapes the characters Slack reads as markup', () => {
    expect(escapeText('a < b & c > d')).toBe('a &lt; b &amp; c &gt; d');
  });

  const raisedOnly = (raised: ReturnType<typeof makeException>[], url?: string) =>
    exceptionsChangedMessage({ periodLabel: '2026-11', raised, cleared: [], openCount: raised.length }, url);

  it('sums up new exceptions and lists them with links to the dashboard', () => {
    const m = raisedOnly([duplicate, unmatched], 'https://recon.example.com');
    expect(m.text).toBe('November 2026: 2 new exceptions, ₹1,799.20 at stake');
    expect(texts(m)).toContain('2 new exceptions · November 2026');
    expect(texts(m)).toContain('Priority: 1 high, 1 low.');
    expect(texts(m)).toContain('*Customer charged twice* · ₹799.20 · High');
    expect(texts(m)).toContain('<https://recon.example.com/orders/PG101234|PG101234> · pay_X1');
    expect(texts(m)).toContain('2 exceptions open for November 2026. <https://recon.example.com/exceptions?period=2026-11|See them on the dashboard>');
    // Text from the data can't inject links or mentions.
    expect(texts(m)).toContain('UTR &lt;script&gt;&amp;');
    expect(texts(m)).not.toContain('<script>');
  });

  it('works without a dashboard address: plain ids, no links', () => {
    const m = raisedOnly([duplicate]);
    expect(texts(m)).toContain('PG101234 · pay_X1');
    expect(texts(m)).not.toContain('<http');
  });

  it('lists the ten most urgent and says how many more there are', () => {
    const many = Array.from({ length: 53 }, (_, i) =>
      makeException('AMOUNT_MISMATCH', { orderId: `PG${100000 + i}`, amountPaise: 100, explanation: 'x' }),
    );
    const m = raisedOnly(many, 'https://recon.example.com');
    expect(m.blocks.filter((b) => JSON.stringify(b).includes('Charged amount differs'))).toHaveLength(10);
    expect(texts(m)).toContain('Showing the 10 most urgent of 53 new.');
    expect(m.blocks.length).toBeLessThanOrEqual(50); // Slack's limit
  });

  it('shortens long explanations', () => {
    const long = makeException('AMOUNT_MISMATCH', { orderId: 'PG1', amountPaise: 1, explanation: 'word '.repeat(200) });
    const section = raisedOnly([long]).blocks[3] as { text: { text: string } };
    expect(section.text.text.length).toBeLessThan(400);
    expect(section.text.text.endsWith('…')).toBe(true);
  });

  it('reports exceptions that newer data has cleared', () => {
    const cleared = Array.from({ length: 12 }, (_, i) => ({
      type: 'ORDER_PAID_PAYMENT_FAILED',
      orderId: `PG${200000 + i}`,
      reference: `pay_${i}`,
      amountPaise: 10_000,
    }));
    const m = exceptionsChangedMessage({ periodLabel: '2026-11', raised: [], cleared, openCount: 53 });
    expect(m.text).toBe('November 2026: 12 exceptions cleared, 53 exceptions still open');
    expect(texts(m)).toContain('12 exceptions cleared · November 2026');
    expect(texts(m)).toContain('• Order marked paid, payment failed · ₹100.00 · PG200000 · pay_0');
    expect(texts(m)).toContain('…and 2 more');
    expect(texts(m)).toContain('53 exceptions open for November 2026.');
  });

  it('puts new and cleared in one message', () => {
    const m = exceptionsChangedMessage({
      periodLabel: '2026-11',
      raised: [duplicate],
      cleared: [{ type: 'SOMETHING_RETIRED', orderId: null, reference: 'setl_1', amountPaise: 500 }],
      openCount: 1,
    });
    expect(m.text).toBe('November 2026: 1 new exception, 1 cleared, ₹799.20 at stake');
    expect(texts(m)).toContain('• SOMETHING_RETIRED · ₹5.00 · setl_1'); // an unknown type shows its label
  });

  it('groups rejected webhooks by reason and shows claimed ids as inert code', () => {
    const m = rejectionsMessage([
      { reason: 'bad_signature', claimedEventId: 'evt_forged_000001' },
      { reason: 'bad_signature', claimedEventId: 'evt_forged_000001' },
      { reason: 'missing_signature', claimedEventId: '<!channel> `x`' },
    ]);
    expect(m.text).toBe('3 webhook requests turned away: nothing from them was used');
    expect(texts(m)).toContain('• Signature didn’t match: 2');
    expect(texts(m)).toContain('• No signature: 1');
    expect(texts(m)).toContain('`evt_forged_000001`, `&lt;!channel&gt; x`');
  });

  it('has a test message', () => {
    expect(testMessage().text).toContain('Slack alerts are working');
  });
});
