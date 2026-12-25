import type { Schema } from '@google/genai';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BACK_THICKNESS_MM,
  DEFAULT_BOARD_THICKNESS_MM,
  MAX_SPLIT_DEPTH,
} from '../constants';
import {
  AiParseOutputSchema,
  PARSE_RESPONSE_SCHEMA,
  PARSE_SYSTEM_PROMPT,
  mapAiOutputToWardrobeSpec,
  type AiBayNode,
  type AiLayoutNode,
  type AiParseOutput,
} from '../parseMapper';
import { WardrobeSpecSchema } from '../types';

function makeBay(overrides: Partial<AiBayNode> = {}): AiBayNode {
  return {
    nodeType: 'bay',
    content: 'shelves',
    count: 3,
    door: 'hinged',
    ...overrides,
  };
}

function makeBasePayload(overrides: Partial<AiParseOutput> = {}): AiParseOutput {
  return {
    dimensions: {
      width: { value: 6, unit: 'ft' },
      height: { value: 84, unit: 'in' },
      depth: { value: 60, unit: 'cm' },
    },
    plywoodGrade: 'BWP',
    sheetSize: '2440x1220',
    layout: {
      nodeType: 'split',
      dir: 'V',
      ratios: [1, 1],
      children: [
        makeBay({ content: 'hanging', count: 1, door: 'hinged' }),
        {
          nodeType: 'split',
          dir: 'H',
          ratios: [2, 1],
          children: [
            makeBay({ content: 'shelves', count: 3, door: 'hinged' }),
            makeBay({ content: 'drawers', count: 2, door: 'none' }),
          ],
        },
      ],
    },
    assumptions: [],
    ...overrides,
  };
}

function buildNestedAiSplits(depth: number): AiLayoutNode {
  if (depth === 0) {
    return makeBay();
  }
  return {
    nodeType: 'split',
    dir: depth % 2 === 0 ? 'V' : 'H',
    ratios: [1, 1],
    children: [buildNestedAiSplits(depth - 1), makeBay()],
  };
}

