import { describe, expect, it } from 'vitest';
import { DEFAULT_EDGE_TRIM_MM, DEFAULT_KERF_MM } from '../constants';
import { generateGeometry, type CutPanel } from '../geometry';
import {
  packNaiveBaseline,
  packSheets,
  theoreticalMinSheets,
  type PackResult,
  type PlacedPiece,
} from '../packer';

function makePanel(overrides: Partial<CutPanel> & { id: string }): CutPanel {
  return {
    thicknessMm: 18,
    widthMm: 500,
    heightMm: 400,
    label: overrides.id,
    canRotate: false,
    edgeBandMm: 0,
    role: 'shelf',
    ...overrides,
  };
}

function assertSheetInvariants(result: PackResult): void {
  const minX = result.edgeTrimMm;
  const minY = result.edgeTrimMm;
  const maxX = result.sheetWidthMm - result.edgeTrimMm;
  const maxY = result.sheetHeightMm - result.edgeTrimMm;

  for (const group of Object.values(result.byThickness)) {
    for (const sheet of group.sheets) {
      expect(sheet.thicknessMm).toBe(group.thicknessMm);
      const pieces = sheet.placements;

      for (const p of pieces) {
        expect(p.thicknessMm).toBe(group.thicknessMm);
        expect(p.x).toBeGreaterThanOrEqual(minX);
        expect(p.y).toBeGreaterThanOrEqual(minY);
        expect(p.x + p.widthMm).toBeLessThanOrEqual(maxX);
        expect(p.y + p.heightMm).toBeLessThanOrEqual(maxY);
      }

      for (let i = 0; i < pieces.length; i += 1) {
        for (let j = i + 1; j < pieces.length; j += 1) {
          assertPairNoOverlapAndKerf(pieces[i], pieces[j], result.kerfMm);
        }
      }

      const used = pieces.reduce((s, p) => s + p.widthMm * p.heightMm, 0);
      expect(sheet.usedAreaMm2).toBe(used);
      expect(sheet.wasteAreaMm2).toBe(sheet.usableAreaMm2 - used);
      expect(sheet.utilization).toBeCloseTo(used / sheet.usableAreaMm2, 10);
    }

    expect(group.placedAreaMm2 + group.unplacedAreaMm2).toBe(group.totalPieceAreaMm2);
  }
}

function assertPairNoOverlapAndKerf(a: PlacedPiece, b: PlacedPiece, kerfMm: number): void {
  const xOverlap = Math.min(a.x + a.widthMm, b.x + b.widthMm) - Math.max(a.x, b.x);
  const yOverlap = Math.min(a.y + a.heightMm, b.y + b.heightMm) - Math.max(a.y, b.y);

  // Never overlap
  expect(xOverlap > 0 && yOverlap > 0, `Overlap between ${a.id} and ${b.id}`).toBe(false);

  // If projections overlap along one axis, gap along the orthogonal axis must be >= kerfMm
  if (yOverlap > 0) {
    const xGap = Math.max(b.x - (a.x + a.widthMm), a.x - (b.x + b.widthMm));
    expect(xGap, `X kerf gap between ${a.id} and ${b.id}`).toBeGreaterThanOrEqual(kerfMm);
  }
  if (xOverlap > 0) {
    const yGap = Math.max(b.y - (a.y + a.heightMm), a.y - (b.y + b.heightMm));
    expect(yGap, `Y kerf gap between ${a.id} and ${b.id}`).toBeGreaterThanOrEqual(kerfMm);
  }
}

