import {
  DEFAULT_EDGE_TRIM_MM,
  DOOR_LEAF_GAP_MM,
  DRAWER_BOX_DEPTH_CLEARANCE_MM,
  DRAWER_BOX_VERTICAL_CLEARANCE_MM,
  DRAWER_FRONT_GAP_MM,
  DRAWER_SIDE_CLEARANCE_MM,
  HANGING_ROD_DIAMETER_MM,
  HANGING_ROD_TOP_OFFSET_MM,
  MAX_DOOR_LEAF_WIDTH_MM,
  MAX_SHELF_SPAN_MM,
  MAX_SINGLE_DOOR_MM,
  MIN_HANGING_DEPTH_MM,
  SHEET_SIZES_MM,
} from './constants';
import { WardrobeSpecSchema, type BayNode, type LayoutNode, type WardrobeSpec } from './types';
import { splitMm } from './units';

export type PartRole =
  | 'carcass'
  | 'divider'
  | 'shelf'
  | 'back'
  | 'door'
  | 'drawer_front'
  | 'drawer_box'
  | 'rod';

/**
 * Cut-list panel in integer mm.
 * Orientation convention: `widthMm` is aligned with the sheet's long/grain axis (`sheet.widthMm`).
 * - Visible vertical panels (sides, vertical dividers, doors) place height in `widthMm`.
 * - Drawer fronts place width in `widthMm` (horizontal grain).
 * - Concealed panels (back, drawer box parts) set `canRotate: true`.
 *
 * `edgeBandMm` convention (exposed edges only):
 * - Carcass sides / vertical dividers: front vertical edge (`heightMm`)
 * - Carcass top & bottom / horizontal dividers / shelves: front horizontal edge
 * - Doors & drawer fronts: all 4 edges (`2 * (w + h)`)
 * - Drawer box sides & back: top edge only
 * - Back panel & drawer box bottom: `0`
 */
export interface CutPanel {
  id: string;
  thicknessMm: number;
  widthMm: number;
  heightMm: number;
  label: string;
  bayId?: string;
  canRotate: boolean;
  edgeBandMm: number;
  role: Exclude<PartRole, 'rod'>;
}

/**
 * 3D axis-aligned part in mm.
 * Coordinate convention:
 * - Origin `[0, 0, 0]` is the bottom-left-rear outer corner of the carcass.
 * - `x` in `[0, widthMm]` (left -> right)
 * - `y` in `[0, heightMm]` (bottom -> top)
 * - `z` in `[0, depthMm]` (rear -> front); hinged doors occupy `[depthMm, depthMm + boardThicknessMm]`.
 * - `size`: `[w, h, d]` in mm
 * - `position`: `[cx, cy, cz]` center coordinates in mm
 */
export interface Part3D {
  id: string;
  role: PartRole;
  bayId?: string;
  hingeSide?: 'left' | 'right';
  size: [number, number, number];
  position: [number, number, number];
}

export interface GeometryWarning {
  code: string;
  severity: 'warning' | 'error';
  message: string;
  bayId?: string;
  partId?: string;
}

export interface BayBounds {
  bayId: string;
  x: number;
  y: number;
  widthMm: number;
  heightMm: number;
}

export interface GeometryResult {
  cutPanels: Record<number, CutPanel[]>;
  parts3D: Part3D[];
  warnings: GeometryWarning[];
  bays: BayBounds[];
}

interface Region {
  x: number;
  y: number;
  widthMm: number;
  heightMm: number;
}

interface Bounds3D {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
}

interface GeometryContext {
  boardT: number;
  backT: number;
  depthMm: number;
  internalDepth: number;
  cutPanels: Record<number, CutPanel[]>;
  parts3D: Part3D[];
  warnings: GeometryWarning[];
  bays: BayBounds[];
  seenNodeIds: Set<string>;
}

function assertPositive(value: number, label: string): void {
  if (value <= 0) {
    throw new Error(`${label} must be > 0 mm, received ${value} mm`);
  }
}