describe('mapAiOutputToWardrobeSpec', () => {
  it('converts mixed units deterministically to integer mm, assigns node IDs, sets default thicknesses, and passes WardrobeSpecSchema', () => {
    const spec = mapAiOutputToWardrobeSpec(makeBasePayload());

    expect(spec.widthMm).toBe(1829); // Math.round(6 * 304.8)
    expect(spec.heightMm).toBe(2134); // Math.round(84 * 25.4)
    expect(spec.depthMm).toBe(600); // Math.round(60 * 10)
    expect(Number.isInteger(spec.widthMm)).toBe(true);
    expect(Number.isInteger(spec.heightMm)).toBe(true);
    expect(Number.isInteger(spec.depthMm)).toBe(true);

    expect(spec.boardThicknessMm).toBe(DEFAULT_BOARD_THICKNESS_MM);
    expect(spec.boardThicknessMm).toBe(18);
    expect(spec.backThicknessMm).toBe(DEFAULT_BACK_THICKNESS_MM);
    expect(spec.backThicknessMm).toBe(6);

    expect(spec.root.id).toBe('n0');
    expect(spec.root.nodeType).toBe('split');
    if (spec.root.nodeType === 'split') {
      expect(spec.root.children[0].id).toBe('n0-0');
      expect(spec.root.children[1].id).toBe('n0-1');
      expect(spec.root.children[1].nodeType).toBe('split');
      if (spec.root.children[1].nodeType === 'split') {
        expect(spec.root.children[1].children[0].id).toBe('n0-1-0');
        expect(spec.root.children[1].children[1].id).toBe('n0-1-1');
      }
    }

    expect(WardrobeSpecSchema.safeParse(spec).success).toBe(true);
  });

  it('accepts mm measurements and preserves determinism on repeated calls', () => {
    const payload = makeBasePayload({
      dimensions: {
        width: { value: 1800, unit: 'mm' },
        height: { value: 2100.4, unit: 'mm' },
        depth: { value: 550.6, unit: 'mm' },
      },
      layout: makeBay({ content: 'hanging', count: 1, door: 'none' }),
    });

    const first = mapAiOutputToWardrobeSpec(payload);
    const second = mapAiOutputToWardrobeSpec(payload);

    expect(first).toEqual(second);
    expect(first.widthMm).toBe(1800);
    expect(first.heightMm).toBe(2100);
    expect(first.depthMm).toBe(551);
    expect(first.root.id).toBe('n0');
  });

  it('rejects ratios.length !== children.length cleanly', () => {
    const payload = makeBasePayload({
      layout: {
        nodeType: 'split',
        dir: 'V',
        ratios: [1, 2, 3],
        children: [makeBay(), makeBay()],
      },
    });

    expect(AiParseOutputSchema.safeParse(payload).success).toBe(false);
    expect(() => mapAiOutputToWardrobeSpec(payload)).toThrow(/ratios length/i);
  });

  it('rejects non-positive ratios (0 and negative)', () => {
    const zeroRatio = makeBasePayload({
      layout: {
        nodeType: 'split',
        dir: 'H',
        ratios: [1, 0],
        children: [makeBay(), makeBay()],
      },
    });
    const negativeRatio = makeBasePayload({
      layout: {
        nodeType: 'split',
        dir: 'H',
        ratios: [-2, 1],
        children: [makeBay(), makeBay()],
      },
    });

    expect(AiParseOutputSchema.safeParse(zeroRatio).success).toBe(false);
    expect(() => mapAiOutputToWardrobeSpec(zeroRatio)).toThrow();
    expect(AiParseOutputSchema.safeParse(negativeRatio).success).toBe(false);
    expect(() => mapAiOutputToWardrobeSpec(negativeRatio)).toThrow();
  });

  it('rejects unsupported door type "sliding" and bay content "open"', () => {
    const slidingDoor = {
      ...makeBasePayload(),
      layout: makeBay({ door: 'sliding' as 'hinged' }),
    };
    const openBay = {
      ...makeBasePayload(),
      layout: makeBay({ content: 'open' as 'shelves' }),
    };

    expect(AiParseOutputSchema.safeParse(slidingDoor).success).toBe(false);
    expect(() => mapAiOutputToWardrobeSpec(slidingDoor)).toThrow();
    expect(AiParseOutputSchema.safeParse(openBay).success).toBe(false);
    expect(() => mapAiOutputToWardrobeSpec(openBay)).toThrow();
  });

  it('rejects extra forbidden fields such as finish and plinth', () => {
    const withFinish = {
      ...makeBasePayload(),
      finish: 'laminate',
    };
    const withPlinth = {
      ...makeBasePayload(),
      plinth: true,
    };
    const bayWithFinish = {
      ...makeBasePayload(),
      layout: { ...makeBay(), finish: 'matte' },
    };
    const splitWithPlinth = {
      ...makeBasePayload(),
      layout: {
        nodeType: 'split',
        dir: 'V',
        ratios: [1],
        children: [makeBay()],
        plinth: 100,
      },
    };

    expect(AiParseOutputSchema.safeParse(withFinish).success).toBe(false);
    expect(AiParseOutputSchema.safeParse(withPlinth).success).toBe(false);
    expect(AiParseOutputSchema.safeParse(bayWithFinish).success).toBe(false);
    expect(AiParseOutputSchema.safeParse(splitWithPlinth).success).toBe(false);
    expect(() => mapAiOutputToWardrobeSpec(withFinish)).toThrow();
    expect(() => mapAiOutputToWardrobeSpec(withPlinth)).toThrow();
  });

  it('accepts split depth 3 with bay children and rejects split depth > 3', () => {
    expect(MAX_SPLIT_DEPTH).toBe(3);

    const depth3 = makeBasePayload({ layout: buildNestedAiSplits(MAX_SPLIT_DEPTH) });
    const depth4 = makeBasePayload({ layout: buildNestedAiSplits(MAX_SPLIT_DEPTH + 1) });

    expect(AiParseOutputSchema.safeParse(depth3).success).toBe(true);
    const mapped = mapAiOutputToWardrobeSpec(depth3);
    expect(WardrobeSpecSchema.safeParse(mapped).success).toBe(true);

    expect(AiParseOutputSchema.safeParse(depth4).success).toBe(false);
    expect(() => mapAiOutputToWardrobeSpec(depth4)).toThrow(/MAX_SPLIT_DEPTH/i);
  });

  it('maps assumptions with confirmed: false while preserving field, assumedValue, reason, and source', () => {
    const assumptions = [
      {
        field: 'dimensions.depth',
        assumedValue: '600 mm',
        reason: 'Depth not specified in sketch or voice',
        source: 'default' as const,
      },
      {
        field: 'dimensions.width',
        assumedValue: '6 ft',
        reason: 'Spoken width overrides sketch label',
        source: 'voice' as const,
      },
      {
        field: 'layout.children[0].door',
        assumedValue: 'hinged',
        reason: 'Swing arc drawn on sketch',
        source: 'sketch' as const,
      },
    ];

    const spec = mapAiOutputToWardrobeSpec(makeBasePayload({ assumptions }));

    expect(spec.assumptions).toEqual(
      assumptions.map((entry) => ({
        field: entry.field,
        assumedValue: entry.assumedValue,
        reason: entry.reason,
        source: entry.source,
        confirmed: false,
      })),
    );
  });

  it('rejects invalid assumption source cleanly', () => {
    const payload = {
      ...makeBasePayload(),
      assumptions: [
        {
          field: 'dimensions.depth',
          assumedValue: '600 mm',
          reason: 'Guessed depth',
          source: 'guess',
        },
      ],
    };

    expect(AiParseOutputSchema.safeParse(payload).success).toBe(false);
    expect(() => mapAiOutputToWardrobeSpec(payload)).toThrow();
  });
});

