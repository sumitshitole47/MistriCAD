import { describe, expect, it } from 'vitest';
import { generateBom } from '../bom';
import { generateGeometry, type Part3D } from '../geometry';
import { packSheets } from '../packer';
import { WARDROBE_PRESETS } from '../presets';
import { WardrobeSpecSchema } from '../types';

function overlapVolume(a: Part3D, b: Part3D): number {
  const [ax, ay, az] = a.position;
  const [aw, ah, ad] = a.size;
  const [bx, by, bz] = b.position;
  const [bw, bh, bd] = b.size;
  const ox = Math.min(ax + aw / 2, bx + bw / 2) - Math.max(ax - aw / 2, bx - bw / 2);
  const oy = Math.min(ay + ah / 2, by + bh / 2) - Math.max(ay - ah / 2, by - bh / 2);
  const oz = Math.min(az + ad / 2, bz + bd / 2) - Math.max(az - ad / 2, bz - bd / 2);
  if (ox <= 0 || oy <= 0 || oz <= 0) {
    return 0;
  }
  return ox * oy * oz;
}

describe('WARDROBE_PRESETS', () => {
  it('defines all three required presets', () => {
    expect(WARDROBE_PRESETS.map((p) => p.name)).toEqual([
      '6x7 ft master',
      '4x7 ft two-door',
      '8x7 ft hinged family',
    ]);
  });

  for (const preset of WARDROBE_PRESETS) {
    it(`preset "${preset.name}" passes schema, has 0 errors, 0 unplaced panels, 0 3D overlaps, and valid BOM`, () => {
      const parsed = WardrobeSpecSchema.parse(preset.spec);
      const geometry = generateGeometry(parsed);

      const errorWarnings = geometry.warnings.filter((w) => w.severity === 'error');
      expect(errorWarnings).toEqual([]);

      const packResult = packSheets(geometry.cutPanels, { sheetSize: parsed.sheetSize });
      expect(packResult.unplaced).toEqual([]);

      for (let i = 0; i < geometry.parts3D.length; i += 1) {
        for (let j = i + 1; j < geometry.parts3D.length; j += 1) {
          const vol = overlapVolume(geometry.parts3D[i], geometry.parts3D[j]);
          expect(
            vol,
            `Overlap between ${geometry.parts3D[i].id} and ${geometry.parts3D[j].id}`,
          ).toBe(0);
        }
      }

      const bom = generateBom(parsed, geometry, packResult);
      expect(bom.totalInr).toBeGreaterThan(0);
      expect(bom.laminateAreaLabel).toBe('estimate');
      expect(bom.ratesDisclaimer).toBe('sample rates, not market rates');
      const sum =
        Math.round(bom.lineItems.reduce((acc, item) => acc + item.amountInr, 0) * 100) / 100;
      expect(bom.totalInr).toBe(sum);
    });
  }
});
