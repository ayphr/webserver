import { describe, expect, it } from 'bun:test';
import { formatCompactCount } from './format';

describe('formatCompactCount', () => {
  it('renders integers below 1,000 verbatim', () => {
    expect(formatCompactCount(0)).toBe('0');
    expect(formatCompactCount(7)).toBe('7');
    expect(formatCompactCount(42)).toBe('42');
    expect(formatCompactCount(999)).toBe('999');
  });

  it('formats thousands, millions, and billions with lowercase suffixes', () => {
    expect(formatCompactCount(1000)).toBe('1k');
    expect(formatCompactCount(1400)).toBe('1.4k');
    expect(formatCompactCount(1450)).toBe('1.5k');
    expect(formatCompactCount(12400)).toBe('12.4k');
    expect(formatCompactCount(125400)).toBe('125k');
    expect(formatCompactCount(999950)).toBe('1m');
    expect(formatCompactCount(2300000)).toBe('2.3m');
    expect(formatCompactCount(1500000000)).toBe('1.5b');
  });

  it('handles non-finite and negative values safely', () => {
    expect(formatCompactCount(Number.NaN)).toBe('0');
    expect(formatCompactCount(-1400)).toBe('-1.4k');
  });
});