describe('PARSE_SYSTEM_PROMPT and PARSE_RESPONSE_SCHEMA sanity checks', () => {
  it('enforces key rules in PARSE_SYSTEM_PROMPT', () => {
    expect(PARSE_SYSTEM_PROMPT).toMatch(/override/i);
    expect(PARSE_SYSTEM_PROMPT).toMatch(/raw units/i);
    expect(PARSE_SYSTEM_PROMPT).toMatch(/ratios\.length/i);
    expect(PARSE_SYSTEM_PROMPT).toMatch(/children\.length/i);
    expect(PARSE_SYSTEM_PROMPT).toMatch(/assumptions\[\]/i);
    expect(PARSE_SYSTEM_PROMPT).toMatch(/source:\s*"default"/i);
  });

  it('defines a non-recursive 3-level PARSE_RESPONSE_SCHEMA with bay-only depth-3 leaves and no sliding/open', () => {
    const serialized = JSON.stringify(PARSE_RESPONSE_SCHEMA);
    expect(serialized).not.toMatch(/"sliding"/);
    expect(serialized).not.toMatch(/"open"/);
    expect(serialized).not.toMatch(/"oneOf"/);
    expect(serialized).not.toMatch(/"anyOf"/);

    const depth0 = PARSE_RESPONSE_SCHEMA.properties?.layout as Schema;
    const depth1 = depth0.properties?.children?.items as Schema;
    const depth2 = depth1.properties?.children?.items as Schema;
    const depth3Leaf = depth2.properties?.children?.items as Schema;

    expect(depth0.properties?.nodeType?.enum).toEqual(['bay', 'split']);
    expect(depth1.properties?.nodeType?.enum).toEqual(['bay', 'split']);
    expect(depth2.properties?.nodeType?.enum).toEqual(['bay', 'split']);

    expect(depth3Leaf.properties?.nodeType?.enum).toEqual(['bay']);
    expect(depth3Leaf.properties?.children).toBeUndefined();
    expect(depth3Leaf.properties?.ratios).toBeUndefined();
    expect(depth3Leaf.properties?.dir).toBeUndefined();
  });
});
