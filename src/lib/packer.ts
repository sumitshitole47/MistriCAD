import { DEFAULT_EDGE_TRIM_MM, DEFAULT_KERF_MM, SHEET_SIZES_MM } from './constants';
import type { CutPanel } from './geometry';
import type { SheetSize } from './types';

export interface PackOptions {
  sheetSize?: SheetSize;
  sheetWidthMm?: number;
  sheetHeightMm?: number;
  kerfMm?: number;
  edgeTrimMm?: number;
}

export interface PlacedPiece {
  id: string;
  label: string;
  bayId?: string;
  thicknessMm: number;
  x: number;
  y: number;
  widthMm: number;
  heightMm: number;
  rotated: boolean;
  role: CutPanel['role'];
  edgeBandMm: number;
}

export interface PackedSheet {
  index: number;
  thicknessMm: number;
  widthMm: number;
  heightMm: number;
  usableX: number;
  usableY: number;
  usableWidthMm: number;
  usableHeightMm: number;
  placements: PlacedPiece[];
  usedAreaMm2: number;
  usableAreaMm2: number;
  wasteAreaMm2: number;
  utilization: number;
}

export interface ThicknessPackResult {
  thicknessMm: number;
  sheets: PackedSheet[];
  unplaced: CutPanel[];
  totalPieceAreaMm2: number;
  placedAreaMm2: number;
  unplacedAreaMm2: number;
  theoreticalMinSheets: number;
}

export interface PackResult {
  byThickness: Record<number, ThicknessPackResult>;
  totalSheets: number;
  unplaced: CutPanel[];
  kerfMm: number;
  edgeTrimMm: number;
  sheetWidthMm: number;
  sheetHeightMm: number;
  usableWidthMm: number;
  usableHeightMm: number;
}

interface ResolvedOptions {
  sheetWidthMm: number;
  sheetHeightMm: number;
  kerfMm: number;
  edgeTrimMm: number;
  usableX: number;
  usableY: number;
  usableWidthMm: number;
  usableHeightMm: number;
  usableAreaMm2: number;
}

interface FreeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface OpenSheet {
  index: number;
  placements: PlacedPiece[];
  freeRects: FreeRect[];
}

interface CandidateFit {
  sheetIdx: number;
  rectIdx: number;
  pw: number;
  ph: number;
  rotated: boolean;
  shortSideFit: number;
  longSideFit: number;
}

function resolvePackOptions(options?: PackOptions): ResolvedOptions {
  const sheetKey = options?.sheetSize ?? '2440x1220';
  if (!Object.prototype.hasOwnProperty.call(SHEET_SIZES_MM, sheetKey)) {
    throw new Error(`Invalid sheetSize: ${String(sheetKey)}`);
  }
  const preset = SHEET_SIZES_MM[sheetKey];
  const sheetWidthMm = options?.sheetWidthMm ?? preset.widthMm;
  const sheetHeightMm = options?.sheetHeightMm ?? preset.heightMm;
  const kerfMm = options?.kerfMm ?? DEFAULT_KERF_MM;
  const edgeTrimMm = options?.edgeTrimMm ?? DEFAULT_EDGE_TRIM_MM;

  if (typeof sheetWidthMm !== 'number' || !Number.isFinite(sheetWidthMm) || sheetWidthMm <= 0) {
    throw new Error(`sheetWidthMm must be a finite positive number, received: ${String(sheetWidthMm)}`);
  }
  if (typeof sheetHeightMm !== 'number' || !Number.isFinite(sheetHeightMm) || sheetHeightMm <= 0) {
    throw new Error(`sheetHeightMm must be a finite positive number, received: ${String(sheetHeightMm)}`);
  }
  if (typeof kerfMm !== 'number' || !Number.isFinite(kerfMm) || kerfMm < 0) {
    throw new Error(`kerfMm must be a finite non-negative number, received: ${String(kerfMm)}`);
  }
  if (typeof edgeTrimMm !== 'number' || !Number.isFinite(edgeTrimMm) || edgeTrimMm < 0) {
    throw new Error(`edgeTrimMm must be a finite non-negative number, received: ${String(edgeTrimMm)}`);
  }

  const usableWidthMm = sheetWidthMm - 2 * edgeTrimMm;
  const usableHeightMm = sheetHeightMm - 2 * edgeTrimMm;
  if (usableWidthMm <= 0 || usableHeightMm <= 0) {
    throw new Error(
      `Usable sheet dimensions must be positive (got ${usableWidthMm}x${usableHeightMm} mm after edgeTrimMm=${edgeTrimMm})`,
    );
  }

  return {
    sheetWidthMm,
    sheetHeightMm,
    kerfMm,
    edgeTrimMm,
    usableX: edgeTrimMm,
    usableY: edgeTrimMm,
    usableWidthMm,
    usableHeightMm,
    usableAreaMm2: usableWidthMm * usableHeightMm,
  };
}

