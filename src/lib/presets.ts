import { DEFAULT_BACK_THICKNESS_MM, DEFAULT_BOARD_THICKNESS_MM } from './constants';
import { WardrobeSpecSchema, type Assumption, type WardrobeSpec } from './types';
import { parseToMm } from './units';

export interface WardrobePreset {
  id: string;
  name: string;
  description: string;
  spec: WardrobeSpec;
}

function defaultAssumptions(): Assumption[] {
  return [
    {
      field: 'depthMm',
      assumedValue: 600,
      reason: 'Standard wardrobe depth for hanging clearances',
      source: 'default',
      confirmed: false,
    },
    {
      field: 'boardThicknessMm',
      assumedValue: DEFAULT_BOARD_THICKNESS_MM,
      reason: 'Standard carcass and shutter board thickness',
      source: 'default',
      confirmed: false,
    },
    {
      field: 'backThicknessMm',
      assumedValue: DEFAULT_BACK_THICKNESS_MM,
      reason: 'Standard inset back panel thickness',
      source: 'default',
      confirmed: false,
    },
    {
      field: 'plywoodGrade',
      assumedValue: 'BWP',
      reason: 'Moisture-resistant structural grade default',
      source: 'default',
      confirmed: false,
    },
    {
      field: 'sheetSize',
      assumedValue: '2440x1220',
      reason: 'Standard 8x4 ft plywood sheet size',
      source: 'default',
      confirmed: false,
    },
  ];
}

export const WARDROBE_PRESETS: readonly WardrobePreset[] = [
  {
    id: 'master-6x7',
    name: '6x7 ft master',
    description: '2-column hinged wardrobe with hanging bay, 3 drawers, and 4 shelves',
    spec: WardrobeSpecSchema.parse({
      widthMm: parseToMm({ value: 6, unit: 'ft' }),
      heightMm: parseToMm({ value: 7, unit: 'ft' }),
      depthMm: 600,
      boardThicknessMm: DEFAULT_BOARD_THICKNESS_MM,
      backThicknessMm: DEFAULT_BACK_THICKNESS_MM,
      plywoodGrade: 'BWP',
      sheetSize: '2440x1220',
      root: {
        id: 'master-root',
        nodeType: 'split',
        dir: 'V',
        ratios: [1, 1],
        children: [
          {
            id: 'master-left',
            nodeType: 'split',
            dir: 'H',
            ratios: [2, 1],
            children: [
              { id: 'master-hang', nodeType: 'bay', content: 'hanging', count: 1, door: 'hinged' },
              {
                id: 'master-drawers',
                nodeType: 'bay',
                content: 'drawers',
                count: 3,
                door: 'hinged',
              },
            ],
          },
          {
            id: 'master-shelves',
            nodeType: 'bay',
            content: 'shelves',
            count: 4,
            door: 'hinged',
          },
        ],
      },
      assumptions: defaultAssumptions(),
    }),
  },
  {
    id: 'two-door-4x7',
    name: '4x7 ft two-door',
    description: 'Compact 2-door hinged wardrobe with hanging bay and 4 shelves',
    spec: WardrobeSpecSchema.parse({
      widthMm: parseToMm({ value: 4, unit: 'ft' }),
      heightMm: parseToMm({ value: 7, unit: 'ft' }),
      depthMm: 600,
      boardThicknessMm: DEFAULT_BOARD_THICKNESS_MM,
      backThicknessMm: DEFAULT_BACK_THICKNESS_MM,
      plywoodGrade: 'BWP',
      sheetSize: '2440x1220',
      root: {
        id: 'twodoor-root',
        nodeType: 'split',
        dir: 'V',
        ratios: [1, 1],
        children: [
          { id: 'twodoor-hang', nodeType: 'bay', content: 'hanging', count: 1, door: 'hinged' },
          { id: 'twodoor-shelves', nodeType: 'bay', content: 'shelves', count: 4, door: 'hinged' },
        ],
      },
      assumptions: defaultAssumptions(),
    }),
  },
  {
    id: 'family-8x7',
    name: '8x7 ft hinged family',
    description: '4-bay hinged family wardrobe with double hanging, shelves, and 6 drawers',
    spec: WardrobeSpecSchema.parse({
      widthMm: parseToMm({ value: 8, unit: 'ft' }),
      heightMm: parseToMm({ value: 7, unit: 'ft' }),
      depthMm: 600,
      boardThicknessMm: DEFAULT_BOARD_THICKNESS_MM,
      backThicknessMm: DEFAULT_BACK_THICKNESS_MM,
      plywoodGrade: 'BWP',
      sheetSize: '2440x1220',
      root: {
        id: 'family-root',
        nodeType: 'split',
        dir: 'V',
        ratios: [1, 1, 1, 1],
        children: [
          { id: 'family-col1-hang', nodeType: 'bay', content: 'hanging', count: 1, door: 'hinged' },
          {
            id: 'family-col2',
            nodeType: 'split',
            dir: 'H',
            ratios: [2, 1],
            children: [
              {
                id: 'family-col2-hang',
                nodeType: 'bay',
                content: 'hanging',
                count: 1,
                door: 'hinged',
              },
              {
                id: 'family-col2-drawers',
                nodeType: 'bay',
                content: 'drawers',
                count: 3,
                door: 'hinged',
              },
            ],
          },
          {
            id: 'family-col3-shelves',
            nodeType: 'bay',
            content: 'shelves',
            count: 4,
            door: 'hinged',
          },
          {
            id: 'family-col4',
            nodeType: 'split',
            dir: 'H',
            ratios: [2, 1],
            children: [
              {
                id: 'family-col4-shelves',
                nodeType: 'bay',
                content: 'shelves',
                count: 3,
                door: 'hinged',
              },
              {
                id: 'family-col4-drawers',
                nodeType: 'bay',
                content: 'drawers',
                count: 3,
                door: 'hinged',
              },
            ],
          },
        ],
      },
      assumptions: defaultAssumptions(),
    }),
  },
];