function makePart3D(
  id: string,
  role: PartRole,
  bounds: Bounds3D,
  extra: { bayId?: string; hingeSide?: 'left' | 'right' } = {},
): Part3D {
  const w = bounds.x1 - bounds.x0;
  const h = bounds.y1 - bounds.y0;
  const d = bounds.z1 - bounds.z0;
  assertPositive(w, `${id} width`);
  assertPositive(h, `${id} height`);
  assertPositive(d, `${id} depth`);

  const part: Part3D = {
    id,
    role,
    size: [w, h, d],
    position: [(bounds.x0 + bounds.x1) / 2, (bounds.y0 + bounds.y1) / 2, (bounds.z0 + bounds.z1) / 2],
  };
  if (extra.bayId !== undefined) {
    part.bayId = extra.bayId;
  }
  if (extra.hingeSide !== undefined) {
    part.hingeSide = extra.hingeSide;
  }
  return part;
}

function addCutPanel(ctx: GeometryContext, panel: CutPanel): void {
  assertPositive(panel.widthMm, `${panel.id} cut width`);
  assertPositive(panel.heightMm, `${panel.id} cut height`);
  if (!ctx.cutPanels[panel.thicknessMm]) {
    ctx.cutPanels[panel.thicknessMm] = [];
  }
  ctx.cutPanels[panel.thicknessMm].push(panel);
}

function addBoxPart(
  ctx: GeometryContext,
  panel: CutPanel,
  bounds: Bounds3D,
  hingeSide?: 'left' | 'right',
): void {
  addCutPanel(ctx, panel);
  ctx.parts3D.push(
    makePart3D(panel.id, panel.role, bounds, { bayId: panel.bayId, hingeSide }),
  );
}

function buildShelves(ctx: GeometryContext, bay: BayNode, region: Region): void {
  const { boardT, backT, depthMm, internalDepth } = ctx;
  if (bay.count === 0) {
    return;
  }

  if (region.widthMm > MAX_SHELF_SPAN_MM) {
    ctx.warnings.push({
      code: 'SHELF_SPAN_EXCEEDED',
      severity: 'warning',
      message: `Shelf span ${region.widthMm} mm in bay "${bay.id}" exceeds MAX_SHELF_SPAN_MM (${MAX_SHELF_SPAN_MM} mm)`,
      bayId: bay.id,
    });
  }

  const availableH = region.heightMm - bay.count * boardT;
  assertPositive(availableH, `Bay "${bay.id}" clear height for ${bay.count} shelves`);

  const slotHeights = splitMm(
    availableH,
    Array.from({ length: bay.count + 1 }, () => 1),
    bay.count + 1,
  );
  for (let i = 0; i < slotHeights.length; i += 1) {
    assertPositive(slotHeights[i], `Bay "${bay.id}" shelf slot ${i} height`);
  }

  let cursorY = region.y;
  for (let i = 0; i < bay.count; i += 1) {
    cursorY += slotHeights[i];
    const id = `shelf-${bay.id}-${i}`;
    addBoxPart(
      ctx,
      {
        id,
        thicknessMm: boardT,
        widthMm: region.widthMm,
        heightMm: internalDepth,
        label: `Shelf ${i + 1} (${bay.id})`,
        bayId: bay.id,
        canRotate: false,
        edgeBandMm: region.widthMm,
        role: 'shelf',
      },
      {
        x0: region.x,
        y0: cursorY,
        z0: backT,
        x1: region.x + region.widthMm,
        y1: cursorY + boardT,
        z1: depthMm,
      },
    );
    cursorY += boardT;
  }
}