function validatePanel(panel: CutPanel): void {
  if (typeof panel.widthMm !== 'number' || !Number.isFinite(panel.widthMm) || panel.widthMm <= 0) {
    throw new Error(`Panel "${panel.id}" widthMm must be finite and > 0, received: ${String(panel.widthMm)}`);
  }
  if (typeof panel.heightMm !== 'number' || !Number.isFinite(panel.heightMm) || panel.heightMm <= 0) {
    throw new Error(`Panel "${panel.id}" heightMm must be finite and > 0, received: ${String(panel.heightMm)}`);
  }
}

/** Locale-independent deterministic sort: maxSide descending, then id ascending (code-unit order). */
function sortPanelsDeterministic(panels: CutPanel[]): CutPanel[] {
  return [...panels].sort((a, b) => {
    const maxA = Math.max(a.widthMm, a.heightMm);
    const maxB = Math.max(b.widthMm, b.heightMm);
    if (maxB !== maxA) {
      return maxB - maxA;
    }
    if (a.id < b.id) {
      return -1;
    }
    if (a.id > b.id) {
      return 1;
    }
    return 0;
  });
}

function getOrientations(panel: CutPanel): { pw: number; ph: number; rotated: boolean }[] {
  if (panel.canRotate) {
    return [
      { pw: panel.widthMm, ph: panel.heightMm, rotated: false },
      { pw: panel.heightMm, ph: panel.widthMm, rotated: true },
    ];
  }
  return [{ pw: panel.widthMm, ph: panel.heightMm, rotated: false }];
}

function fitsBounds(panel: CutPanel, maxW: number, maxH: number): boolean {
  return getOrientations(panel).some(({ pw, ph }) => pw <= maxW && ph <= maxH);
}

function isBetterCandidate(candidate: CandidateFit, current: CandidateFit | null): boolean {
  if (current === null) {
    return true;
  }
  if (candidate.shortSideFit !== current.shortSideFit) {
    return candidate.shortSideFit < current.shortSideFit;
  }
  if (candidate.longSideFit !== current.longSideFit) {
    return candidate.longSideFit < current.longSideFit;
  }
  if (candidate.sheetIdx !== current.sheetIdx) {
    return candidate.sheetIdx < current.sheetIdx;
  }
  if (candidate.rectIdx !== current.rectIdx) {
    return candidate.rectIdx < current.rectIdx;
  }
  return Number(candidate.rotated) < Number(current.rotated);
}

