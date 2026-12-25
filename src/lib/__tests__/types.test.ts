import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BACK_THICKNESS_MM,
  DEFAULT_BOARD_THICKNESS_MM,
  MAX_SPLIT_DEPTH,
} from '../constants';
import {
  AssumptionSchema,
  LayoutNodeSchema,
  WardrobeSpecSchema,
  type LayoutNode,
  type WardrobeSpecInput,
} from '../types';

function makeBay(id: string) {
  return {
    id,
    nodeType: 'bay' as const,
    content: 'shelves' as const,
    count: 3,
    door: 'hinged' as const,
  };
}

function makeBaseSpec(overrides: Partial<WardrobeSpecInput> = {}): WardrobeSpecInput {
  return {
    widthMm: 1800,
    heightMm: 2100,
    depthMm: 600,
    plywoodGrade: 'BWP',
    sheetSize: '2440x1220',
    root: makeBay('bay-root'),
    ...overrides,
  };
}

function buildNestedSplits(depth: number): LayoutNode {
  if (depth === 0) {
    return makeBay('leaf-bay');
  }
  return {
    id: `split-depth-${depth}`,
    nodeType: 'split',
    dir: depth % 2 === 0 ? 'V' : 'H',
    ratios: [1, 1],
    children: [buildNestedSplits(depth - 1), makeBay(`sibling-${depth}`)],
  };
}