function buildDrawers(ctx: GeometryContext, bay: BayNode, region: Region): void {
  const { boardT, backT, depthMm, internalDepth } = ctx;
  if (bay.count === 0) {
    return;
  }

  const slotHeights = splitMm(
    region.heightMm,
    Array.from({ length: bay.count }, () => 1),
    bay.count,
  );

  const halfFrontGap = Math.floor(DRAWER_FRONT_GAP_MM / 2);
  const frontW = region.widthMm - 2 * DRAWER_FRONT_GAP_MM;
  const frontX0 = region.x + DRAWER_FRONT_GAP_MM;
  const boxW = region.widthMm - 2 * DRAWER_SIDE_CLEARANCE_MM;
  const boxX0 = region.x + DRAWER_SIDE_CLEARANCE_MM;
  const boxX1 = boxX0 + boxW;
  const boxZEnd = depthMm - boardT;
  const boxD = internalDepth - boardT - DRAWER_BOX_DEPTH_CLEARANCE_MM;
  const boxZStart = boxZEnd - boxD;
  const halfVertClearance = Math.floor(DRAWER_BOX_VERTICAL_CLEARANCE_MM / 2);

  assertPositive(frontW, `Bay "${bay.id}" drawer front width`);
  assertPositive(boxW - 2 * boardT, `Bay "${bay.id}" drawer box inner width`);
  assertPositive(boxD - boardT, `Bay "${bay.id}" drawer box inner depth`);
  if (boxZStart < backT) {
    throw new Error(`Bay "${bay.id}" drawer box collides with back panel`);
  }

  let cursorY = region.y;
  for (let i = 0; i < bay.count; i += 1) {
    const slotH = slotHeights[i];
    const frontH = slotH - DRAWER_FRONT_GAP_MM;
    const frontY0 = cursorY + halfFrontGap;
    assertPositive(frontH, `Bay "${bay.id}" drawer ${i} front height`);

    addBoxPart(
      ctx,
      {
        id: `drawer-front-${bay.id}-${i}`,
        thicknessMm: boardT,
        widthMm: frontW,
        heightMm: frontH,
        label: `Drawer ${i + 1} Front (${bay.id})`,
        bayId: bay.id,
        canRotate: false,
        edgeBandMm: 2 * (frontW + frontH),
        role: 'drawer_front',
      },
      {
        x0: frontX0,
        y0: frontY0,
        z0: depthMm - boardT,
        x1: frontX0 + frontW,
        y1: frontY0 + frontH,
        z1: depthMm,
      },
    );

    const boxH = slotH - DRAWER_BOX_VERTICAL_CLEARANCE_MM;
    const boxY0 = cursorY + halfVertClearance;
    const boxY1 = boxY0 + boxH;
    const sideAndBackH = boxH - backT;
    assertPositive(sideAndBackH, `Bay "${bay.id}" drawer ${i} box wall height`);

    // Drawer box bottom (backThicknessMm, full box footprint beneath sides and back)
    addBoxPart(
      ctx,
      {
        id: `drawer-box-bottom-${bay.id}-${i}`,
        thicknessMm: backT,
        widthMm: boxW,
        heightMm: boxD,
        label: `Drawer ${i + 1} Bottom (${bay.id})`,
        bayId: bay.id,
        canRotate: true,
        edgeBandMm: 0,
        role: 'drawer_box',
      },
      {
        x0: boxX0,
        y0: boxY0,
        z0: boxZStart,
        x1: boxX1,
        y1: boxY0 + backT,
        z1: boxZEnd,
      },
    );

    // Drawer box left side (boardThicknessMm)
    addBoxPart(
      ctx,
      {
        id: `drawer-box-left-${bay.id}-${i}`,
        thicknessMm: boardT,
        widthMm: boxD,
        heightMm: sideAndBackH,
        label: `Drawer ${i + 1} Left Side (${bay.id})`,
        bayId: bay.id,
        canRotate: true,
        edgeBandMm: boxD,
        role: 'drawer_box',
      },
      {
        x0: boxX0,
        y0: boxY0 + backT,
        z0: boxZStart,
        x1: boxX0 + boardT,
        y1: boxY1,
        z1: boxZEnd,
      },
    );

    // Drawer box right side (boardThicknessMm)
    addBoxPart(
      ctx,
      {
        id: `drawer-box-right-${bay.id}-${i}`,
        thicknessMm: boardT,
        widthMm: boxD,
        heightMm: sideAndBackH,
        label: `Drawer ${i + 1} Right Side (${bay.id})`,
        bayId: bay.id,
        canRotate: true,
        edgeBandMm: boxD,
        role: 'drawer_box',
      },
      {
        x0: boxX1 - boardT,
        y0: boxY0 + backT,
        z0: boxZStart,
        x1: boxX1,
        y1: boxY1,
        z1: boxZEnd,
      },
    );

    // Drawer box back (boardThicknessMm, inset between left and right sides)
    const boxBackW = boxW - 2 * boardT;
    addBoxPart(
      ctx,
      {
        id: `drawer-box-back-${bay.id}-${i}`,
        thicknessMm: boardT,
        widthMm: boxBackW,
        heightMm: sideAndBackH,
        label: `Drawer ${i + 1} Back (${bay.id})`,
        bayId: bay.id,
        canRotate: true,
        edgeBandMm: boxBackW,
        role: 'drawer_box',
      },
      {
        x0: boxX0 + boardT,
        y0: boxY0 + backT,
        z0: boxZStart,
        x1: boxX1 - boardT,
        y1: boxY1,
        z1: boxZStart + boardT,
      },
    );

    cursorY += slotH;
  }
}