describe('packSheets', () => {
  it('uses default kerf and edge trim constants', () => {
    const result = packSheets({ 18: [makePanel({ id: 'p1', widthMm: 500, heightMm: 400 })] });
    expect(result.kerfMm).toBe(DEFAULT_KERF_MM);
    expect(result.edgeTrimMm).toBe(DEFAULT_EDGE_TRIM_MM);
    expect(result.usableWidthMm).toBe(2440 - 2 * DEFAULT_EDGE_TRIM_MM);
    expect(result.usableHeightMm).toBe(1220 - 2 * DEFAULT_EDGE_TRIM_MM);
    assertSheetInvariants(result);
  });

  it('maintains exact kerf gap between adjacent pieces (horizontal and vertical)', () => {
    // 100x50 sheet, trim=0, kerf=4 -> place two 40x50 pieces side by side: gap must be exactly 4
    const sideBySide = packSheets(
      {
        18: [
          makePanel({ id: 'a', widthMm: 40, heightMm: 50 }),
          makePanel({ id: 'b', widthMm: 40, heightMm: 50 }),
        ],
      },
      { sheetWidthMm: 100, sheetHeightMm: 50, edgeTrimMm: 0, kerfMm: 4 },
    );
    expect(sideBySide.totalSheets).toBe(1);
    const [p1, p2] = sideBySide.byThickness[18].sheets[0].placements.sort((u, v) => u.x - v.x);
    expect(p2.x - (p1.x + p1.widthMm)).toBe(4);
    assertSheetInvariants(sideBySide);

    // 50x100 sheet, trim=0, kerf=4 -> place two 50x40 pieces stacked: gap must be exactly 4
    const stacked = packSheets(
      {
        18: [
          makePanel({ id: 'a', widthMm: 50, heightMm: 40 }),
          makePanel({ id: 'b', widthMm: 50, heightMm: 40 }),
        ],
      },
      { sheetWidthMm: 50, sheetHeightMm: 100, edgeTrimMm: 0, kerfMm: 4 },
    );
    expect(stacked.totalSheets).toBe(1);
    const [s1, s2] = stacked.byThickness[18].sheets[0].placements.sort((u, v) => u.y - v.y);
    expect(s2.y - (s1.y + s1.heightMm)).toBe(4);
    assertSheetInvariants(stacked);
  });

  it('handles oversized panels and respects canRotate without infinite loops', () => {
    const result = packSheets(
      {
        18: [
          makePanel({ id: 'too-big', widthMm: 3000, heightMm: 500, canRotate: true }),
          makePanel({ id: 'needs-rot-blocked', widthMm: 600, heightMm: 1500, canRotate: false }),
          makePanel({ id: 'needs-rot-ok', widthMm: 600, heightMm: 1500, canRotate: true }),
          makePanel({ id: 'normal', widthMm: 500, heightMm: 400, canRotate: false }),
        ],
      },
      { sheetSize: '2440x1220', edgeTrimMm: 10, kerfMm: 4 },
    );

    const unplacedIds = result.unplaced.map((p) => p.id).sort();
    expect(unplacedIds).toEqual(['needs-rot-blocked', 'too-big']);

    const placed = result.byThickness[18].sheets.flatMap((s) => s.placements);
    const rotatedPiece = placed.find((p) => p.id === 'needs-rot-ok');
    expect(rotatedPiece?.rotated).toBe(true);
    expect(rotatedPiece?.widthMm).toBe(1500);
    expect(rotatedPiece?.heightMm).toBe(600);

    const normalPiece = placed.find((p) => p.id === 'normal');
    expect(normalPiece?.rotated).toBe(false);
    assertSheetInvariants(result);
  });

  it('isolates thickness groups and never mixes 18mm and 6mm panels on the same sheet', () => {
    const result = packSheets({
      18: [makePanel({ id: 'p18', thicknessMm: 18, widthMm: 500, heightMm: 400 })],
      6: [makePanel({ id: 'p6', thicknessMm: 6, widthMm: 500, heightMm: 400, role: 'back' })],
    });

    expect(result.totalSheets).toBe(2);
    expect(result.byThickness[18].sheets).toHaveLength(1);
    expect(result.byThickness[6].sheets).toHaveLength(1);
    assertSheetInvariants(result);
  });

  it('is deterministic across repeat runs and shuffled input orders', () => {
    const panels = [
      makePanel({ id: 'p1', widthMm: 800, heightMm: 500 }),
      makePanel({ id: 'p2', widthMm: 800, heightMm: 400, canRotate: true }),
      makePanel({ id: 'p3', widthMm: 600, heightMm: 550 }),
      makePanel({ id: 'p4', widthMm: 1200, heightMm: 300, canRotate: true }),
      makePanel({ id: 'p5', widthMm: 450, heightMm: 450 }),
    ];
    const reversed = [...panels].reverse();
    const shuffled = [panels[3], panels[0], panels[4], panels[1], panels[2]];

    const run1 = packSheets({ 18: panels });
    const run2 = packSheets({ 18: panels });
    const run3 = packSheets({ 18: reversed });
    const run4 = packSheets({ 18: shuffled });

    expect(run2).toEqual(run1);
    expect(run3).toEqual(run1);
    expect(run4).toEqual(run1);
    assertSheetInvariants(run1);
  });

  it('packs real generateGeometry output cleanly and conserves total area', () => {
    const geometry = generateGeometry({
      widthMm: 1800,
      heightMm: 2100,
      depthMm: 550,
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
            id: 'left-col',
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
    });

    const packed = packSheets(geometry.cutPanels, { sheetSize: '2440x1220' });
    assertSheetInvariants(packed);
    // Back panel auto-splits into two 2064x882 strips so ALL panels place cleanly
    expect(packed.unplaced).toHaveLength(0);
    expect(packed.byThickness[6].unplaced).toHaveLength(0);
    expect(packed.byThickness[18].unplaced).toHaveLength(0);
    expect(packed.byThickness[18].sheets.length).toBeGreaterThanOrEqual(
      packed.byThickness[18].theoreticalMinSheets,
    );
    expect(packed.byThickness[6].sheets.length).toBeGreaterThanOrEqual(
      packed.byThickness[6].theoreticalMinSheets,
    );
  });

  it('throws on invalid options producing non-positive usable sheet dimensions', () => {
    expect(() =>
      packSheets({ 18: [] }, { sheetWidthMm: 100, sheetHeightMm: 100, edgeTrimMm: 50 }),
    ).toThrow();
    expect(() => packSheets({ 18: [] }, { kerfMm: -1 })).toThrow();
    expect(() => packSheets({ 18: [] }, { edgeTrimMm: -2 })).toThrow();
  });
});

