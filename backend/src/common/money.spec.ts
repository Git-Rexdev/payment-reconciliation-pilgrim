import { formatPaise, paiseToRupeeString, parsePaise, rupeesToPaise } from './money.js';

describe('rupeesToPaise', () => {
  it.each([
    ['3237.30', 323730],
    ['799.2', 79920],
    ['799', 79900],
    ['0.00', 0],
    ['-699.00', -69900],
    ['1,23,456.78', 12345678],
    [' 49.00 ', 4900],
  ])('%s → %i paise', (input, expected) => {
    expect(rupeesToPaise(input)).toBe(expected);
  });

  it('never drifts the way float maths does (0.1 + 0.2)', () => {
    expect(rupeesToPaise('0.10') + rupeesToPaise('0.20')).toBe(rupeesToPaise('0.30'));
  });

  it.each(['', 'abc', '12.345', '1e3', '₹10'])('rejects %j', (input) => {
    expect(() => rupeesToPaise(input)).toThrow();
  });
});

describe('parsePaise', () => {
  it('reads whole paise, including negatives', () => {
    expect(parsePaise('49900')).toBe(49900);
    expect(parsePaise('-179775')).toBe(-179775);
  });
  it('rejects decimals', () => {
    expect(() => parsePaise('499.00')).toThrow();
  });
});

describe('formatting', () => {
  it('formats for people and for CSV', () => {
    expect(formatPaise(12345678)).toBe('₹1,23,456.78');
    expect(paiseToRupeeString(12345678)).toBe('123456.78');
    expect(paiseToRupeeString(-5)).toBe('-0.05');
    expect(paiseToRupeeString(0)).toBe('0.00');
  });
});