function findBestFit(
  sheets: OpenSheet[],
  panel: CutPanel,
  startSheetIdx = 0,
): CandidateFit | null {
  const orientations = getOrientations(panel);
  let best: CandidateFit | null = null;

  for (let sheetIdx = startSheetIdx; sheetIdx < sheets.length; sheetIdx += 1) {
    const freeRects = sheets[sheetIdx].freeRects;
    for (let rectIdx = 0; rectIdx < freeRects.length; rectIdx += 1) {
      const rect = freeRects[rectIdx];
      for (const { pw, ph, rotated } of orientations) {
        if (pw > rect.w || ph > rect.h) {
          continue;
        }
        const leftoverW = rect.w - pw;
        const leftoverH = rect.h - ph;
        const candidate: CandidateFit = {
          sheetIdx,
          rectIdx,
          pw,
          ph,
          rotated,
          shortSideFit: Math.min(leftoverW, leftoverH),
          longSideFit: Math.max(leftoverW, leftoverH),
        };
        if (isBetterCandidate(candidate, best)) {
          best = candidate;
        }
      }
    }
  }

  return best;
}

/**
 * Guillotine Split Along Shorter Leftover Axis (Jylänki SLAS), subtracting kerfMm at every cut.
 */
function splitFreeRect(rect: FreeRect, pw: number, ph: number, kerfMm: number): FreeRect[] {
  const leftoverW = rect.w - pw;
  const leftoverH = rect.h - ph;
  const subRects: FreeRect[] = [];

  if (leftoverW <= leftoverH) {
    // Horizontal cut across full rect.w
    const right: FreeRect = {
      x: rect.x + pw + kerfMm,
      y: rect.y,
      w: rect.w - pw - kerfMm,
      h: ph,
    };
    const top: FreeRect = {
      x: rect.x,
      y: rect.y + ph + kerfMm,
      w: rect.w,
      h: rect.h - ph - kerfMm,
    };
    if (right.w > 0 && right.h > 0) {
      subRects.push(right);
    }
    if (top.w > 0 && top.h > 0) {
      subRects.push(top);
    }
  } else {
    // Vertical cut across full rect.h
    const top: FreeRect = {
      x: rect.x,
      y: rect.y + ph + kerfMm,
      w: pw,
      h: rect.h - ph - kerfMm,
    };
    const right: FreeRect = {
      x: rect.x + pw + kerfMm,
      y: rect.y,
      w: rect.w - pw - kerfMm,
      h: rect.h,
    };
    if (top.w > 0 && top.h > 0) {
      subRects.push(top);
    }
    if (right.w > 0 && right.h > 0) {
      subRects.push(right);
    }
  }

  return subRects;
}

function makePlacedPiece(
  panel: CutPanel,
  thicknessMm: number,
  x: number,
  y: number,
  widthMm: number,
  heightMm: number,
  rotated: boolean,
): PlacedPiece {
  const piece: PlacedPiece = {
    id: panel.id,
    label: panel.label,
    thicknessMm,
    x,
    y,
    widthMm,
    heightMm,
    rotated,
    role: panel.role,
    edgeBandMm: panel.edgeBandMm,
  };
  if (panel.bayId !== undefined) {
    piece.bayId = panel.bayId;
  }
  return piece;
}

function finalizeSheet(
  index: number,
  thicknessMm: number,
  placements: PlacedPiece[],
  opts: ResolvedOptions,
): PackedSheet {
  const usedAreaMm2 = placements.reduce((sum, p) => sum + p.widthMm * p.heightMm, 0);
  return {
    index,
    thicknessMm,
    widthMm: opts.sheetWidthMm,
    heightMm: opts.sheetHeightMm,
    usableX: opts.usableX,
    usableY: opts.usableY,
    usableWidthMm: opts.usableWidthMm,
    usableHeightMm: opts.usableHeightMm,
    placements,
    usedAreaMm2,
    usableAreaMm2: opts.usableAreaMm2,
    wasteAreaMm2: opts.usableAreaMm2 - usedAreaMm2,
    utilization: usedAreaMm2 / opts.usableAreaMm2,
  };
}