/**
 * Places `bay.count` hanging rods (3D-only, excluded from cutPanels).
 * When `count === 1`, a single rod sits `HANGING_ROD_TOP_OFFSET_MM` below the bay top.
 * When `count > 1`, the bay height is divided into `count` equal vertical zones with one rod each.
 * Emits `HANGING_DEPTH_BELOW_MIN` when `internalDepth < MIN_HANGING_DEPTH_MM`.
 */
function buildHanging(ctx: GeometryContext, bay: BayNode, region: Region): void {
  const { backT, depthMm, internalDepth } = ctx;
  if (bay.count === 0) {
    return;
  }

  if (internalDepth < MIN_HANGING_DEPTH_MM) {
    ctx.warnings.push({
      code: 'HANGING_DEPTH_BELOW_MIN',
      severity: 'warning',
      message: `Internal depth ${internalDepth} mm for hanging bay "${bay.id}" is below MIN_HANGING_DEPTH_MM (${MIN_HANGING_DEPTH_MM} mm)`,
      bayId: bay.id,
    });
  }

  const rodHalf = Math.floor(HANGING_ROD_DIAMETER_MM / 2);
  const rodCenterZ = backT + Math.floor(internalDepth / 2);
  const rodZ0 = rodCenterZ - rodHalf;
  const rodZ1 = rodZ0 + HANGING_ROD_DIAMETER_MM;
  if (rodZ0 < backT || rodZ1 > depthMm) {
    throw new Error(`Bay "${bay.id}" internal depth ${internalDepth} mm is too shallow for hanging rod`);
  }

  const zoneHeights = splitMm(
    region.heightMm,
    Array.from({ length: bay.count }, () => 1),
    bay.count,
  );

  let cursorTop = region.y + region.heightMm;
  for (let i = 0; i < bay.count; i += 1) {
    const zoneH = zoneHeights[i];
    const zoneY0 = cursorTop - zoneH;
    const rodY1 = cursorTop - HANGING_ROD_TOP_OFFSET_MM;
    const rodY0 = rodY1 - HANGING_ROD_DIAMETER_MM;
    if (rodY0 < zoneY0) {
      throw new Error(`Bay "${bay.id}" hanging zone ${i} height ${zoneH} mm is too short for rod`);
    }

    ctx.parts3D.push(
      makePart3D(
        `rod-${bay.id}-${i}`,
        'rod',
        {
          x0: region.x,
          y0: rodY0,
          z0: rodZ0,
          x1: region.x + region.widthMm,
          y1: rodY1,
          z1: rodZ1,
        },
        { bayId: bay.id },
      ),
    );
    cursorTop = zoneY0;
  }
}

