import {
  CHANNELS_PER_DRAWER,
  HANDLES_PER_DOOR_LEAF,
  HANDLES_PER_DRAWER,
  HINGES_PER_DOOR_LEAF,
  LAMINATE_AREA_LABEL,
  RATES_DISCLAIMER,
  SAMPLE_INR_RATES,
} from './constants';
import type { GeometryResult } from './geometry';
import type { PackResult } from './packer';
import type { PlywoodGrade, WardrobeSpec } from './types';

export interface GradeSheetRate {
  thick: number;
  thin: number;
}

export interface BomRates {
  sheetByGrade: Record<PlywoodGrade, GradeSheetRate>;
  edgeBandingPerMetreInr: number;
  laminatePerSqMInr: number;
  hingePerPieceInr: number;
  drawerChannelPerPairInr: number;
  handlePerPieceInr: number;
}

export interface PartialBomRates {
  sheetByGrade?: Partial<Record<PlywoodGrade, Partial<GradeSheetRate>>>;
  edgeBandingPerMetreInr?: number;
  laminatePerSqMInr?: number;
  hingePerPieceInr?: number;
  drawerChannelPerPairInr?: number;
  handlePerPieceInr?: number;
}

export interface BomLineItem {
  key: string;
  label: string;
  quantity: number;
  unit: string;
  unitRateInr: number;
  amountInr: number;
  note?: string;
}

export interface BomResult {
  sheetCounts: {
    byThickness: Record<number, number>;
    total: number;
  };
  edgeBandingMetres: number;
  laminateAreaSqM: number;
  laminateAreaLabel: typeof LAMINATE_AREA_LABEL;
  hinges: number;
  drawerChannels: number;
  handles: number;
  ratesDisclaimer: typeof RATES_DISCLAIMER;
  ratesUsed: BomRates;
  lineItems: BomLineItem[];
  totalInr: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function assertNonNegativeFinite(value: number, label: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`${label} must be a finite non-negative number, received: ${String(value)}`);
  }
}

function resolveRates(overrides?: PartialBomRates): BomRates {
  const grades: PlywoodGrade[] = ['BWP', 'BWR', 'MR', 'MDF'];
  const sheetByGrade = {} as Record<PlywoodGrade, GradeSheetRate>;

  for (const grade of grades) {
    const base = SAMPLE_INR_RATES.sheetByGrade[grade];
    const override = overrides?.sheetByGrade?.[grade];
    const thick = override?.thick ?? base.thick;
    const thin = override?.thin ?? base.thin;
    assertNonNegativeFinite(thick, `sheetByGrade.${grade}.thick`);
    assertNonNegativeFinite(thin, `sheetByGrade.${grade}.thin`);
    sheetByGrade[grade] = { thick, thin };
  }

  const edgeBandingPerMetreInr =
    overrides?.edgeBandingPerMetreInr ?? SAMPLE_INR_RATES.edgeBandingPerMetreInr;
  const laminatePerSqMInr = overrides?.laminatePerSqMInr ?? SAMPLE_INR_RATES.laminatePerSqMInr;
  const hingePerPieceInr = overrides?.hingePerPieceInr ?? SAMPLE_INR_RATES.hingePerPieceInr;
  const drawerChannelPerPairInr =
    overrides?.drawerChannelPerPairInr ?? SAMPLE_INR_RATES.drawerChannelPerPairInr;
  const handlePerPieceInr = overrides?.handlePerPieceInr ?? SAMPLE_INR_RATES.handlePerPieceInr;

  assertNonNegativeFinite(edgeBandingPerMetreInr, 'edgeBandingPerMetreInr');
  assertNonNegativeFinite(laminatePerSqMInr, 'laminatePerSqMInr');
  assertNonNegativeFinite(hingePerPieceInr, 'hingePerPieceInr');
  assertNonNegativeFinite(drawerChannelPerPairInr, 'drawerChannelPerPairInr');
  assertNonNegativeFinite(handlePerPieceInr, 'handlePerPieceInr');

  return {
    sheetByGrade,
    edgeBandingPerMetreInr,
    laminatePerSqMInr,
    hingePerPieceInr,
    drawerChannelPerPairInr,
    handlePerPieceInr,
  };
}

/**
 * Generates a Bill of Materials and sample INR estimate from a WardrobeSpec,
 * GeometryResult, and PackResult.
 *
 * Laminate area formula (labeled as `"estimate"`):
 * - Exterior carcass sides: `2 * heightMm * depthMm`
 * - Exterior carcass top: `widthMm * depthMm`
 * - Outer faces of all `door` and `drawer_front` cut panels
 * Converted from mm^2 to m^2 and rounded to 2 decimal places.
 *
 * Rates default to `SAMPLE_INR_RATES` (`"sample rates, not market rates"`) and are never mutated.
 */