function finalizeThickness(
  thicknessMm: number,
  sortedPanels: CutPanel[],
  sheets: PackedSheet[],
  unplaced: CutPanel[],
  usableAreaMm2: number,
): ThicknessPackResult {
  const totalPieceAreaMm2 = sortedPanels.reduce((sum, p) => sum + p.widthMm * p.heightMm, 0);
  const placedAreaMm2 = sheets.reduce((sum, s) => sum + s.usedAreaMm2, 0);
  const unplacedAreaMm2 = unplaced.reduce((sum, p) => sum + p.widthMm * p.heightMm, 0);

  return {
    thicknessMm,
    sheets,
    unplaced,
    totalPieceAreaMm2,
    placedAreaMm2,
    unplacedAreaMm2,
    theoreticalMinSheets: theoreticalMinSheets(sortedPanels, usableAreaMm2),
  };
}

/**
 * Returns the theoretical lower bound on full sheets needed: `ceil(totalPieceArea / usableSheetAreaMm2)`,
 * or `0` when total piece area is `0`.
 */
export function theoreticalMinSheets(panels: CutPanel[], usableSheetAreaMm2: number): number {
  if (
    typeof usableSheetAreaMm2 !== 'number' ||
    !Number.isFinite(usableSheetAreaMm2) ||
    usableSheetAreaMm2 <= 0
  ) {
    throw new Error(
      `usableSheetAreaMm2 must be a finite positive number, received: ${String(usableSheetAreaMm2)}`,
    );
  }

  let totalArea = 0;
  for (const panel of panels) {
    validatePanel(panel);
    totalArea += panel.widthMm * panel.heightMm;
  }
  if (totalArea === 0) {
    return 0;
  }
  return Math.ceil(totalArea / usableSheetAreaMm2);
}

/**
 * Packs panels of a single thickness using guillotine Best Short Side Fit (BSSF)
 * with Split Along Shorter Leftover Axis (SLAS) and deterministic sorting.
 */
export function packPanels(
  panels: CutPanel[],
  thicknessMm: number,
  options?: PackOptions,
): ThicknessPackResult {
  const opts = resolvePackOptions(options);
  for (const panel of panels) {
    validatePanel(panel);
  }

  const sorted = sortPanelsDeterministic(panels);
  const openSheets: OpenSheet[] = [];
  const unplaced: CutPanel[] = [];

  for (const panel of sorted) {
    if (!fitsBounds(panel, opts.usableWidthMm, opts.usableHeightMm)) {
      unplaced.push(panel);
      continue;
    }

    let fit = findBestFit(openSheets, panel, 0);
    if (fit === null) {
      const freshIdx = openSheets.length;
      openSheets.push({
        index: freshIdx,
        placements: [],
        freeRects: [
          {
            x: opts.usableX,
            y: opts.usableY,
            w: opts.usableWidthMm,
            h: opts.usableHeightMm,
          },
        ],
      });
      fit = findBestFit(openSheets, panel, freshIdx);
      if (fit === null) {
        openSheets.pop();
        unplaced.push(panel);
        continue;
      }
    }

    const sheet = openSheets[fit.sheetIdx];
    const rect = sheet.freeRects.splice(fit.rectIdx, 1)[0];
    sheet.placements.push(
      makePlacedPiece(panel, thicknessMm, rect.x, rect.y, fit.pw, fit.ph, fit.rotated),
    );
    const subRects = splitFreeRect(rect, fit.pw, fit.ph, opts.kerfMm);
    sheet.freeRects.push(...subRects);
  }

  const sheets = openSheets.map((s) => finalizeSheet(s.index, thicknessMm, s.placements, opts));
  return finalizeThickness(thicknessMm, sorted, sheets, unplaced, opts.usableAreaMm2);
}

function getSortedThicknessKeys(cutPanels: Record<number, CutPanel[]>): number[] {
  return Object.keys(cutPanels)
    .map((key) => Number(key))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
}

/**
 * Packs cut panels strictly grouped by thickness using guillotine BSSF + SLAS.
 */
