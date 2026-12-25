import { z } from 'zod';
import {
  DEFAULT_BACK_THICKNESS_MM,
  DEFAULT_BOARD_THICKNESS_MM,
  MAX_SPLIT_DEPTH,
} from './constants';

const finitePositiveNumber = z
  .number()
  .positive()
  .refine(Number.isFinite, { message: 'Value must be a finite number' });

export const PlywoodGradeSchema = z.enum(['BWP', 'BWR', 'MR', 'MDF']);
export type PlywoodGrade = z.infer<typeof PlywoodGradeSchema>;

export const SheetSizeSchema = z.enum(['2440x1220', '2135x1220']);
export type SheetSize = z.infer<typeof SheetSizeSchema>;

export const UnitSchema = z.enum(['ft', 'in', 'mm', 'cm']);
export type Unit = z.infer<typeof UnitSchema>;

export const MeasurementSchema = z
  .object({
    value: z.number().refine(Number.isFinite, { message: 'Measurement value must be finite' }),
    unit: UnitSchema,
  })
  .strict();
export type Measurement = z.infer<typeof MeasurementSchema>;

export const AssumptionSourceSchema = z.enum(['voice', 'sketch', 'default']);
export type AssumptionSource = z.infer<typeof AssumptionSourceSchema>;

export const AssumptionSchema = z
  .object({
    field: z.string().min(1),
    assumedValue: z.unknown(),
    reason: z.string().min(1),
    source: AssumptionSourceSchema,
    confirmed: z.boolean(),
  })
  .strict();
export type Assumption = z.infer<typeof AssumptionSchema>;

export const BayContentSchema = z.enum(['shelves', 'drawers', 'hanging']);
export type BayContent = z.infer<typeof BayContentSchema>;

export const DoorTypeSchema = z.enum(['none', 'hinged']);
export type DoorType = z.infer<typeof DoorTypeSchema>;

export const SplitDirSchema = z.enum(['H', 'V']);
export type SplitDir = z.infer<typeof SplitDirSchema>;

export const BayNodeSchema = z
  .object({
    id: z.string().min(1),
    nodeType: z.literal('bay'),
    content: BayContentSchema,
    count: z.number().int().min(0),
    door: DoorTypeSchema,
  })
  .strict();
export type BayNode = z.infer<typeof BayNodeSchema>;

export interface SplitNode {
  id: string;
  nodeType: 'split';
  dir: SplitDir;
  ratios: number[];
  children: LayoutNode[];
}

export type LayoutNode = BayNode | SplitNode;

const LayoutNodeBaseSchema: z.ZodType<LayoutNode> = z.lazy(() =>
  z.union([BayNodeSchema, SplitNodeSchema]),
);

export const SplitNodeSchema: z.ZodType<SplitNode> = z
  .object({
    id: z.string().min(1),
    nodeType: z.literal('split'),
    dir: SplitDirSchema,
    ratios: z.array(finitePositiveNumber).min(1),
    children: z.array(LayoutNodeBaseSchema).min(1),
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

/**
 * Depth convention: split nesting depth counted from the root.
 * - A root BayNode has split depth 0.
 * - A root SplitNode has split depth 1.
 * - Each nested SplitNode inside a SplitNode increments split depth by 1.
 * - Valid trees satisfy split depth <= MAX_SPLIT_DEPTH (3).
 *   A SplitNode at depth 3 may only contain BayNode children; a SplitNode at depth 4 is rejected.
 */
function checkSplitDepth(
  node: LayoutNode,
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
    checkSplitDepth(node.children[i], nextDepth, ctx, [...path, 'children', i]);
  }
}

export const LayoutNodeSchema: z.ZodType<LayoutNode> = LayoutNodeBaseSchema.superRefine(
  (node, ctx) => {
    checkSplitDepth(node, 0, ctx, []);
  },
);

export const WardrobeSpecSchema = z
  .object({
    widthMm: z.number().int().positive(),
    heightMm: z.number().int().positive(),
    depthMm: z.number().int().positive(),
    boardThicknessMm: z.number().int().positive().default(DEFAULT_BOARD_THICKNESS_MM),
    backThicknessMm: z.number().int().positive().default(DEFAULT_BACK_THICKNESS_MM),
    plywoodGrade: PlywoodGradeSchema,
    sheetSize: SheetSizeSchema,
    root: LayoutNodeSchema,
    assumptions: z.array(AssumptionSchema).default([]),
  })
  .strict();

export type WardrobeSpec = z.infer<typeof WardrobeSpecSchema>;
export type WardrobeSpecInput = z.input<typeof WardrobeSpecSchema>;