describe('WardrobeSpecSchema', () => {
  it('parses a valid spec and applies default thicknesses and assumptions', () => {
    const parsed = WardrobeSpecSchema.parse(makeBaseSpec());

    expect(parsed.boardThicknessMm).toBe(DEFAULT_BOARD_THICKNESS_MM);
    expect(parsed.boardThicknessMm).toBe(18);
    expect(parsed.backThicknessMm).toBe(DEFAULT_BACK_THICKNESS_MM);
    expect(parsed.backThicknessMm).toBe(6);
    expect(parsed.assumptions).toEqual([]);
  });

  it('accepts all allowed plywood grades, sheet sizes, bay contents, and door types', () => {
    const grades = ['BWP', 'BWR', 'MR', 'MDF'] as const;
    const sheets = ['2440x1220', '2135x1220'] as const;
    const contents = ['shelves', 'drawers', 'hanging'] as const;
    const doors = ['none', 'hinged'] as const;

    for (const plywoodGrade of grades) {
      for (const sheetSize of sheets) {
        const spec = makeBaseSpec({ plywoodGrade, sheetSize });
        expect(WardrobeSpecSchema.safeParse(spec).success).toBe(true);
      }
    }

    for (const content of contents) {
      for (const door of doors) {
        const spec = makeBaseSpec({
          root: { id: 'b', nodeType: 'bay', content, count: 0, door },
        });
        expect(WardrobeSpecSchema.safeParse(spec).success).toBe(true);
      }
    }
  });

  it('rejects sliding doors', () => {
    const result = WardrobeSpecSchema.safeParse(
      makeBaseSpec({
        root: {
          id: 'bay-1',
          nodeType: 'bay',
          content: 'hanging',
          count: 1,
          door: 'sliding' as 'hinged',
        },
      }),
    );
    expect(result.success).toBe(false);
  });

  it('rejects open bay content', () => {
    const result = WardrobeSpecSchema.safeParse(
      makeBaseSpec({
        root: {
          id: 'bay-1',
          nodeType: 'bay',
          content: 'open' as 'shelves',
          count: 2,
          door: 'none',
        },
      }),
    );
    expect(result.success).toBe(false);
  });

  it('rejects unknown/forbidden extra fields such as plinth and finish', () => {
    const withPlinth = WardrobeSpecSchema.safeParse({
      ...makeBaseSpec(),
      plinthHeightMm: 100,
    });
    expect(withPlinth.success).toBe(false);

    const withFinish = WardrobeSpecSchema.safeParse({
      ...makeBaseSpec(),
      finish: 'laminate',
    });
    expect(withFinish.success).toBe(false);

    const bayWithExtra = WardrobeSpecSchema.safeParse(
      makeBaseSpec({
        root: {
          ...makeBay('bay-1'),
          finish: 'matte',
        } as unknown as LayoutNode,
      }),
    );
    expect(bayWithExtra.success).toBe(false);

    const splitWithExtra = WardrobeSpecSchema.safeParse(
      makeBaseSpec({
        root: {
          id: 's1',
          nodeType: 'split',
          dir: 'H',
          ratios: [1],
          children: [makeBay('b1')],
          plinth: true,
        } as unknown as LayoutNode,
      }),
    );
    expect(splitWithExtra.success).toBe(false);
  });

  it('rejects non-positive and non-integer dimensions', () => {
    expect(WardrobeSpecSchema.safeParse(makeBaseSpec({ widthMm: 0 })).success).toBe(false);
    expect(WardrobeSpecSchema.safeParse(makeBaseSpec({ heightMm: -2100 })).success).toBe(false);
    expect(WardrobeSpecSchema.safeParse(makeBaseSpec({ depthMm: 600.5 })).success).toBe(false);
    expect(WardrobeSpecSchema.safeParse(makeBaseSpec({ boardThicknessMm: 18.2 })).success).toBe(
      false,
    );
    expect(WardrobeSpecSchema.safeParse(makeBaseSpec({ backThicknessMm: 0 })).success).toBe(false);
    expect(WardrobeSpecSchema.safeParse(makeBaseSpec({ widthMm: Number.NaN })).success).toBe(false);
    expect(
      WardrobeSpecSchema.safeParse(makeBaseSpec({ heightMm: Number.POSITIVE_INFINITY })).success,
    ).toBe(false);
  });

  it('rejects ratios.length !== children.length and invalid ratios/children', () => {
    const mismatch = WardrobeSpecSchema.safeParse(
      makeBaseSpec({
        root: {
          id: 's1',
          nodeType: 'split',
          dir: 'H',
          ratios: [1, 2, 3],
          children: [makeBay('b1'), makeBay('b2')],
        },
      }),
    );
    expect(mismatch.success).toBe(false);

    const emptyChildren = WardrobeSpecSchema.safeParse(
      makeBaseSpec({
        root: {
          id: 's1',
          nodeType: 'split',
          dir: 'H',
          ratios: [],
          children: [],
        },
      }),
    );
    expect(emptyChildren.success).toBe(false);

    const nonPositiveRatio = WardrobeSpecSchema.safeParse(
      makeBaseSpec({
        root: {
          id: 's1',
          nodeType: 'split',
          dir: 'V',
          ratios: [1, 0],
          children: [makeBay('b1'), makeBay('b2')],
        },
      }),
    );
    expect(nonPositiveRatio.success).toBe(false);

    const infiniteRatio = WardrobeSpecSchema.safeParse(
      makeBaseSpec({
        root: {
          id: 's1',
          nodeType: 'split',
          dir: 'V',
          ratios: [1, Number.POSITIVE_INFINITY],
          children: [makeBay('b1'), makeBay('b2')],
        },
      }),
    );
    expect(infiniteRatio.success).toBe(false);
  });

  it('accepts split depth equal to MAX_SPLIT_DEPTH and rejects depth > MAX_SPLIT_DEPTH', () => {
    expect(MAX_SPLIT_DEPTH).toBe(3);

    const depth0 = buildNestedSplits(0);
    const depth1 = buildNestedSplits(1);
    const depth2 = buildNestedSplits(2);
    const depth3 = buildNestedSplits(MAX_SPLIT_DEPTH);
    const depth4 = buildNestedSplits(MAX_SPLIT_DEPTH + 1);

    expect(LayoutNodeSchema.safeParse(depth0).success).toBe(true);
    expect(LayoutNodeSchema.safeParse(depth1).success).toBe(true);
    expect(LayoutNodeSchema.safeParse(depth2).success).toBe(true);
    expect(LayoutNodeSchema.safeParse(depth3).success).toBe(true);
    expect(LayoutNodeSchema.safeParse(depth4).success).toBe(false);

    expect(WardrobeSpecSchema.safeParse(makeBaseSpec({ root: depth3 })).success).toBe(true);
    expect(WardrobeSpecSchema.safeParse(makeBaseSpec({ root: depth4 })).success).toBe(false);
  });

  it('validates negative or non-integer bay count rejection', () => {
    expect(
      WardrobeSpecSchema.safeParse(
        makeBaseSpec({
          root: { id: 'b', nodeType: 'bay', content: 'drawers', count: -1, door: 'none' },
        }),
      ).success,
    ).toBe(false);
    expect(
      WardrobeSpecSchema.safeParse(
        makeBaseSpec({
          root: { id: 'b', nodeType: 'bay', content: 'drawers', count: 1.5, door: 'none' },
        }),
      ).success,
    ).toBe(false);
  });
});

describe('AssumptionSchema', () => {
  it('accepts valid assumptions for all allowed sources', () => {
    const sources = ['voice', 'sketch', 'default'] as const;
    for (const source of sources) {
      const parsed = AssumptionSchema.parse({
        field: 'depthMm',
        assumedValue: 600,
        reason: 'Standard wardrobe depth assumed',
        source,
        confirmed: false,
      });
      expect(parsed.source).toBe(source);
    }
  });

  it('rejects invalid source, missing fields, or extra fields', () => {
    expect(
      AssumptionSchema.safeParse({
        field: 'depthMm',
        assumedValue: 600,
        reason: 'Standard depth',
        source: 'guess',
        confirmed: false,
      }).success,
    ).toBe(false);

    expect(
      AssumptionSchema.safeParse({
        field: '',
        assumedValue: 600,
        reason: 'Empty field',
        source: 'default',
        confirmed: false,
      }).success,
    ).toBe(false);

    expect(
      AssumptionSchema.safeParse({
        field: 'depthMm',
        assumedValue: 600,
        reason: 'Extra prop',
        source: 'default',
        confirmed: true,
        extra: 'nope',
      }).success,
    ).toBe(false);
  });
});