function buildDoors(ctx: GeometryContext, bay: BayNode, region: Region): void {
  if (bay.door !== 'hinged') {
    return;
  }

  const { boardT, depthMm } = ctx;
  const splitIntoPair = region.widthMm > MAX_SINGLE_DOOR_MM;
  const leafWidths = splitIntoPair
    ? (() => {
        const availableW = region.widthMm - DOOR_LEAF_GAP_MM;
        assertPositive(availableW, `Bay "${bay.id}" width for paired hinged doors`);
        return splitMm(availableW, [1, 1], 2);
      })()
    : [region.widthMm];

  let cursorX = region.x;
  for (let i = 0; i < leafWidths.length; i += 1) {
    const leafW = leafWidths[i];
    assertPositive(leafW, `Bay "${bay.id}" door leaf ${i} width`);
    const hingeSide: 'left' | 'right' = i === 0 ? 'left' : 'right';
    const id = `door-${bay.id}-${i}`;

    if (leafW > MAX_DOOR_LEAF_WIDTH_MM) {
      ctx.warnings.push({
        code: 'DOOR_LEAF_TOO_WIDE',
        severity: 'warning',
        message: `Door leaf width ${leafW} mm in bay "${bay.id}" exceeds MAX_DOOR_LEAF_WIDTH_MM (${MAX_DOOR_LEAF_WIDTH_MM} mm)`,
        bayId: bay.id,
        partId: id,
      });
    }

    addBoxPart(
      ctx,
      {
        id,
        thicknessMm: boardT,
        widthMm: region.heightMm,
        heightMm: leafW,
        label: splitIntoPair
          ? `Door ${hingeSide === 'left' ? 'Left' : 'Right'} (${bay.id})`
          : `Door (${bay.id})`,
        bayId: bay.id,
        canRotate: false,
        edgeBandMm: 2 * (region.heightMm + leafW),
        role: 'door',
      },
      {
        x0: cursorX,
        y0: region.y,
        z0: depthMm,
        x1: cursorX + leafW,
        y1: region.y + region.heightMm,
        z1: depthMm + boardT,
      },
      hingeSide,
    );

    cursorX += leafW + DOOR_LEAF_GAP_MM;
  }
}

/**
 * Recursively places dividers and bay contents inside `region`.
 * Split ordering:
 * - `'V'` (vertical dividers, splitting X): `children[0]` at left -> right.
 * - `'H'` (horizontal dividers, splitting Y): `children[0]` at top -> bottom.
 */
