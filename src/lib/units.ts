import { UNIT_TO_MM } from './constants';
import type { Measurement, Unit } from './types';

function isValidUnit(unit: unknown): unit is Unit {
  return typeof unit === 'string' && Object.prototype.hasOwnProperty.call(UNIT_TO_MM, unit);
}

/**
 * Converts a non-negative finite measurement in mm, cm, in, or ft to rounded integer millimetres.
 * Zero is permitted and normalized to +0. Negative, NaN, infinite, or invalid-unit inputs throw.
 */
export function parseToMm(input: Measurement): number {
  if (!isValidUnit(input.unit)) {
    throw new Error(`Invalid unit: ${String(input.unit)}`);
  }
  if (typeof input.value !== 'number' || !Number.isFinite(input.value)) {
    throw new Error(`Measurement value must be a finite number, received: ${String(input.value)}`);
  }
  if (input.value < 0) {
    throw new Error(`Measurement value must be non-negative, received: ${input.value}`);
  }

  const mm = Math.round(input.value * UNIT_TO_MM[input.unit]);
  if (!Number.isFinite(mm)) {
    throw new Error(`Converted measurement overflowed for ${input.value} ${input.unit}`);
  }
  return mm === 0 ? 0 : mm;
}

/**
 * Splits a non-negative integer total into integer parts proportional to positive finite ratios
 * using the largest-remainder (Hamilton) method so parts sum strictly to totalMm.
 * Tie-breaking is deterministic: descending remainder, then ascending original index.
 * Throws if ratios is empty, contains non-finite/non-positive values, or does not match expectedCount.
 */
export function splitMm(totalMm: number, ratios: number[], expectedCount?: number): number[] {
  if (typeof totalMm !== 'number' || !Number.isInteger(totalMm) || totalMm < 0) {
    throw new Error(`totalMm must be a finite non-negative integer, received: ${String(totalMm)}`);
  }
  if (!Array.isArray(ratios) || ratios.length === 0) {
    throw new Error('ratios must be a non-empty array');
  }
  if (expectedCount !== undefined && ratios.length !== expectedCount) {
    throw new Error(
      `ratios length (${ratios.length}) does not match expected count (${expectedCount})`,
    );
  }

  let ratioSum = 0;
  for (let i = 0; i < ratios.length; i += 1) {
    const ratio = ratios[i];
    if (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio <= 0) {
      throw new Error(
        `ratios[${i}] must be a finite positive number, received: ${String(ratio)}`,
      );
    }
    ratioSum += ratio;
  }

  if (!Number.isFinite(ratioSum) || ratioSum <= 0) {
    throw new Error('Sum of ratios must be a finite positive number');
  }

  if (totalMm === 0) {
    return ratios.map(() => 0);
  }

  const floors: number[] = new Array(ratios.length);
  const remainders: { index: number; remainder: number }[] = new Array(ratios.length);
  let floorSum = 0;

  for (let i = 0; i < ratios.length; i += 1) {
    const exact = (totalMm * ratios[i]) / ratioSum;
    const floorVal = Math.floor(exact);
    floors[i] = floorVal;
    remainders[i] = { index: i, remainder: exact - floorVal };
    floorSum += floorVal;
  }

  const leftover = totalMm - floorSum;
  remainders.sort((a, b) => {
    if (b.remainder !== a.remainder) {
      return b.remainder - a.remainder;
    }
    return a.index - b.index;
  });

  for (let i = 0; i < leftover; i += 1) {
    floors[remainders[i].index] += 1;
  }

  return floors;
}
