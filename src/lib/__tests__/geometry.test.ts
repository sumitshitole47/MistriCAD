import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EDGE_TRIM_MM,
  MAX_DOOR_LEAF_WIDTH_MM,
  MAX_SHELF_SPAN_MM,
  MAX_SINGLE_DOOR_MM,
  MIN_HANGING_DEPTH_MM,
  SHEET_SIZES_MM,
} from '../constants';
import { generateGeometry, type Part3D } from '../geometry';
import type { WardrobeSpec } from '../types';

function makeSpec(overrides: Partial<WardrobeSpec> = {}): WardrobeSpec {
  return {
    widthMm: 1800,
    heightMm: 2100,
    depthMm: 550,
    boardThicknessMm: 18,
    backThicknessMm: 6,
    plywoodGrade: 'BWP',
    sheetSize: '2440x1220',
    root: {
      id: 'root-split',
      nodeType: 'split',
      dir: 'V',
      ratios: [1, 1],
      children: [
        { id: 'bay-left', nodeType: 'bay', content: 'hanging', count: 0, door: 'none' },
        { id: 'bay-right', nodeType: 'bay', content: 'shelves', count: 0, door: 'none' },
      ],
    },
    assumptions: [],
    ...overrides,
  };
}

function getBox(part: Part3D) {
  const [cx, cy, cz] = part.position;
  const [w, h, d] = part.size;
  return {
    x0: cx - w / 2,
    x1: cx + w / 2,
    y0: cy - h / 2,
    y1: cy + h / 2,
    z0: cz - d / 2,
    z1: cz + d / 2,
  };
}

function overlapVolume(a: Part3D, b: Part3D): number {
  const ba = getBox(a);
  const bb = getBox(b);
  const ox = Math.min(ba.x1, bb.x1) - Math.max(ba.x0, bb.x0);
  const oy = Math.min(ba.y1, bb.y1) - Math.max(ba.y0, bb.y0);
  const oz = Math.min(ba.z1, bb.z1) - Math.max(ba.z0, bb.z0);
  if (ox <= 0 || oy <= 0 || oz <= 0) {
    return 0;
  }
  return ox * oy * oz;
}

