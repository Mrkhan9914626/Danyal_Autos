import { describe, it, expect } from 'vitest';
import { toRupees, formatRupees, sumRupees } from './money';

describe('toRupees', () => {
  it('accepts a whole number', () => {
    expect(toRupees(8500)).toBe(8500);
  });

  it('accepts a numeric string', () => {
    expect(toRupees('8500')).toBe(8500);
  });

  it('strips comma separators typed by staff', () => {
    expect(toRupees('145,000')).toBe(145000);
  });

  it('rejects a fractional value rather than silently rounding', () => {
    expect(() => toRupees(8500.5)).toThrow('must be a whole number of rupees');
  });

  it('rejects a negative value', () => {
    expect(() => toRupees(-1)).toThrow('cannot be negative');
  });

  it('rejects text that is not a number', () => {
    expect(() => toRupees('abc')).toThrow('is not a number');
  });
});

describe('formatRupees', () => {
  it('groups thousands', () => {
    expect(formatRupees(145000)).toBe('145,000');
  });

  it('leaves small numbers alone', () => {
    expect(formatRupees(500)).toBe('500');
  });

  it('formats zero', () => {
    expect(formatRupees(0)).toBe('0');
  });
});

describe('sumRupees', () => {
  it('adds a list', () => {
    expect(sumRupees([8500, 8500, 5500])).toBe(22500);
  });

  it('returns zero for an empty list', () => {
    expect(sumRupees([])).toBe(0);
  });
});