export function generateBom(
  spec: WardrobeSpec,
  geometry: GeometryResult,
  packResult: PackResult,
  rateOverrides?: PartialBomRates,
): BomResult {
  const ratesUsed = resolveRates(rateOverrides);
  const gradeRates = ratesUsed.sheetByGrade[spec.plywoodGrade];

  const byThickness: Record<number, number> = {};
  const thicknessKeys = Object.keys(packResult.byThickness)
    .map((k) => Number(k))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);

  const lineItems: BomLineItem[] = [];
  let totalSheets = 0;

  for (const thicknessMm of thicknessKeys) {
    const count = packResult.byThickness[thicknessMm]?.sheets.length ?? 0;
    byThickness[thicknessMm] = count;
    totalSheets += count;

    if (count > 0) {
      const unitRateInr = thicknessMm === spec.backThicknessMm ? gradeRates.thin : gradeRates.thick;
      lineItems.push({
        key: `sheets-${thicknessMm}mm`,
        label: `${spec.plywoodGrade} ${thicknessMm}mm Sheet (${packResult.sheetWidthMm}x${packResult.sheetHeightMm}mm)`,
        quantity: count,
        unit: 'sheet',
        unitRateInr,
        amountInr: round2(count * unitRateInr),
      });
    }
  }

  let totalEdgeBandMm = 0;
  let frontLaminateAreaMm2 = 0;
  for (const panels of Object.values(geometry.cutPanels)) {
    for (const panel of panels) {
      totalEdgeBandMm += panel.edgeBandMm;
      if (panel.role === 'door' || panel.role === 'drawer_front') {
        frontLaminateAreaMm2 += panel.widthMm * panel.heightMm;
      }
    }
  }

  const edgeBandingMetres = round2(totalEdgeBandMm / 1000);
  const carcassLaminateAreaMm2 = 2 * spec.heightMm * spec.depthMm + spec.widthMm * spec.depthMm;
  const laminateAreaSqM = round2((carcassLaminateAreaMm2 + frontLaminateAreaMm2) / 1_000_000);

  const doorLeafCount = geometry.parts3D.filter((p) => p.role === 'door').length;
  const drawerCount = geometry.parts3D.filter((p) => p.role === 'drawer_front').length;

  const hinges = doorLeafCount * HINGES_PER_DOOR_LEAF;
  const drawerChannels = drawerCount * CHANNELS_PER_DRAWER;
  const handles = doorLeafCount * HANDLES_PER_DOOR_LEAF + drawerCount * HANDLES_PER_DRAWER;

  lineItems.push({
    key: 'edge-banding',
    label: 'Edge Banding',
    quantity: edgeBandingMetres,
    unit: 'm',
    unitRateInr: ratesUsed.edgeBandingPerMetreInr,
    amountInr: round2(edgeBandingMetres * ratesUsed.edgeBandingPerMetreInr),
  });

  lineItems.push({
    key: 'laminate',
    label: `Laminate (${LAMINATE_AREA_LABEL})`,
    quantity: laminateAreaSqM,
    unit: 'sq m',
    unitRateInr: ratesUsed.laminatePerSqMInr,
    amountInr: round2(laminateAreaSqM * ratesUsed.laminatePerSqMInr),
    note: LAMINATE_AREA_LABEL,
  });

  if (hinges > 0) {
    lineItems.push({
      key: 'hinges',
      label: 'Soft-Close Hinges',
      quantity: hinges,
      unit: 'pc',
      unitRateInr: ratesUsed.hingePerPieceInr,
      amountInr: round2(hinges * ratesUsed.hingePerPieceInr),
    });
  }

  if (drawerChannels > 0) {
    lineItems.push({
      key: 'drawer-channels',
      label: 'Drawer Channels',
      quantity: drawerChannels,
      unit: 'pair',
      unitRateInr: ratesUsed.drawerChannelPerPairInr,
      amountInr: round2(drawerChannels * ratesUsed.drawerChannelPerPairInr),
    });
  }

  if (handles > 0) {
    lineItems.push({
      key: 'handles',
      label: 'Handles',
      quantity: handles,
      unit: 'pc',
      unitRateInr: ratesUsed.handlePerPieceInr,
      amountInr: round2(handles * ratesUsed.handlePerPieceInr),
    });
  }

  const totalInr = round2(lineItems.reduce((sum, item) => sum + item.amountInr, 0));

  return {
    sheetCounts: {
      byThickness,
      total: totalSheets,
    },
    edgeBandingMetres,
    laminateAreaSqM,
    laminateAreaLabel: LAMINATE_AREA_LABEL,
    hinges,
    drawerChannels,
    handles,
    ratesDisclaimer: RATES_DISCLAIMER,
    ratesUsed,
    lineItems,
    totalInr,
  };
}
