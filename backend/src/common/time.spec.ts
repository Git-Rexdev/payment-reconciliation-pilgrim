import {
  addDays,
  formatDate,
  istDateOf,
  parseBankDate,
  parseIsoDate,
  parseIsoInstant,
  parseIstDayFirstDateTime,
  parseSlashDate,
  parseUnixSeconds,
} from './time.js';

describe('instants', () => {
  it('reads ISO timestamps with an IST offset', () => {
    expect(parseIsoInstant('2026-11-01T00:01:32+05:30').toISOString()).toBe('2026-10-31T18:31:32.000Z');
  });

  it('reads Cashfree DD-MM-YYYY times as IST', () => {
    expect(parseIstDayFirstDateTime('01-11-2026 00:23:16').toISOString()).toBe('2026-10-31T18:53:16.000Z');
  });

  it('reads Razorpay Unix seconds as UTC', () => {
    // First row of the Razorpay export: 05:05 IST on 1 Nov is still 31 Oct in UTC.
    expect(parseUnixSeconds('1793489711').toISOString()).toBe('2026-10-31T23:35:11.000Z');
  });

  it('rejects timestamps without a time zone', () => {
    expect(() => parseIsoInstant('2026-11-01T00:01:32')).toThrow();
  });
});

describe('calendar dates', () => {
  it('reads each file format to the same calendar date', () => {
    const expected = '2026-11-02';
    expect(formatDate(parseIsoDate('2026-11-02'))).toBe(expected);
    expect(formatDate(parseSlashDate('02/11/2026'))).toBe(expected);
    expect(formatDate(parseBankDate('02-Nov-2026'))).toBe(expected);
  });

  it('rejects impossible dates', () => {
    expect(() => parseSlashDate('31/02/2026')).toThrow();
    expect(() => parseBankDate('01-Foo-2026')).toThrow();
  });

  it('puts an instant on its IST calendar date', () => {
    // 2026-11-30T20:00Z is 1 Dec, 01:30 in India.
    expect(formatDate(istDateOf(new Date('2026-11-30T20:00:00Z')))).toBe('2026-12-01');
    expect(formatDate(istDateOf(new Date('2026-11-30T18:29:59Z')))).toBe('2026-11-30');
  });

  it('adds days across a month end', () => {
    expect(formatDate(addDays(parseIsoDate('2026-11-30'), 2))).toBe('2026-12-02');
  });
});