describe('packNaiveBaseline', () => {
  it('packs sequentially in strips with no rotation, honoring bounds, kerf, and area conservation', () => {
    const panels = [
      makePanel({ id: 'p1', widthMm: 1000, heightMm: 500, canRotate: true }),
      makePanel({ id: 'p2', widthMm: 1000, heightMm: 450, canRotate: true }),
      makePanel({ id: 'p3', widthMm: 800, heightMm: 600, canRotate: true }),
      makePanel({ id: 'rot-only', widthMm: 600, heightMm: 1500, canRotate: true }),
    ];

    const baseline = packNaiveBaseline({ 18: panels }, { sheetSize: '2440x1220' });
    assertSheetInvariants(baseline);

    // No rotation allowed in naive baseline -> rot-only goes to unplaced
    expect(baseline.unplaced.map((p) => p.id)).toEqual(['rot-only']);
    for (const p of baseline.byThickness[18].sheets.flatMap((s) => s.placements)) {
      expect(p.rotated).toBe(false);
    }
  });
});

describe('theoreticalMinSheets', () => {
  it('returns ceil(totalArea / usableSheetAreaMm2) and 0 for empty input', () => {
    expect(theoreticalMinSheets([], 2420 * 1200)).toBe(0);

    const panels = [
      makePanel({ id: 'a', widthMm: 1000, heightMm: 1000 }),
      makePanel({ id: 'b', widthMm: 1000, heightMm: 1000 }),
      makePanel({ id: 'c', widthMm: 500, heightMm: 1000 }),
    ];
    expect(theoreticalMinSheets(panels, 2_000_000)).toBe(2);
    expect(theoreticalMinSheets(panels, 2_500_000)).toBe(1);
    expect(theoreticalMinSheets(panels, 1_000_000)).toBe(3);
  });

  it('throws on non-positive or non-finite usable sheet area', () => {
    expect(() => theoreticalMinSheets([], 0)).toThrow();
    expect(() => theoreticalMinSheets([], -100)).toThrow();
    expect(() => theoreticalMinSheets([], Number.NaN)).toThrow();
    expect(() => theoreticalMinSheets([], Number.POSITIVE_INFINITY)).toThrow();
  });
});
