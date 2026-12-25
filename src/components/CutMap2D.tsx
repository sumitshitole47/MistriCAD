'use client';

import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import {
  DEFAULT_BACK_THICKNESS_MM,
  DEFAULT_BOARD_THICKNESS_MM,
  DEFAULT_EDGE_TRIM_MM,
  DEFAULT_KERF_MM,
} from '@/lib/constants';
import { type CutPanel } from '@/lib/geometry';
import {
  packNaiveBaseline,
  packSheets,
  theoreticalMinSheets,
  type PackedSheet,
  type PackResult,
  type PlacedPiece,
} from '@/lib/packer';
import { type SheetSize } from '@/lib/types';

export interface CutMap2DProps {
  cutPanels: Record<number, CutPanel[]>;
  sheetSize: SheetSize;
  boardThicknessMm?: number;
  backThicknessMm?: number;
  kerfMm?: number;
  edgeTrimMm?: number;
  selectedPartId?: string | null;
  onSelectPanel?: (piece: PlacedPiece | null) => void;
}

type PanelRole = PlacedPiece['role'];

interface RoleStyle {
  label: string;
  fill: string;
  stroke: string;
  text: string;
}

const ROLE_ORDER: PanelRole[] = [
  'carcass',
  'divider',
  'shelf',
  'door',
  'drawer_front',
  'drawer_box',
  'back',
];

const ROLE_STYLES: Record<PanelRole, RoleStyle> = {
  carcass: {
    label: 'Carcass',
    fill: '#d9c5a7',
    stroke: '#8a6f4b',
    text: '#382a18',
  },
  divider: {
    label: 'Divider',
    fill: '#cbb8a8',
    stroke: '#786352',
    text: '#33271e',
  },
  shelf: {
    label: 'Shelf',
    fill: '#c4d1be',
    stroke: '#5b7254',
    text: '#22301f',
  },
  door: {
    label: 'Door',
    fill: '#becee0',
    stroke: '#4b6882',
    text: '#1c2d3d',
  },
  drawer_front: {
    label: 'Drawer Front',
    fill: '#e3bfb0',
    stroke: '#9a5941',
    text: '#452216',
  },
  drawer_box: {
    label: 'Drawer Box',
    fill: '#e9e1d3',
    stroke: '#857864',
    text: '#373025',
  },
  back: {
    label: 'Back',
    fill: '#d4d8dc',
    stroke: '#646f79',
    text: '#242b31',
  },
};

function flipY(sheetHeightMm: number, y: number, heightMm: number): number {
  return sheetHeightMm - y - heightMm;
}

function formatPct(ratio: number): string {
  if (!Number.isFinite(ratio)) {
    return '0.0%';
  }
  return `${(ratio * 100).toFixed(1)}%`;
}

function truncateText(text: string, maxChars: number): string {
  if (maxChars <= 0) {
    return '';
  }
  if (text.length <= maxChars) {
    return text;
  }
  if (maxChars <= 2) {
    return text.slice(0, maxChars);
  }
  return `${text.slice(0, maxChars - 1).trimEnd()}…`;
}

function getGroupTitle(
  thicknessMm: number,
  boardThicknessMm: number,
  backThicknessMm: number,
): string {
  if (boardThicknessMm !== backThicknessMm) {
    if (thicknessMm === boardThicknessMm) {
      return `${thicknessMm} mm Carcass / Doors / Shelves`;
    }
    if (thicknessMm === backThicknessMm) {
      return `${thicknessMm} mm Back / Drawer Bottoms`;
    }
  }
  return `${thicknessMm} mm Sheets`;
}

function buildPieceAriaLabel(piece: PlacedPiece): string {
  const rotation = piece.rotated ? 'Rotated 90 degrees' : 'Grain aligned';
  const bay = piece.bayId ? `, bay ${piece.bayId}` : '';
  return `${piece.label}, ${ROLE_STYLES[piece.role].label}, ${piece.widthMm} by ${piece.heightMm} mm, ${piece.thicknessMm} mm thick, edge banding ${piece.edgeBandMm} mm, ${rotation}${bay}`;
}

