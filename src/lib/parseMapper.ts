import { Type, type Schema } from '@google/genai';
import {
  DEFAULT_BACK_THICKNESS_MM,
  DEFAULT_BOARD_THICKNESS_MM,
  MAX_SPLIT_DEPTH,
} from './constants';
import {
  AssumptionSourceSchema,
  BayContentSchema,
  DoorTypeSchema,
  PlywoodGradeSchema,
  SheetSizeSchema,
  SplitDirSchema,
  UnitSchema,
  WardrobeSpecSchema,
  type BayContent,
  type DoorType,
  type LayoutNode,
  type SplitDir,
  type WardrobeSpec,
} from './types';
import { parseToMm } from './units';
import { z } from 'zod';

const finitePositiveNumber = z
  .number()
  .positive()
  .refine(Number.isFinite, { message: 'Value must be a finite number' });

const AiMeasurementSchema = z
  .object({
    value: finitePositiveNumber,
    unit: UnitSchema,
  })
  .strict();

const AiAssumptionSchema = z
  .object({
    field: z.string().min(1),
    assumedValue: z.unknown(),
    reason: z.string().min(1),
    source: AssumptionSourceSchema,
  })
  .strict();

const AiBayNodeSchema = z
  .object({
    nodeType: z.literal('bay'),
    content: BayContentSchema,
    count: z.number().int().min(0),
    door: DoorTypeSchema,
  })
  .strict();

export interface AiBayNode {
  nodeType: 'bay';
  content: BayContent;
  count: number;
  door: DoorType;
}

export interface AiSplitNode {
  nodeType: 'split';
  dir: SplitDir;
  ratios: number[];
  children: AiLayoutNode[];
}

export type AiLayoutNode = AiBayNode | AiSplitNode;

const AiLayoutNodeBaseSchema: z.ZodType<AiLayoutNode> = z.lazy(() =>
  z.union([AiBayNodeSchema, AiSplitNodeSchema]),
);

const AiSplitNodeSchema: z.ZodType<AiSplitNode> = z
  .object({
    nodeType: z.literal('split'),
    dir: SplitDirSchema,
    ratios: z.array(finitePositiveNumber).min(1),
    children: z.array(AiLayoutNodeBaseSchema).min(1),
  })
  .strict()
  .superRefine((node, ctx) => {
    if (node.ratios.length !== node.children.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['ratios'],
        message: `ratios length (${node.ratios.length}) must match children length (${node.children.length})`,
      });
    }
  });

function checkAiSplitDepth(
  node: AiLayoutNode,
  currentSplitDepth: number,
  ctx: z.RefinementCtx,
  path: (string | number)[],
): void {
  if (node.nodeType !== 'split') {
    return;
  }

  const nextDepth = currentSplitDepth + 1;
  if (nextDepth > MAX_SPLIT_DEPTH) {
    ctx.addIssue({
      code: 'custom',
      path,
      message: `Split depth ${nextDepth} exceeds MAX_SPLIT_DEPTH (${MAX_SPLIT_DEPTH})`,
    });
    return;
  }

  for (let i = 0; i < node.children.length; i += 1) {
    checkAiSplitDepth(node.children[i], nextDepth, ctx, [...path, 'children', i]);
  }
}

const AiLayoutNodeSchema: z.ZodType<AiLayoutNode> = AiLayoutNodeBaseSchema.superRefine(
  (node, ctx) => {
    checkAiSplitDepth(node, 0, ctx, []);
  },
);

export const AiParseOutputSchema = z
  .object({
    dimensions: z
      .object({
        width: AiMeasurementSchema,
        height: AiMeasurementSchema,
        depth: AiMeasurementSchema,
      })
      .strict(),
    plywoodGrade: PlywoodGradeSchema,
    sheetSize: SheetSizeSchema,
    layout: AiLayoutNodeSchema,
    assumptions: z.array(AiAssumptionSchema),
  })
  .strict();

export type AiParseOutput = z.infer<typeof AiParseOutputSchema>;

function assignNodeIds(node: AiLayoutNode, id: string): LayoutNode {
  if (node.nodeType === 'bay') {
    return {
      id,
      nodeType: 'bay',
      content: node.content,
      count: node.count,
      door: node.door,
    };
  }

  return {
    id,
    nodeType: 'split',
    dir: node.dir,
    ratios: [...node.ratios],
    children: node.children.map((child, index) => assignNodeIds(child, `${id}-${index}`)),
  };
}