describe('generateGeometry', () => {
  it('matches golden hand-computed dimensions for 1800x2100x550 wardrobe with 1 vertical divider', () => {
    const result = generateGeometry(makeSpec());

    const panels18 = result.cutPanels[18];
    const panels6 = result.cutPanels[6];
    expect(panels18).toBeDefined();
    expect(panels6).toBeDefined();
    expect(Object.keys(result.cutPanels).sort()).toEqual(['18', '6']);

    const sides = panels18.filter((p) => p.id === 'carcass-left' || p.id === 'carcass-right');
    expect(sides).toHaveLength(2);
    for (const s of sides) {
      expect(s.widthMm).toBe(2100);
      expect(s.heightMm).toBe(550);
      expect(s.thicknessMm).toBe(18);
    }

    const topBottom = panels18.filter((p) => p.id === 'carcass-top' || p.id === 'carcass-bottom');
    expect(topBottom).toHaveLength(2);
    for (const tb of topBottom) {
      expect(tb.widthMm).toBe(1764);
      expect(tb.heightMm).toBe(550);
      expect(tb.thicknessMm).toBe(18);
    }

    const dividers = panels18.filter((p) => p.role === 'divider');
    expect(dividers).toHaveLength(1);
    expect(dividers[0].widthMm).toBe(2064);
    expect(dividers[0].heightMm).toBe(544);
    expect(dividers[0].thicknessMm).toBe(18);

    const backs = panels6.filter((p) => p.role === 'back');
    expect(backs).toHaveLength(2);
    for (const back of backs) {
      expect(back.widthMm).toBe(2064);
      expect(back.heightMm).toBe(882);
      expect(back.thicknessMm).toBe(6);
      expect(back.canRotate).toBe(true);
      expect(back.edgeBandMm).toBe(0);
    }

    expect(result.bays.map((b) => b.widthMm)).toEqual([873, 873]);
  });

  it('emits EXCEEDS_USABLE_SHEET error when back panel or carcass height exceeds usable sheet length', () => {
    const result = generateGeometry(
      makeSpec({
        widthMm: 1800,
        heightMm: 2500, // internalHeight 2464 > usable long side 2420
        depthMm: 550,
      }),
    );

    const oversizedErrors = result.warnings.filter(
      (w) => w.code === 'EXCEEDS_USABLE_SHEET' && w.severity === 'error',
    );
    expect(oversizedErrors.length).toBeGreaterThan(0);
    expect(oversizedErrors.some((w) => w.partId?.startsWith('back-panel'))).toBe(true);
    expect(oversizedErrors.some((w) => w.partId === 'carcass-left')).toBe(true);
  });

  it('splits hinged doors into 2 leaves when bayWidth > MAX_SINGLE_DOOR_MM and keeps 1 leaf otherwise', () => {
    // 1800 wardrobe with 2 equal bays => 873mm > 600mm => 2 leaves each
    const wide = generateGeometry(
      makeSpec({
        root: {
          id: 'bay-wide',
          nodeType: 'bay',
          content: 'hanging',
          count: 1,
          door: 'hinged',
        },
        widthMm: 800, // internal 764 > MAX_SINGLE_DOOR_MM (600)
      }),
    );
    expect(MAX_SINGLE_DOOR_MM).toBe(600);
    const wideDoors = wide.parts3D.filter((p) => p.role === 'door');
    expect(wideDoors).toHaveLength(2);
    expect(wideDoors.map((d) => d.hingeSide)).toEqual(['left', 'right']);
    expect(wideDoors[0].size[0]).toBe(wideDoors[1].size[0]);

    const narrow = generateGeometry(
      makeSpec({
        widthMm: 636, // internal 600 === MAX_SINGLE_DOOR_MM => 1 leaf
        root: {
          id: 'bay-narrow',
          nodeType: 'bay',
          content: 'hanging',
          count: 1,
          door: 'hinged',
        },
      }),
    );
    const narrowDoors = narrow.parts3D.filter((p) => p.role === 'door');
    expect(narrowDoors).toHaveLength(1);
    expect(narrowDoors[0].hingeSide).toBe('left');
    expect(narrowDoors[0].size[0]).toBe(600);
  });

  it('generates shelves, drawers (18mm front/sides/back + 6mm bottom), and 3D-only hanging rod', () => {
    const result = generateGeometry(
      makeSpec({
        root: {
          id: 'main',
          nodeType: 'split',
          dir: 'V',
          ratios: [1, 1],
          children: [
            {
              id: 'hang-col',
              nodeType: 'bay',
              content: 'hanging',
              count: 1,
              door: 'hinged',
            },
            {
              id: 'right-col',
              nodeType: 'split',
              dir: 'H',
              ratios: [1, 1],
              children: [
                { id: 'shelf-bay', nodeType: 'bay', content: 'shelves', count: 3, door: 'none' },
                { id: 'drawer-bay', nodeType: 'bay', content: 'drawers', count: 2, door: 'none' },
              ],
            },
          ],
        },
      }),
    );

    const panels18 = result.cutPanels[18];
    const panels6 = result.cutPanels[6];

    // 3 shelves
    const shelves = panels18.filter((p) => p.role === 'shelf');
    expect(shelves).toHaveLength(3);

    // 2 drawers => 2 fronts (18mm), 4 sides (18mm), 2 backs (18mm), 2 bottoms (6mm)
    expect(panels18.filter((p) => p.role === 'drawer_front')).toHaveLength(2);
    expect(panels18.filter((p) => p.role === 'drawer_box')).toHaveLength(6);
    expect(panels6.filter((p) => p.role === 'drawer_box')).toHaveLength(2);

    // Hanging rod is in parts3D only, NOT in cutPanels
    expect(result.parts3D.filter((p) => p.role === 'rod')).toHaveLength(1);
    const allCutPanels = Object.values(result.cutPanels).flat();
    expect(allCutPanels.some((p) => (p.role as string) === 'rod')).toBe(false);

    // Doors are non-rotatable and carry full perimeter edge banding
    const doorPanels = panels18.filter((p) => p.role === 'door');
    expect(doorPanels.length).toBeGreaterThan(0);
    for (const dp of doorPanels) {
      expect(dp.canRotate).toBe(false);
      expect(dp.edgeBandMm).toBe(2 * (dp.widthMm + dp.heightMm));
    }

    // Back panel and drawer bottoms are rotatable with 0 edgeBandMm
    for (const p of panels6) {
      expect(p.canRotate).toBe(true);
      expect(p.edgeBandMm).toBe(0);
    }
  });

  it('supports nested H and V splits up to depth 3', () => {
    const result = generateGeometry(
      makeSpec({
        widthMm: 2000,
        heightMm: 2200,
        depthMm: 600,
        root: {
          id: 'd1',
          nodeType: 'split',
          dir: 'V',
          ratios: [1, 1],
          children: [
            { id: 'b-left', nodeType: 'bay', content: 'hanging', count: 2, door: 'hinged' },
            {
              id: 'd2',
              nodeType: 'split',
              dir: 'H',
              ratios: [1, 1],
              children: [
                { id: 'b-top', nodeType: 'bay', content: 'shelves', count: 2, door: 'hinged' },
                {
                  id: 'd3',
                  nodeType: 'split',
                  dir: 'V',
                  ratios: [1, 1],
                  children: [
                    { id: 'b-bl', nodeType: 'bay', content: 'drawers', count: 2, door: 'none' },
                    { id: 'b-br', nodeType: 'bay', content: 'shelves', count: 1, door: 'none' },
                  ],
                },
              ],
            },
          ],
        },
      }),
    );

    expect(result.bays).toHaveLength(4);
    expect(result.parts3D.filter((p) => p.role === 'divider')).toHaveLength(3);
    expect(result.parts3D.filter((p) => p.role === 'rod')).toHaveLength(2);
  });

  it('produces zero 3D AABB overlaps across a complex wardrobe with all part roles', () => {
    const result = generateGeometry(
      makeSpec({
        widthMm: 1800,
        heightMm: 2100,
        depthMm: 600,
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
                { id: 'drawers', nodeType: 'bay', content: 'drawers', count: 3, door: 'hinged' },
              ],
            },
            {
              id: 'right-col',
              nodeType: 'bay',
              content: 'shelves',
              count: 4,
              door: 'hinged',
            },
          ],
        },
      }),
    );

    const parts = result.parts3D;
    for (let i = 0; i < parts.length; i += 1) {
      for (let j = i + 1; j < parts.length; j += 1) {
        const vol = overlapVolume(parts[i], parts[j]);
        expect(vol, `Overlap between ${parts[i].id} and ${parts[j].id}`).toBe(0);
      }
    }
  });

  it('emits all 4 warning/error conditions', () => {
    const sheet = SHEET_SIZES_MM['2440x1220'];
    const usableW = sheet.widthMm - 2 * DEFAULT_EDGE_TRIM_MM;
    expect(usableW).toBe(2420);

    // 1) Oversized panel error (carcass height 2500 > 2420)
    // 2) Shelf span warning (internalWidth 1300 > MAX_SHELF_SPAN_MM 900)
    // 3) Door leaf width warning (paired leaves (1300 - 2) / 2 = 649 > MAX_DOOR_LEAF_WIDTH_MM 600)
    // 4) Hanging depth warning (internalDepth 444 < MIN_HANGING_DEPTH_MM 500)
    const result = generateGeometry(
      makeSpec({
        widthMm: 1336, // internal 1300
        heightMm: 2500, // exceeds 2420 usable sheet length
        depthMm: 450, // internal 444 < 500
        root: {
          id: 'split-warn',
          nodeType: 'split',
          dir: 'H',
          ratios: [1, 1],
          children: [
            { id: 'wide-shelf', nodeType: 'bay', content: 'shelves', count: 2, door: 'hinged' },
            { id: 'shallow-hang', nodeType: 'bay', content: 'hanging', count: 1, door: 'none' },
          ],
        },
      }),
    );

    const oversized = result.warnings.find((w) => w.code === 'EXCEEDS_USABLE_SHEET');
    expect(oversized?.severity).toBe('error');

    const shelfSpan = result.warnings.find((w) => w.code === 'SHELF_SPAN_EXCEEDED');
    expect(shelfSpan?.severity).toBe('warning');
    expect(MAX_SHELF_SPAN_MM).toBe(900);

    const doorWidth = result.warnings.find((w) => w.code === 'DOOR_LEAF_TOO_WIDE');
    expect(doorWidth?.severity).toBe('warning');
    expect(MAX_DOOR_LEAF_WIDTH_MM).toBe(600);

    const hangingDepth = result.warnings.find((w) => w.code === 'HANGING_DEPTH_BELOW_MIN');
    expect(hangingDepth?.severity).toBe('warning');
    expect(MIN_HANGING_DEPTH_MM).toBe(500);
  });

  it('is deterministic across repeat calls and produces unique panel/part ids', () => {
    const spec = makeSpec({
      root: {
        id: 'root',
        nodeType: 'split',
        dir: 'V',
        ratios: [1, 2],
        children: [
          { id: 'a', nodeType: 'bay', content: 'drawers', count: 2, door: 'hinged' },
          { id: 'b', nodeType: 'bay', content: 'shelves', count: 3, door: 'hinged' },
        ],
      },
    });
    const first = generateGeometry(spec);
    const second = generateGeometry(spec);
    expect(second).toEqual(first);

    const cutIds = Object.values(first.cutPanels)
      .flat()
      .map((p) => p.id);
    expect(new Set(cutIds).size).toBe(cutIds.length);

    const partIds = first.parts3D.map((p) => p.id);
    expect(new Set(partIds).size).toBe(partIds.length);
  });
});
