import { describe, expect, it } from 'vitest';
import { parseToMm, splitMm } from '../units';
import type { Unit } from '../types';

describe('parseToMm', () => {
  it('converts mm, cm, in, and ft to rounded integer mm', () => {
    expect(parseToMm({ value: 1800, unit: 'mm' })).toBe(1800);
    expect(parseToMm({ value: 1800.4, unit: 'mm' })).toBe(1800);
    expect(parseToMm({ value: 1800.5, unit: 'mm' })).toBe(1801);

    expect(parseToMm({ value: 60, unit: 'cm' })).toBe(600);
    expect(parseToMm({ value: 12.34, unit: 'cm' })).toBe(123);

    expect(parseToMm({ value: 1, unit: 'in' })).toBe(25);
    expect(parseToMm({ value: 10, unit: 'in' })).toBe(254);
    expect(parseToMm({ value: 24, unit: 'in' })).toBe(610);

    expect(parseToMm({ value: 1, unit: 'ft' })).toBe(305);
    expect(parseToMm({ value: 6, unit: 'ft' })).toBe(1829);
    expect(parseToMm({ value: 7, unit: 'ft' })).toBe(2134);
  });

  it('allows zero and normalizes negative zero to +0', () => {
    expect(Object.is(parseToMm({ value: 0, unit: 'mm' }), 0)).toBe(true);
    expect(Object.is(parseToMm({ value: -0, unit: 'ft' }), 0)).toBe(true);
  });

  it('throws on invalid values or units', () => {
    expect(() => parseToMm({ value: -1, unit: 'mm' })).toThrow();
    expect(() => parseToMm({ value: Number.NaN, unit: 'cm' })).toThrow();
    expect(() => parseToMm({ value: Number.POSITIVE_INFINITY, unit: 'in' })).toThrow();
    expect(() => parseToMm({ value: Number.NEGATIVE_INFINITY, unit: 'ft' })).toThrow();
    expect(() => parseToMm({ value: 10, unit: 'yd' as Unit })).toThrow();
    expect(() => parseToMm({ value: 10, unit: 'toString' as Unit })).toThrow();
  });
});

describe('splitMm', () => {
  it('sums exactly to totalMm using largest-remainder rounding', () => {
    const cases: { total: number; ratios: number[]; expected: number[] }[] = [
      { total: 100, ratios: [1, 1, 1], expected: [34, 33, 33] },
      { total: 1746, ratios: [1, 1], expected: [873, 873] },
      { total: 1000, ratios: [1, 2, 3], expected: [167, 333, 500] },
      { total: 10, ratios: [1, 1, 1, 1], expected: [3, 3, 2, 2] },
      { total: 0, ratios: [1, 1], expected: [0, 0] },
      { total: 100, ratios: [2, 3], expected: [40, 60] },
      { total: 5, ratios: [1, 1, 1], expected: [2, 2, 1] },
    ];

    for (const { total, ratios, expected } of cases) {
      const result = splitMm(total, ratios, ratios.length);
      expect(result).toEqual(expected);
      expect(result.reduce((sum, n) => sum + n, 0)).toBe(total);
      for (const part of result) {
        expect(Number.isInteger(part)).toBe(true);
      }
    }
  });

  it('breaks remainder ties deterministically by ascending original index', () => {
    const first = splitMm(2, [1, 1, 1, 1]);
    const second = splitMm(2, [1, 1, 1, 1]);
    expect(first).toEqual([1, 1, 0, 0]);
    expect(second).toEqual(first);

    expect(splitMm(1, [2, 2, 2])).toEqual([1, 0, 0]);
  });

  it('throws when ratios length does not match expectedCount', () => {
    expect(() => splitMm(100, [1, 1], 3)).toThrow();
    expect(() => splitMm(100, [1, 1, 1], 2)).toThrow();
  });

  it('throws on empty, zero, negative, NaN, or infinite ratios', () => {
    expect(() => splitMm(100, [])).toThrow();
    expect(() => splitMm(100, [1, 0])).toThrow();
    expect(() => splitMm(100, [1, -2])).toThrow();
    expect(() => splitMm(100, [Number.NaN, 1])).toThrow();
    expect(() => splitMm(100, [1, Number.POSITIVE_INFINITY])).toThrow();
    expect(() => splitMm(100, [1, Number.NEGATIVE_INFINITY])).toThrow();
  });

  it('throws on negative, non-integer, NaN, or infinite totalMm', () => {
    expect(() => splitMm(-10, [1, 1])).toThrow();
    expect(() => splitMm(10.5, [1, 1])).toThrow();
    expect(() => splitMm(Number.NaN, [1, 1])).toThrow();
    expect(() => splitMm(Number.POSITIVE_INFINITY, [1, 1])).toThrow();
  });
});