export function mapAiOutputToWardrobeSpec(raw: unknown): WardrobeSpec {
  const parsed = AiParseOutputSchema.parse(raw);

  return WardrobeSpecSchema.parse({
    widthMm: parseToMm(parsed.dimensions.width),
    heightMm: parseToMm(parsed.dimensions.height),
    depthMm: parseToMm(parsed.dimensions.depth),
    boardThicknessMm: DEFAULT_BOARD_THICKNESS_MM,
    backThicknessMm: DEFAULT_BACK_THICKNESS_MM,
    plywoodGrade: parsed.plywoodGrade,
    sheetSize: parsed.sheetSize,
    root: assignNodeIds(parsed.layout, 'n0'),
    assumptions: parsed.assumptions.map((assumption) => ({
      field: assumption.field,
      assumedValue: assumption.assumedValue,
      reason: assumption.reason,
      source: assumption.source,
      confirmed: false,
    })),
  });
}

function makeMeasurementSchema(label: string): Schema {
  return {
    type: Type.OBJECT,
    description: `${label} measurement in the original unit without conversion`,
    properties: {
      value: {
        type: Type.NUMBER,
        description: `Positive finite ${label.toLowerCase()} value`,
      },
      unit: {
        type: Type.STRING,
        format: 'enum',
        enum: ['ft', 'in', 'mm', 'cm'],
        description: 'Raw measurement unit',
      },
    },
    required: ['value', 'unit'],
  };
}

function makeBayOnlySchema(): Schema {
  return {
    type: Type.OBJECT,
    description: 'Leaf bay node (depth 3 limit: bay only)',
    properties: {
      nodeType: {
        type: Type.STRING,
        format: 'enum',
        enum: ['bay'],
      },
      content: {
        type: Type.STRING,
        format: 'enum',
        enum: ['shelves', 'drawers', 'hanging'],
      },
      count: {
        type: Type.INTEGER,
        minimum: 0,
        description: 'Non-negative integer count of shelves, drawers, or hanging rods',
      },
      door: {
        type: Type.STRING,
        format: 'enum',
        enum: ['none', 'hinged'],
      },
    },
    required: ['nodeType', 'content', 'count', 'door'],
  };
}

function makeLayoutNodeSchema(splitDepth: number): Schema {
  if (splitDepth >= MAX_SPLIT_DEPTH) {
    return makeBayOnlySchema();
  }

  return {
    type: Type.OBJECT,
    description:
      splitDepth === 0
        ? 'Root layout node: either a bay or a split (depth 1)'
        : `Layout node at child level ${splitDepth}: either a bay or a split (depth ${splitDepth + 1})`,
    properties: {
      nodeType: {
        type: Type.STRING,
        format: 'enum',
        enum: ['bay', 'split'],
      },
      content: {
        type: Type.STRING,
        format: 'enum',
        enum: ['shelves', 'drawers', 'hanging'],
        description: 'Required when nodeType is bay; omit for split',
      },
      count: {
        type: Type.INTEGER,
        minimum: 0,
        description: 'Required when nodeType is bay; omit for split',
      },
      door: {
        type: Type.STRING,
        format: 'enum',
        enum: ['none', 'hinged'],
        description: 'Required when nodeType is bay; omit for split',
      },
      dir: {
        type: Type.STRING,
        format: 'enum',
        enum: ['H', 'V'],
        description: 'Required when nodeType is split (H=horizontal stack, V=vertical columns); omit for bay',
      },
      ratios: {
        type: Type.ARRAY,
        minItems: '1',
        items: {
          type: Type.NUMBER,
        },
        description: 'Required when nodeType is split; positive numbers with length matching children',
      },
      children: {
        type: Type.ARRAY,
        minItems: '1',
        items: makeLayoutNodeSchema(splitDepth + 1),
        description: 'Required when nodeType is split; length must match ratios',
      },
    },
    required: ['nodeType'],
  };
}

