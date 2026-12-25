import { describe, expect, it } from 'vitest';
import { generateBom } from '../bom';
import {
  CHANNELS_PER_DRAWER,
  HANDLES_PER_DOOR_LEAF,
  HANDLES_PER_DRAWER,
  HINGES_PER_DOOR_LEAF,
  LAMINATE_AREA_LABEL,
  RATES_DISCLAIMER,
  SAMPLE_INR_RATES,
} from '../constants';
import { generateGeometry } from '../geometry';
import { packSheets } from '../packer';
import type { WardrobeSpec } from '../types';

function makeSpec(overrides: Partial<WardrobeSpec> = {}): WardrobeSpec {
  return {
    widthMm: 1800,
    heightMm: 2100,
    depthMm: 600,
    boardThicknessMm: 18,
    backThicknessMm: 6,
    plywoodGrade: 'BWP',
    sheetSize: '2440x1220',
    root: {
      id: 'root',
      nodeType: 'split',
      dir: 'V',
      ratios: [1, 1],
      children: [
        {
          id: 'left',
          nodeType: 'split',
          dir: 'H',
          ratios: [2, 1],
          children: [
            { id: 'hang', nodeType: 'bay', content: 'hanging', count: 1, door: 'hinged' },
            { id: 'drawers', nodeType: 'bay', content: 'drawers', count: 3, door: 'none' },
          ],
        },
        { id: 'shelves', nodeType: 'bay', content: 'shelves', count: 4, door: 'hinged' },
      ],
    },
    assumptions: [],
    ...overrides,
  };
}

describe('generateBom', () => {
  it('computes sheet counts, edge banding metres, laminate estimate, and hardware counts accurately', () => {
    const spec = makeSpec();
    const geometry = generateGeometry(spec);
    const packResult = packSheets(geometry.cutPanels, { sheetSize: spec.sheetSize });
    const bom = generateBom(spec, geometry, packResult);

    expect(bom.sheetCounts.byThickness[18]).toBe(packResult.byThickness[18].sheets.length);
    expect(bom.sheetCounts.byThickness[6]).toBe(packResult.byThickness[6].sheets.length);
    expect(bom.sheetCounts.total).toBe(packResult.totalSheets);

    const doorCount = geometry.parts3D.filter((p) => p.role === 'door').length;
    const drawerCount = geometry.parts3D.filter((p) => p.role === 'drawer_front').length;
    expect(doorCount).toBe(4); // 2 leaves on hang bay + 2 leaves on shelves bay
    expect(drawerCount).toBe(3);

    expect(bom.hinges).toBe(doorCount * HINGES_PER_DOOR_LEAF);
    expect(bom.drawerChannels).toBe(drawerCount * CHANNELS_PER_DRAWER);
    expect(bom.handles).toBe(
      doorCount * HANDLES_PER_DOOR_LEAF + drawerCount * HANDLES_PER_DRAWER,
    );

    const expectedEdgeM =
      Math.round(
        (Object.values(geometry.cutPanels)
          .flat()
          .reduce((sum, p) => sum + p.edgeBandMm, 0) /
          1000) *
          100,
      ) / 100;
    expect(bom.edgeBandingMetres).toBe(expectedEdgeM);

    expect(bom.laminateAreaLabel).toBe(LAMINATE_AREA_LABEL);
    expect(bom.laminateAreaLabel).toBe('estimate');
    expect(bom.ratesDisclaimer).toBe(RATES_DISCLAIMER);
    expect(bom.ratesDisclaimer).toBe('sample rates, not market rates');

    const laminateItem = bom.lineItems.find((item) => item.key === 'laminate');
    expect(laminateItem?.note).toBe('estimate');
    expect(laminateItem?.label).toContain('estimate');

    const summedTotal =
      Math.round(bom.lineItems.reduce((sum, item) => sum + item.amountInr, 0) * 100) / 100;
    expect(bom.totalInr).toBe(summedTotal);
    expect(bom.totalInr).toBeGreaterThan(0);
  });

  it('supports editable rate overrides without mutating SAMPLE_INR_RATES', () => {
    const spec = makeSpec({ plywoodGrade: 'MR' });
    const geometry = generateGeometry(spec);
    const packResult = packSheets(geometry.cutPanels, { sheetSize: spec.sheetSize });
    const originalMrThick = SAMPLE_INR_RATES.sheetByGrade.MR.thick;
    const originalHinge = SAMPLE_INR_RATES.hingePerPieceInr;

    const customBom = generateBom(spec, geometry, packResult, {
      sheetByGrade: { MR: { thick: 2500 } },
      hingePerPieceInr: 250,
    });

    expect(customBom.ratesUsed.sheetByGrade.MR.thick).toBe(2500);
    expect(customBom.ratesUsed.sheetByGrade.MR.thin).toBe(SAMPLE_INR_RATES.sheetByGrade.MR.thin);
    expect(customBom.ratesUsed.hingePerPieceInr).toBe(250);

    // Defaults remain untouched
    expect(SAMPLE_INR_RATES.sheetByGrade.MR.thick).toBe(originalMrThick);
    expect(SAMPLE_INR_RATES.hingePerPieceInr).toBe(originalHinge);

    const summedTotal =
      Math.round(customBom.lineItems.reduce((sum, item) => sum + item.amountInr, 0) * 100) / 100;
    expect(customBom.totalInr).toBe(summedTotal);
  });

  it('rejects negative or non-finite rate overrides', () => {
    const spec = makeSpec();
    const geometry = generateGeometry(spec);
    const packResult = packSheets(geometry.cutPanels, { sheetSize: spec.sheetSize });

    expect(() => generateBom(spec, geometry, packResult, { hingePerPieceInr: -5 })).toThrow();
    expect(() =>
      generateBom(spec, geometry, packResult, { edgeBandingPerMetreInr: Number.NaN }),
    ).toThrow();
  });
});