function visitNode(ctx: GeometryContext, node: LayoutNode, region: Region): void {
  if (ctx.seenNodeIds.has(node.id)) {
    throw new Error(`Duplicate layout node id: "${node.id}"`);
  }
  ctx.seenNodeIds.add(node.id);

  const { boardT, backT, depthMm, internalDepth } = ctx;

  if (node.nodeType === 'bay') {
    ctx.bays.push({
      bayId: node.id,
      x: region.x,
      y: region.y,
      widthMm: region.widthMm,
      heightMm: region.heightMm,
    });

    if (node.content === 'shelves') {
      buildShelves(ctx, node, region);
    } else if (node.content === 'drawers') {
      buildDrawers(ctx, node, region);
    } else {
      buildHanging(ctx, node, region);
    }

    buildDoors(ctx, node, region);
    return;
  }

  const dividerCount = node.children.length - 1;
  if (node.dir === 'V') {
    const availableW = region.widthMm - dividerCount * boardT;
    assertPositive(availableW, `Split "${node.id}" available width after dividers`);
    const widths = splitMm(availableW, node.ratios, node.children.length);

    let cursorX = region.x;
    for (let i = 0; i < node.children.length; i += 1) {
      const childW = widths[i];
      assertPositive(childW, `Split "${node.id}" child ${i} width`);
      visitNode(ctx, node.children[i], {
        x: cursorX,
        y: region.y,
        widthMm: childW,
        heightMm: region.heightMm,
      });
      cursorX += childW;

      if (i < dividerCount) {
        addBoxPart(
          ctx,
          {
            id: `divider-${node.id}-${i}`,
            thicknessMm: boardT,
            widthMm: region.heightMm,
            heightMm: internalDepth,
            label: `Vertical Divider ${i + 1} (${node.id})`,
            canRotate: false,
            edgeBandMm: region.heightMm,
            role: 'divider',
          },
          {
            x0: cursorX,
            y0: region.y,
            z0: backT,
            x1: cursorX + boardT,
            y1: region.y + region.heightMm,
            z1: depthMm,
          },
        );
        cursorX += boardT;
      }
    }
    return;
  }

  const availableH = region.heightMm - dividerCount * boardT;
  assertPositive(availableH, `Split "${node.id}" available height after dividers`);
  const heights = splitMm(availableH, node.ratios, node.children.length);

  let cursorTop = region.y + region.heightMm;
  for (let i = 0; i < node.children.length; i += 1) {
    const childH = heights[i];
    assertPositive(childH, `Split "${node.id}" child ${i} height`);
    const childY = cursorTop - childH;
    visitNode(ctx, node.children[i], {
      x: region.x,
      y: childY,
      widthMm: region.widthMm,
      heightMm: childH,
    });
    cursorTop = childY;

    if (i < dividerCount) {
      addBoxPart(
        ctx,
        {
          id: `divider-${node.id}-${i}`,
          thicknessMm: boardT,
          widthMm: region.widthMm,
          heightMm: internalDepth,
          label: `Horizontal Divider ${i + 1} (${node.id})`,
          canRotate: false,
          edgeBandMm: region.widthMm,
          role: 'divider',
        },
        {
          x0: region.x,
          y0: cursorTop - boardT,
          z0: backT,
          x1: region.x + region.widthMm,
          y1: cursorTop,
          z1: depthMm,
        },
      );
      cursorTop -= boardT;
    }
  }
}

function checkSheetFitWarnings(ctx: GeometryContext, sheetSize: WardrobeSpec['sheetSize']): void {
  const sheet = SHEET_SIZES_MM[sheetSize];
  const usableW = sheet.widthMm - 2 * DEFAULT_EDGE_TRIM_MM;
  const usableH = sheet.heightMm - 2 * DEFAULT_EDGE_TRIM_MM;

  for (const panels of Object.values(ctx.cutPanels)) {
    for (const panel of panels) {
      const fitsUnrotated = panel.widthMm <= usableW && panel.heightMm <= usableH;
      const fitsRotated =
        panel.canRotate && panel.heightMm <= usableW && panel.widthMm <= usableH;
      if (!fitsUnrotated && !fitsRotated) {
        ctx.warnings.push({
          code: 'EXCEEDS_USABLE_SHEET',
          severity: 'error',
          message: `Panel "${panel.label}" (${panel.widthMm}x${panel.heightMm} mm, canRotate=${panel.canRotate}) exceeds usable sheet (${usableW}x${usableH} mm)`,
          bayId: panel.bayId,
          partId: panel.id,
        });
      }
    }
  }
}

/**
 * Generates deterministic cut-list panels (grouped by thickness), 3D bounding-box parts,
 * bay bounds, and carpenter/sheet warnings from a validated WardrobeSpec.
 */