export const PARSE_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    dimensions: {
      type: Type.OBJECT,
      properties: {
        width: makeMeasurementSchema('Width'),
        height: makeMeasurementSchema('Height'),
        depth: makeMeasurementSchema('Depth'),
      },
      required: ['width', 'height', 'depth'],
    },
    plywoodGrade: {
      type: Type.STRING,
      format: 'enum',
      enum: ['BWP', 'BWR', 'MR', 'MDF'],
    },
    sheetSize: {
      type: Type.STRING,
      format: 'enum',
      enum: ['2440x1220', '2135x1220'],
    },
    layout: makeLayoutNodeSchema(0),
    assumptions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          field: {
            type: Type.STRING,
            description: 'Non-empty field name that was assumed or inferred',
          },
          assumedValue: {
            type: Type.STRING,
            description: 'Assumed value formatted as a string',
          },
          reason: {
            type: Type.STRING,
            description: 'Brief explanation for the assumed value',
          },
          source: {
            type: Type.STRING,
            format: 'enum',
            enum: ['voice', 'sketch', 'default'],
          },
        },
        required: ['field', 'assumedValue', 'reason', 'source'],
      },
    },
  },
  required: ['dimensions', 'plywoodGrade', 'sheetSize', 'layout', 'assumptions'],
};

export const PARSE_SYSTEM_PROMPT = [
  'You are MistriCAD, a carpentry specification parser. Convert the provided wardrobe sketch, voice audio, and/or text note into strict JSON matching the response schema.',
  'Follow these rules strictly:',
  '1. Sketch determines structural layout (splits, bays, shelves, drawers, hanging rods, and hinged doors).',
  '2. Voice/text numbers ALWAYS override sketch numbers when both specify the same dimension or count.',
  '3. Return raw units (ft, in, mm, or cm) as stated — never convert units yourself.',
  '4. For every split node, ratios.length must equal children.length and every ratio must be a positive number.',
  '5. Log every unmentioned default in assumptions[] with source: "default" (and note voice or sketch sources when inferred).',
  '6. Partial edits: when a currentSpec reference JSON is provided in the prompt, start from it (keeping all unmentioned dimensions in mm, plywoodGrade, sheetSize, and unchanged bays/splits intact) and apply ONLY the requested modifications (e.g., "change height to 8 ft", "add drawers", "remove doors") instead of inventing or resetting missing dimensions. Never echo id, confirmed, boardThicknessMm, or backThicknessMm from currentSpec in the JSON output.',
  'Constraints:',
  '- Doors may only be "hinged" or "none". Never output invalid door enum values (such as sliding doors).',
  '- If the user asks for an unsupported door style (e.g., "horizontal doors", "flap doors", or "sliding doors"), map to the closest supported structure (dir: "H" horizontal split bays with door: "hinged" or "none" as appropriate) and log the adjustment clearly in assumptions[].',
  '- Bay contents may only be "shelves", "drawers", or "hanging". Never output "open" bays.',
  '- Do not include finish, plinth, node id, confirmed, or any extra keys.',
  '- Maximum split nesting depth is 3 (a depth-3 split may only contain bay children).',
  '- For bay nodes include only nodeType, content, count, door. For split nodes include only nodeType, dir, ratios, children.',
  '- Default unmentioned values: depth 600 mm, plywoodGrade "BWP", sheetSize "2440x1220".',
  'Allowed enums: unit "ft"|"in"|"mm"|"cm"; plywoodGrade "BWP"|"BWR"|"MR"|"MDF"; sheetSize "2440x1220"|"2135x1220"; nodeType "split"|"bay"; dir "H"|"V"; content "shelves"|"drawers"|"hanging"; door "none"|"hinged"; assumption source "voice"|"sketch"|"default".',
  'Example JSON output:',
  '{',
  '  "dimensions": { "width": { "value": 6, "unit": "ft" }, "height": { "value": 7, "unit": "ft" }, "depth": { "value": 600, "unit": "mm" } },',
  '  "plywoodGrade": "BWP",',
  '  "sheetSize": "2440x1220",',
  '  "layout": { "nodeType": "split", "dir": "V", "ratios": [1, 1], "children": [',
  '    { "nodeType": "bay", "content": "hanging", "count": 1, "door": "hinged" },',
  '    { "nodeType": "split", "dir": "H", "ratios": [2, 1], "children": [',
  '      { "nodeType": "bay", "content": "shelves", "count": 4, "door": "hinged" },',
  '      { "nodeType": "bay", "content": "drawers", "count": 3, "door": "none" }',
  '    ] }',
  '  ] },',
  '  "assumptions": [{ "field": "depthMm", "assumedValue": "600 mm", "reason": "Depth not specified", "source": "default" }]',
  '}',
].join('\n');
