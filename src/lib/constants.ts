export const DEFAULT_BOARD_THICKNESS_MM = 18; // UNVERIFIED: confirm with a carpenter
export const DEFAULT_BACK_THICKNESS_MM = 6; // UNVERIFIED: confirm with a carpenter
export const MAX_SPLIT_DEPTH = 3; // UNVERIFIED: confirm with a carpenter

export const SHEET_SIZES_MM = { // UNVERIFIED: confirm with a carpenter
  '2440x1220': { widthMm: 2440, heightMm: 1220 },
  '2135x1220': { widthMm: 2135, heightMm: 1220 },
} as const;

export const UNIT_TO_MM = { // UNVERIFIED: confirm with a carpenter
  mm: 1,
  cm: 10,
  in: 25.4,
  ft: 304.8,
} as const;

export const MAX_SINGLE_DOOR_MM = 600; // UNVERIFIED: confirm with a carpenter
export const MAX_SHELF_SPAN_MM = 900; // UNVERIFIED: confirm with a carpenter
export const MAX_DOOR_LEAF_WIDTH_MM = 600; // UNVERIFIED: confirm with a carpenter
export const MIN_HANGING_DEPTH_MM = 500; // UNVERIFIED: confirm with a carpenter
export const DEFAULT_EDGE_TRIM_MM = 10; // UNVERIFIED: confirm with a carpenter
export const DOOR_LEAF_GAP_MM = 2; // UNVERIFIED: confirm with a carpenter
export const DRAWER_FRONT_GAP_MM = 2; // UNVERIFIED: confirm with a carpenter
export const DRAWER_SIDE_CLEARANCE_MM = 13; // UNVERIFIED: confirm with a carpenter
export const DRAWER_BOX_DEPTH_CLEARANCE_MM = 50; // UNVERIFIED: confirm with a carpenter
export const DRAWER_BOX_VERTICAL_CLEARANCE_MM = 30; // UNVERIFIED: confirm with a carpenter
export const HANGING_ROD_DIAMETER_MM = 25; // UNVERIFIED: confirm with a carpenter
export const HANGING_ROD_TOP_OFFSET_MM = 60; // UNVERIFIED: confirm with a carpenter
export const DEFAULT_KERF_MM = 4; // UNVERIFIED: confirm with a carpenter
export const HINGES_PER_DOOR_LEAF = 4; // UNVERIFIED: confirm with a carpenter
export const CHANNELS_PER_DRAWER = 1; // UNVERIFIED: confirm with a carpenter
export const HANDLES_PER_DOOR_LEAF = 1; // UNVERIFIED: confirm with a carpenter
export const HANDLES_PER_DRAWER = 1; // UNVERIFIED: confirm with a carpenter
export const RATES_DISCLAIMER = 'sample rates, not market rates'; // UNVERIFIED: confirm with a carpenter
export const LAMINATE_AREA_LABEL = 'estimate'; // UNVERIFIED: confirm with a carpenter

export const SAMPLE_INR_RATES = { // UNVERIFIED: confirm with a carpenter // sample rates, not market rates
  sheetByGrade: {
    BWP: { thick: 3200, thin: 1400 },
    BWR: { thick: 2600, thin: 1150 },
    MR: { thick: 2100, thin: 950 },
    MDF: { thick: 1800, thin: 850 },
  },
  edgeBandingPerMetreInr: 25,
  laminatePerSqMInr: 650,
  hingePerPieceInr: 180,
  drawerChannelPerPairInr: 450,
  handlePerPieceInr: 220,
} as const;