export function generateGeometry(specInput: WardrobeSpec): GeometryResult {
  const spec = WardrobeSpecSchema.parse(specInput);
  const { widthMm, heightMm, depthMm, boardThicknessMm: boardT, backThicknessMm: backT } = spec;

  const internalWidth = widthMm - 2 * boardT;
  const internalHeight = heightMm - 2 * boardT;
  const internalDepth = depthMm - backT;
  assertPositive(internalWidth, 'Carcass internal width');
  assertPositive(internalHeight, 'Carcass internal height');
  assertPositive(internalDepth, 'Carcass internal depth');

  const ctx: GeometryContext = {
    boardT,
    backT,
    depthMm,
    internalDepth,
    cutPanels: {
      [boardT]: [],
      [backT]: [],
    },
    parts3D: [],
    warnings: [],
    bays: [],
    seenNodeIds: new Set<string>(),
  };

  // Carcass outer panels (full depthMm)
  addBoxPart(
    ctx,
    {
      id: 'carcass-left',
      thicknessMm: boardT,
      widthMm: heightMm,
      heightMm: depthMm,
      label: 'Left Side Panel',
      canRotate: false,
      edgeBandMm: heightMm,
      role: 'carcass',
    },
    { x0: 0, y0: 0, z0: 0, x1: boardT, y1: heightMm, z1: depthMm },
  );

  addBoxPart(
    ctx,
    {
      id: 'carcass-right',
      thicknessMm: boardT,
      widthMm: heightMm,
      heightMm: depthMm,
      label: 'Right Side Panel',
      canRotate: false,
      edgeBandMm: heightMm,
      role: 'carcass',
    },
    { x0: widthMm - boardT, y0: 0, z0: 0, x1: widthMm, y1: heightMm, z1: depthMm },
  );

  addBoxPart(
    ctx,
    {
      id: 'carcass-bottom',
      thicknessMm: boardT,
      widthMm: internalWidth,
      heightMm: depthMm,
      label: 'Bottom Panel',
      canRotate: false,
      edgeBandMm: internalWidth,
      role: 'carcass',
    },
    { x0: boardT, y0: 0, z0: 0, x1: widthMm - boardT, y1: boardT, z1: depthMm },
  );

  addBoxPart(
    ctx,
    {
      id: 'carcass-top',
      thicknessMm: boardT,
      widthMm: internalWidth,
      heightMm: depthMm,
      label: 'Top Panel',
      canRotate: false,
      edgeBandMm: internalWidth,
      role: 'carcass',
    },
    {
      x0: boardT,
      y0: heightMm - boardT,
      z0: 0,
      x1: widthMm - boardT,
      y1: heightMm,
      z1: depthMm,
    },
  );

  // Inset back panel flush at rear, auto-split vertically when internalWidth exceeds sheet usable short side
  const sheet = SHEET_SIZES_MM[spec.sheetSize];
  const usableShortSide = Math.min(sheet.widthMm, sheet.heightMm) - 2 * DEFAULT_EDGE_TRIM_MM;
  assertPositive(usableShortSide, 'Sheet usable short side');

  const backStripCount =
    internalWidth > usableShortSide ? Math.ceil(internalWidth / usableShortSide) : 1;
  const backStripWidths =
    backStripCount === 1
      ? [internalWidth]
      : splitMm(
          internalWidth,
          Array.from({ length: backStripCount }, () => 1),
          backStripCount,
        );

  let backXCursor = boardT;
  for (let i = 0; i < backStripWidths.length; i += 1) {
    const stripW = backStripWidths[i];
    const id = backStripCount === 1 ? 'back-panel' : `back-panel-${i}`;
    const label = backStripCount === 1 ? 'Back Panel' : `Back Panel ${i + 1}/${backStripCount}`;
    addBoxPart(
      ctx,
      {
        id,
        thicknessMm: backT,
        widthMm: internalHeight,
        heightMm: stripW,
        label,
        canRotate: true,
        edgeBandMm: 0,
        role: 'back',
      },
      {
        x0: backXCursor,
        y0: boardT,
        z0: 0,
        x1: backXCursor + stripW,
        y1: heightMm - boardT,
        z1: backT,
      },
    );
    backXCursor += stripW;
  }

  visitNode(ctx, spec.root, {
    x: boardT,
    y: boardT,
    widthMm: internalWidth,
    heightMm: internalHeight,
  });

  checkSheetFitWarnings(ctx, spec.sheetSize);

  return {
    cutPanels: ctx.cutPanels,
    parts3D: ctx.parts3D,
    warnings: ctx.warnings,
    bays: ctx.bays,
  };
}