interface SheetCardProps {
  sheet: PackedSheet;
  svgIdPrefix: string;
  edgeTrimMm: number;
  kerfMm: number;
  selectedId: string | null;
  hoveredId: string | null;
  focusedId: string | null;
  onHover: (piece: PlacedPiece | null) => void;
  onFocus: (id: string | null) => void;
  onToggleSelect: (piece: PlacedPiece) => void;
}

function SheetCard({
  sheet,
  svgIdPrefix,
  edgeTrimMm,
  kerfMm,
  selectedId,
  hoveredId,
  focusedId,
  onHover,
  onFocus,
  onToggleSelect,
}: SheetCardProps) {
  const patternId = `${svgIdPrefix}-hatch-${sheet.thicknessMm}-${sheet.index}`;
  const usableSvgY = flipY(sheet.heightMm, sheet.usableY, sheet.usableHeightMm);

  const handleKeyDown = (e: KeyboardEvent<SVGGElement>, piece: PlacedPiece) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onToggleSelect(piece);
    }
  };

  return (
    <article className="rounded-xl border border-stone-300/90 bg-white p-3.5 shadow-sm print:break-inside-avoid print:border-stone-400 print:shadow-none">
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-200 pb-2">
        <div className="flex items-baseline gap-2">
          <h4 className="text-sm font-semibold text-stone-900">
            Sheet {sheet.index + 1}
          </h4>
          <span className="font-mono text-xs text-stone-500">
            {sheet.widthMm} × {sheet.heightMm} mm · {sheet.thicknessMm} mm
          </span>
          <span className="font-mono text-[11px] text-stone-400">
            {sheet.placements.length} {sheet.placements.length === 1 ? 'part' : 'parts'}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden font-mono text-[11px] text-stone-400 sm:inline">
            trim {edgeTrimMm} mm · kerf {kerfMm} mm
          </span>
          <span className="rounded-md border border-stone-200 bg-stone-100 px-2 py-0.5 font-mono text-xs font-semibold text-stone-800 print:bg-white">
            {formatPct(sheet.utilization)} used
          </span>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-stone-200 bg-stone-50/70">
        <svg
          viewBox={`0 0 ${sheet.widthMm} ${sheet.heightMm}`}
          className="block h-auto w-full select-none"
          preserveAspectRatio="xMidYMid meet"
          role="group"
          aria-label={`Sheet ${sheet.index + 1}, ${sheet.thicknessMm} mm, ${sheet.widthMm} by ${sheet.heightMm} mm, ${formatPct(sheet.utilization)} utilized`}
        >
          <defs>
            <pattern
              id={patternId}
              width="36"
              height="36"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="36" height="36" fill="#faf9f7" />
              <line
                x1="0"
                y1="0"
                x2="0"
                y2="36"
                stroke="#d6d3d1"
                strokeWidth="3"
              />
            </pattern>
            {sheet.placements.map((piece, idx) => {
              const clipId = `${svgIdPrefix}-clip-${sheet.thicknessMm}-${sheet.index}-${idx}`;
              const px = piece.x;
              const py = flipY(sheet.heightMm, piece.y, piece.heightMm);
              const pad = Math.min(8, piece.widthMm * 0.08, piece.heightMm * 0.08);
              return (
                <clipPath key={clipId} id={clipId}>
                  <rect
                    x={px + pad}
                    y={py + pad}
                    width={Math.max(0, piece.widthMm - pad * 2)}
                    height={Math.max(0, piece.heightMm - pad * 2)}
                  />
                </clipPath>
              );
            })}
          </defs>

          {/* Outer sheet boundary (trim waste area) */}
          <rect
            x={0}
            y={0}
            width={sheet.widthMm}
            height={sheet.heightMm}
            fill="#e7e5e4"
            stroke="#57534e"
            strokeWidth={5}
          />

          {/* Usable area inset by edgeTrimMm with hatched offcut pattern */}
          <rect
            x={sheet.usableX}
            y={usableSvgY}
            width={sheet.usableWidthMm}
            height={sheet.usableHeightMm}
            fill={`url(#${patternId})`}
            stroke="#78716c"
            strokeWidth={3}
            strokeDasharray="18 10"
          />

          {/* Placed panels (bottom-left origin flipped into SVG coords) */}
          {sheet.placements.map((piece, idx) => {
            const style = ROLE_STYLES[piece.role];
            const clipId = `${svgIdPrefix}-clip-${sheet.thicknessMm}-${sheet.index}-${idx}`;
            const px = piece.x;
            const py = flipY(sheet.heightMm, piece.y, piece.heightMm);
            const isSelected = selectedId === piece.id;
            const isHovered = hoveredId === piece.id;
            const isFocused = focusedId === piece.id;

            const showTwoLines = piece.widthMm >= 170 && piece.heightMm >= 120;
            const showDimsOnly = !showTwoLines && piece.widthMm >= 135 && piece.heightMm >= 58;
            const showRotateCorner = piece.rotated && piece.widthMm >= 190 && piece.heightMm >= 120;
            const showRotateOnly =
              piece.rotated && !showTwoLines && !showDimsOnly && piece.widthMm >= 56 && piece.heightMm >= 48;

            const labelFont = Math.max(26, Math.min(44, piece.heightMm * 0.22, piece.widthMm * 0.085));
            const dimsFont = Math.max(22, Math.min(34, piece.heightMm * 0.17, piece.widthMm * 0.075));
            const textPad = showRotateCorner ? 48 : 20;
            const maxLabelChars = Math.floor((piece.widthMm - textPad - 12) / (labelFont * 0.56));
            const labelText = showTwoLines ? truncateText(piece.label, maxLabelChars) : '';
            const dimsText = `${piece.widthMm}×${piece.heightMm}${piece.widthMm >= 215 ? ' mm' : ''}`;
            const compactDimsText = showRotateCorner || !piece.rotated
              ? `${piece.widthMm}×${piece.heightMm}`
              : `↻ ${piece.widthMm}×${piece.heightMm}`;

            const strokeColor = isSelected
              ? '#1c1917'
              : isFocused
                ? '#c26a4a'
                : isHovered
                  ? '#292524'
                  : style.stroke;
            const strokeWidth = isSelected ? 7 : isFocused ? 6 : isHovered ? 5 : 2.5;

            return (
              <g
                key={`${piece.id}-${idx}`}
                role="button"
                tabIndex={0}
                aria-label={buildPieceAriaLabel(piece)}
                aria-pressed={isSelected}
                onMouseEnter={() => onHover(piece)}
                onMouseLeave={() => onHover(null)}
                onFocus={() => onFocus(piece.id)}
                onBlur={() => onFocus(null)}
                onClick={() => onToggleSelect(piece)}
                onKeyDown={(e) => handleKeyDown(e, piece)}
                className="cursor-pointer outline-none"
              >
                <title>{`${piece.label} · ${piece.widthMm}×${piece.heightMm} mm · ${piece.thicknessMm} mm${piece.rotated ? ' · Rotated 90°' : ''}`}</title>
                <rect
                  x={px}
                  y={py}
                  width={piece.widthMm}
                  height={piece.heightMm}
                  fill={style.fill}
                  fillOpacity={isSelected ? 1 : isHovered ? 0.96 : 0.9}
                  stroke={strokeColor}
                  strokeWidth={strokeWidth}
                />

                {isSelected || isFocused ? (
                  <rect
                    x={px + 8}
                    y={py + 8}
                    width={Math.max(0, piece.widthMm - 16)}
                    height={Math.max(0, piece.heightMm - 16)}
                    fill="none"
                    stroke={isFocused && !isSelected ? '#c26a4a' : '#ffffff'}
                    strokeOpacity={0.85}
                    strokeWidth={3.5}
                    pointerEvents="none"
                  />
                ) : null}

                <g clipPath={`url(#${clipId})`} pointerEvents="none">
                  {showTwoLines ? (
                    <>
                      <text
                        x={px + piece.widthMm / 2}
                        y={py + piece.heightMm / 2 - dimsFont * 0.48}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={labelFont}
                        fontWeight={600}
                        fill={style.text}
                      >
                        {labelText}
                      </text>
                      <text
                        x={px + piece.widthMm / 2}
                        y={py + piece.heightMm / 2 + labelFont * 0.62}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={dimsFont}
                        fontWeight={500}
                        fill={style.text}
                        opacity={0.85}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {dimsText}
                      </text>
                    </>
                  ) : null}

                  {showDimsOnly ? (
                    <text
                      x={px + piece.widthMm / 2}
                      y={py + piece.heightMm / 2}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={Math.max(22, Math.min(34, piece.heightMm * 0.34, piece.widthMm * 0.11))}
                      fontWeight={600}
                      fill={style.text}
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    >
                      {compactDimsText}
                    </text>
                  ) : null}

                  {showRotateCorner ? (
                    <text
                      x={px + piece.widthMm - 18}
                      y={py + 22}
                      textAnchor="end"
                      dominantBaseline="central"
                      fontSize={Math.max(28, Math.min(40, piece.heightMm * 0.22))}
                      fontWeight={700}
                      fill={style.text}
                      opacity={0.85}
                    >
                      ↻
                    </text>
                  ) : null}

                  {showRotateOnly ? (
                    <text
                      x={px + piece.widthMm / 2}
                      y={py + piece.heightMm / 2}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={Math.max(24, Math.min(36, piece.heightMm * 0.55, piece.widthMm * 0.55))}
                      fontWeight={700}
                      fill={style.text}
                    >
                      ↻
                    </text>
                  ) : null}
                </g>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-stone-400">
        <span>origin (0, 0) bottom-left</span>
        <span>
          waste {Math.round(sheet.wasteAreaMm2 / 10000) / 100} m²
        </span>
      </div>
    </article>
  );
}

export function CutMap2D({
  cutPanels,
  sheetSize,
  boardThicknessMm = DEFAULT_BOARD_THICKNESS_MM,
  backThicknessMm = DEFAULT_BACK_THICKNESS_MM,
  kerfMm = DEFAULT_KERF_MM,
  edgeTrimMm = DEFAULT_EDGE_TRIM_MM,
  selectedPartId,
  onSelectPanel,
}: CutMap2DProps) {
  const rawId = useId();
  const svgIdPrefix = rawId.replace(/[^a-zA-Z0-9_-]/g, '');

  const [hoveredPiece, setHoveredPiece] = useState<PlacedPiece | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);

  const effectiveSelectedId =
    selectedPartId !== undefined ? selectedPartId : internalSelectedId;

  const analysis = useMemo(() => {
    const options = { sheetSize, kerfMm, edgeTrimMm };
    const optimized: PackResult = packSheets(cutPanels, options);
    const baseline: PackResult = packNaiveBaseline(cutPanels, options);
    const usableAreaMm2 = optimized.usableWidthMm * optimized.usableHeightMm;

    const thicknessKeys = Object.keys(optimized.byThickness)
      .map((k) => Number(k))
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);

    let totalPlacedAreaMm2 = 0;
    let totalTheoreticalMin = 0;
    const pieceById = new Map<string, PlacedPiece>();

    for (const t of thicknessKeys) {
      const group = optimized.byThickness[t];
      totalPlacedAreaMm2 += group.placedAreaMm2;
      totalTheoreticalMin += theoreticalMinSheets(cutPanels[t] ?? [], usableAreaMm2);
      for (const sheet of group.sheets) {
        for (const piece of sheet.placements) {
          pieceById.set(piece.id, piece);
        }
      }
    }

    const totalUsableAreaMm2 = optimized.totalSheets * usableAreaMm2;
    const overallUtilization =
      optimized.totalSheets === 0 || totalUsableAreaMm2 <= 0
        ? 0
        : totalPlacedAreaMm2 / totalUsableAreaMm2;

    return {
      optimized,
      baseline,
      thicknessKeys,
      totalTheoreticalMin,
      overallUtilization,
      pieceById,
    };
  }, [cutPanels, sheetSize, kerfMm, edgeTrimMm]);

  const {
    optimized,
    baseline,
    thicknessKeys,
    totalTheoreticalMin,
    overallUtilization,
    pieceById,
  } = analysis;

  const selectedPiece = effectiveSelectedId
    ? pieceById.get(effectiveSelectedId) ?? null
    : null;
  const focusedPiece = focusedId ? pieceById.get(focusedId) ?? null : null;
  const inspectedPiece = hoveredPiece ?? focusedPiece ?? selectedPiece;

  const handleToggleSelect = (piece: PlacedPiece) => {
    const next = effectiveSelectedId === piece.id ? null : piece;
    if (selectedPartId === undefined) {
      setInternalSelectedId(next ? next.id : null);
    }
    onSelectPanel?.(next);
  };

  const handleClearSelection = () => {
    if (selectedPartId === undefined) {
      setInternalSelectedId(null);
    }
    onSelectPanel?.(null);
  };

  // Summary thickness count cards: primary board + back thicknesses, plus any extras
  const summaryThicknesses = useMemo(() => {
    const ordered: number[] = [boardThicknessMm];
    if (backThicknessMm !== boardThicknessMm) {
      ordered.push(backThicknessMm);
    }
    for (const t of thicknessKeys) {
      if (!ordered.includes(t)) {
        ordered.push(t);
      }
    }
    return ordered;
  }, [boardThicknessMm, backThicknessMm, thicknessKeys]);

  const sheetDelta = baseline.totalSheets - optimized.totalSheets;

  return (
    <div className="flex flex-col gap-4 text-stone-900">
      {/* Unplaced panel warning banner */}
      {optimized.unplaced.length > 0 ? (
        <div
          role="alert"
          className="rounded-xl border border-[#c26a4a] bg-[#fbf1ec] px-4 py-3 text-[#7a331b] shadow-sm print:break-inside-avoid print:shadow-none"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold">
              {optimized.unplaced.length} unplaced{' '}
              {optimized.unplaced.length === 1 ? 'panel exceeds' : 'panels exceed'} usable sheet area (
              <span className="font-mono">
                {optimized.usableWidthMm} × {optimized.usableHeightMm} mm
              </span>
              )
            </h2>
            <span className="font-mono text-xs text-[#9c492c]">
              sheet {optimized.sheetWidthMm} × {optimized.sheetHeightMm} mm · trim {edgeTrimMm} mm
            </span>
          </div>
          <ul className="mt-2 flex flex-wrap gap-2">
            {optimized.unplaced.map((panel, idx) => (
              <li
                key={`${panel.id}-${idx}`}
                className="rounded-md border border-[#e3b7a6] bg-white/85 px-2.5 py-1 text-xs"
              >
                <span className="font-medium text-[#6f2c16]">{panel.label}</span>{' '}
                <span className="font-mono text-[#8f3f24]">
                  {panel.widthMm} × {panel.heightMm} mm ({panel.thicknessMm} mm)
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Top Summary Bar */}
      <section
        aria-label="Cut map summary"
        className="grid gap-3 lg:grid-cols-12 print:break-inside-avoid"
      >
        {/* Sheet counts & utilization */}
        <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-stone-300/90 bg-white p-3 shadow-sm sm:grid-cols-3 lg:col-span-5 print:border-stone-400 print:shadow-none">
          {summaryThicknesses.map((t) => {
            const count = optimized.byThickness[t]?.sheets.length ?? 0;
            const roleHint =
              boardThicknessMm !== backThicknessMm
                ? t === boardThicknessMm
                  ? 'Main board'
                  : t === backThicknessMm
                    ? 'Back / bottoms'
                    : 'Extra'
                : 'Board';
            return (
              <div
                key={t}
                className="flex flex-col justify-between rounded-lg border border-stone-200 bg-stone-50/70 px-3 py-2 print:bg-white"
              >
                <span className="text-[11px] font-medium text-stone-500">
                  {t} mm · {roleHint}
                </span>
                <span className="mt-0.5 font-mono text-lg font-semibold text-stone-900">
                  {count}{' '}
                  <span className="text-xs font-normal text-stone-500">
                    {count === 1 ? 'sheet' : 'sheets'}
                  </span>
                </span>
              </div>
            );
          })}

          <div className="flex flex-col justify-between rounded-lg border border-stone-200 bg-stone-50/70 px-3 py-2 print:bg-white">
            <span className="text-[11px] font-medium text-stone-500">
              Material utilization
            </span>
            <span className="mt-0.5 font-mono text-lg font-semibold text-stone-900">
              {formatPct(overallUtilization)}
            </span>
          </div>
        </div>

        {/* Honest Savings Card */}
        <div className="flex flex-col justify-between rounded-xl border border-stone-300/90 bg-white p-3 shadow-sm lg:col-span-7 print:border-stone-400 print:shadow-none">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Honest Sheet Comparison
            </span>
            <span className="rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 font-mono text-[11px] font-medium text-stone-700 print:bg-white">
              {sheetDelta > 0
                ? `Saves ${sheetDelta} ${sheetDelta === 1 ? 'sheet' : 'sheets'} vs baseline`
                : sheetDelta === 0
                  ? 'Matches baseline'
                  : `${Math.abs(sheetDelta)} more vs baseline`}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="rounded-lg border border-stone-900/15 bg-stone-900 px-3 py-2 text-stone-50 print:border-stone-500 print:bg-white print:text-stone-900">
              <div className="text-[11px] text-stone-300 print:text-stone-600">
                Optimized (Guillotine BSSF)
              </div>
              <div className="mt-0.5 font-mono text-base font-semibold">
                {optimized.totalSheets}{' '}
                <span className="text-xs font-normal text-stone-300 print:text-stone-600">
                  {optimized.totalSheets === 1 ? 'sheet' : 'sheets'}
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-stone-200 bg-stone-50/80 px-3 py-2 print:bg-white">
              <div className="text-[11px] text-stone-500">
                Sequential Strip Baseline
              </div>
              <div className="mt-0.5 font-mono text-base font-semibold text-stone-900">
                {baseline.totalSheets}{' '}
                <span className="text-xs font-normal text-stone-500">
                  {baseline.totalSheets === 1 ? 'sheet' : 'sheets'}
                </span>
                {baseline.unplaced.length > 0 ? (
                  <span className="ml-1.5 text-[11px] font-normal text-[#9c492c]">
                    ({baseline.unplaced.length} unplaced)
                  </span>
                ) : null}
              </div>
            </div>

            <div className="rounded-lg border border-stone-200 bg-stone-50/80 px-3 py-2 print:bg-white">
              <div className="text-[11px] text-stone-500">
                Theoretical Minimum (Area)
              </div>
              <div className="mt-0.5 font-mono text-base font-semibold text-stone-900">
                {totalTheoreticalMin}{' '}
                <span className="text-xs font-normal text-stone-500">
                  {totalTheoreticalMin === 1 ? 'sheet' : 'sheets'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Role Color Legend */}
      <div
        aria-label="Panel role legend"
        className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-stone-300/80 bg-white/90 px-3.5 py-2 text-xs shadow-sm print:break-inside-avoid print:border-stone-400 print:shadow-none"
      >
        <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
          Legend
        </span>
        {ROLE_ORDER.map((role) => {
          const style = ROLE_STYLES[role];
          return (
            <span key={role} className="inline-flex items-center gap-1.5 text-stone-700">
              <span
                className="h-3 w-3 rounded-sm border"
                style={{ backgroundColor: style.fill, borderColor: style.stroke }}
              />
              {style.label}
            </span>
          );
        })}
        <span className="ml-auto inline-flex items-center gap-1.5 font-mono text-[11px] text-stone-500">
          <span aria-hidden="true">↻</span> rotated 90°
        </span>
      </div>

      {/* Hover / Click Inspector Strip */}
      <div
        aria-live="polite"
        className={`flex min-h-[44px] flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-300/90 bg-white px-3.5 py-2 text-xs shadow-sm print:break-inside-avoid print:shadow-none ${
          inspectedPiece ? '' : 'print:hidden'
        }`}
      >
        {inspectedPiece ? (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span
                className="inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: ROLE_STYLES[inspectedPiece.role].fill,
                  borderColor: ROLE_STYLES[inspectedPiece.role].stroke,
                  color: ROLE_STYLES[inspectedPiece.role].text,
                }}
              >
                {ROLE_STYLES[inspectedPiece.role].label}
              </span>
              <span className="font-semibold text-stone-900">
                {inspectedPiece.label}
              </span>
              <span className="font-mono text-stone-700">
                {inspectedPiece.widthMm} × {inspectedPiece.heightMm} mm
              </span>
              <span className="font-mono text-stone-500">
                {inspectedPiece.thicknessMm} mm thick
              </span>
              <span className="font-mono text-stone-500">
                edge band {inspectedPiece.edgeBandMm} mm
              </span>
              <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] text-stone-700">
                {inspectedPiece.rotated ? '↻ Rotated 90°' : 'Grain aligned'}
              </span>
              {inspectedPiece.bayId ? (
                <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[11px] text-stone-600">
                  bay: {inspectedPiece.bayId}
                </span>
              ) : null}
            </div>

            {selectedPiece ? (
              <button
                type="button"
                onClick={handleClearSelection}
                className="rounded-md border border-stone-300 bg-stone-50 px-2 py-0.5 text-[11px] font-medium text-stone-700 transition hover:bg-stone-100 print:hidden"
              >
                Clear
              </button>
            ) : null}
          </>
        ) : (
          <span className="text-stone-500">
            Hover or click any panel (or press Enter/Space when focused) to inspect dimensions, edge banding, and grain orientation.
          </span>
        )}
      </div>

      {/* Per-Thickness Sheet Diagrams */}
      {optimized.totalSheets === 0 ? (
        <div className="rounded-xl border border-dashed border-stone-300 bg-white/75 px-4 py-10 text-center text-sm text-stone-500">
          {optimized.unplaced.length > 0
            ? 'No panels fit within the current usable sheet dimensions.'
            : 'No cut panels to display.'}
        </div>
      ) : (
        thicknessKeys.map((t) => {
          const group = optimized.byThickness[t];
          if (!group || group.sheets.length === 0) {
            return null;
          }
          return (
            <section key={t} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-300/80 pb-1.5">
                <h3 className="text-sm font-semibold tracking-tight text-stone-900">
                  {getGroupTitle(t, boardThicknessMm, backThicknessMm)}
                </h3>
                <span className="font-mono text-xs text-stone-500">
                  {group.sheets.length} {group.sheets.length === 1 ? 'sheet' : 'sheets'} · min{' '}
                  {group.theoreticalMinSheets} by area
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4">
                {group.sheets.map((sheet) => (
                  <SheetCard
                    key={`${t}-${sheet.index}`}
                    sheet={sheet}
                    svgIdPrefix={svgIdPrefix}
                    edgeTrimMm={edgeTrimMm}
                    kerfMm={kerfMm}
                    selectedId={effectiveSelectedId}
                    hoveredId={hoveredPiece?.id ?? null}
                    focusedId={focusedId}
                    onHover={setHoveredPiece}
                    onFocus={setFocusedId}
                    onToggleSelect={handleToggleSelect}
                  />
                ))}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}