export function packSheets(
  cutPanels: Record<number, CutPanel[]>,
  options?: PackOptions,
): PackResult {
  const opts = resolvePackOptions(options);
  const byThickness: Record<number, ThicknessPackResult> = {};
  const allUnplaced: CutPanel[] = [];
  let totalSheets = 0;

  for (const thicknessMm of getSortedThicknessKeys(cutPanels)) {
    const result = packPanels(cutPanels[thicknessMm] ?? [], thicknessMm, options);
    byThickness[thicknessMm] = result;
    totalSheets += result.sheets.length;
    allUnplaced.push(...result.unplaced);
  }

  return {
    byThickness,
    totalSheets,
    unplaced: allUnplaced,
    kerfMm: opts.kerfMm,
    edgeTrimMm: opts.edgeTrimMm,
    sheetWidthMm: opts.sheetWidthMm,
    sheetHeightMm: opts.sheetHeightMm,
    usableWidthMm: opts.usableWidthMm,
    usableHeightMm: opts.usableHeightMm,
  };
}

/**
 * Sequential strip (shelf) baseline packer per thickness group with NO rotation.
 * Uses the same deterministic `(maxSide desc, id asc)` ordering, `edgeTrimMm`, and `kerfMm`.
 */
export function packNaiveBaseline(
  cutPanels: Record<number, CutPanel[]>,
  options?: PackOptions,
): PackResult {
  const opts = resolvePackOptions(options);
  const byThickness: Record<number, ThicknessPackResult> = {};
  const allUnplaced: CutPanel[] = [];
  let totalSheets = 0;

  const usableRight = opts.usableX + opts.usableWidthMm;
  const usableTop = opts.usableY + opts.usableHeightMm;

  for (const thicknessMm of getSortedThicknessKeys(cutPanels)) {
    const panels = cutPanels[thicknessMm] ?? [];
    for (const panel of panels) {
      validatePanel(panel);
    }
    const sorted = sortPanelsDeterministic(panels);

    const sheetPlacements: PlacedPiece[][] = [];
    const unplaced: CutPanel[] = [];
    let cursorX = opts.usableX;
    let cursorY = opts.usableY;
    let stripHeight = 0;

    for (const panel of sorted) {
      if (panel.widthMm > opts.usableWidthMm || panel.heightMm > opts.usableHeightMm) {
        unplaced.push(panel);
        continue;
      }

      if (sheetPlacements.length === 0) {
        sheetPlacements.push([]);
      }

      const fitsCurrentStrip =
        cursorX + panel.widthMm <= usableRight && cursorY + panel.heightMm <= usableTop;

      if (!fitsCurrentStrip) {
        const nextStripY = cursorY + stripHeight + opts.kerfMm;
        if (nextStripY + panel.heightMm <= usableTop) {
          cursorX = opts.usableX;
          cursorY = nextStripY;
          stripHeight = 0;
        } else {
          sheetPlacements.push([]);
          cursorX = opts.usableX;
          cursorY = opts.usableY;
          stripHeight = 0;
        }
      }

      const currentSheet = sheetPlacements[sheetPlacements.length - 1];
      currentSheet.push(
        makePlacedPiece(panel, thicknessMm, cursorX, cursorY, panel.widthMm, panel.heightMm, false),
      );
      cursorX += panel.widthMm + opts.kerfMm;
      stripHeight = Math.max(stripHeight, panel.heightMm);
    }

    const sheets = sheetPlacements.map((placements, idx) =>
      finalizeSheet(idx, thicknessMm, placements, opts),
    );
    const thicknessResult = finalizeThickness(
      thicknessMm,
      sorted,
      sheets,
      unplaced,
      opts.usableAreaMm2,
    );
    byThickness[thicknessMm] = thicknessResult;
    totalSheets += sheets.length;
    allUnplaced.push(...unplaced);
  }

  return {
    byThickness,
    totalSheets,
    unplaced: allUnplaced,
    kerfMm: opts.kerfMm,
    edgeTrimMm: opts.edgeTrimMm,
    sheetWidthMm: opts.sheetWidthMm,
    sheetHeightMm: opts.sheetHeightMm,
    usableWidthMm: opts.usableWidthMm,
    usableHeightMm: opts.usableHeightMm,
  };
}
