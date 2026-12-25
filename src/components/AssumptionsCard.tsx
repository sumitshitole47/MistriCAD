'use client';

import { useEffect, useId, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  CheckCheck,
  Mic,
  PenTool,
  SlidersHorizontal,
} from 'lucide-react';
import { SHEET_SIZES_MM, UNIT_TO_MM } from '@/lib/constants';
import type { GeometryWarning } from '@/lib/geometry';
import { getTranslations, type Locale } from '@/lib/i18n';
import {
  WardrobeSpecSchema,
  type Assumption,
  type AssumptionSource,
  type PlywoodGrade,
  type SheetSize,
  type WardrobeSpec,
} from '@/lib/types';

export interface AssumptionsCardProps {
  spec: WardrobeSpec;
  warnings: GeometryWarning[];
  onSpecChange: (next: WardrobeSpec) => void;
  locale?: Locale;
}

const DEPTH_MIN_MM = 400;
const DEPTH_MAX_MM = 750;
const DEPTH_PRESETS_MM = [500, 550, 600, 650] as const;

const PLYWOOD_GRADES: readonly PlywoodGrade[] = ['BWP', 'BWR', 'MR', 'MDF'];

const SHEET_OPTIONS: ReadonlyArray<{ id: SheetSize; ftLabel: string }> = [
  { id: '2440x1220', ftLabel: '8×4' },
  { id: '2135x1220', ftLabel: '7×4' },
];

function clampDepth(value: number): number {
  return Math.min(DEPTH_MAX_MM, Math.max(DEPTH_MIN_MM, Math.round(value)));
}

function formatMmToFt(mm: number): string {
  return (mm / UNIT_TO_MM.ft).toFixed(1);
}

function formatAssumedValue(
  field: string,
  value: unknown,
  unitMm: string,
  unitFt: string,
): string {
  if (value === null || value === undefined) {
    return '—';
  }
  if (field === 'sheetSize' && typeof value === 'string') {
    const opt = SHEET_OPTIONS.find((item) => item.id === value);
    if (opt) {
      const dims = SHEET_SIZES_MM[opt.id];
      return `${dims.widthMm}×${dims.heightMm} ${unitMm} (${opt.ftLabel} ${unitFt})`;
    }
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (field.endsWith('Mm')) {
      return `${Math.round(value)} ${unitMm}`;
    }
    return String(value);
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function syncConfirmedAssumption(
  assumptions: Assumption[],
  field: string,
  nextValue: unknown,
): Assumption[] {
  return assumptions.map((item) =>
    item.field === field
      ? { ...item, assumedValue: nextValue, confirmed: true }
      : item,
  );
}

function SourceBadge({
  source,
  label,
}: {
  source: AssumptionSource;
  label: string;
}) {
  if (source === 'voice') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-[#CFE0DF] bg-[#EFF6F5] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#0F6B6E]">
        <Mic className="h-2.5 w-2.5" aria-hidden="true" />
        {label}
      </span>
    );
  }
  if (source === 'sketch') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-[#E7CFA8] bg-[#FBF3E7] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#9A5918]">
        <PenTool className="h-2.5 w-2.5" aria-hidden="true" />
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded border border-[#DDD6C8] bg-[#F4F0E8] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#5A5F6B]">
      <SlidersHorizontal className="h-2.5 w-2.5" aria-hidden="true" />
      {label}
    </span>
  );
}

export function AssumptionsCard({
  spec,
  warnings,
  onSpecChange,
  locale = 'en',
}: AssumptionsCardProps) {
  const t = getTranslations(locale);
  const depthInputId = useId();
  const [depthDraft, setDepthDraft] = useState(String(spec.depthMm));

  useEffect(() => {
    setDepthDraft(String(spec.depthMm));
  }, [spec.depthMm]);

  const totalCount = spec.assumptions.length;
  const unconfirmedCount = spec.assumptions.reduce(
    (count, item) => (item.confirmed ? count : count + 1),
    0,
  );
  const allConfirmed = totalCount > 0 && unconfirmedCount === 0;
  const errorCount = warnings.filter((w) => w.severity === 'error').length;

  const sourceLabels: Record<AssumptionSource, string> = {
    voice: t.sourceVoice,
    sketch: t.sourceSketch,
    default: t.sourceDefault,
  };

  function commitSpec(candidate: WardrobeSpec): void {
    const parsed = WardrobeSpecSchema.safeParse(candidate);
    if (parsed.success) {
      onSpecChange(parsed.data);
    }
  }

  function handleConfirmAll(): void {
    if (totalCount === 0 || allConfirmed) return;
    commitSpec({
      ...spec,
      assumptions: spec.assumptions.map((item) => ({ ...item, confirmed: true })),
    });
  }

  function handleToggleAssumption(index: number): void {
    commitSpec({
      ...spec,
      assumptions: spec.assumptions.map((item, idx) =>
        idx === index ? { ...item, confirmed: !item.confirmed } : item,
      ),
    });
  }

  function applyDepth(rawMm: number): void {
    const nextDepth = clampDepth(rawMm);
    setDepthDraft(String(nextDepth));
    if (nextDepth === spec.depthMm) {
      const hasUnconfirmed = spec.assumptions.some(
        (item) => item.field === 'depthMm' && !item.confirmed,
      );
      if (!hasUnconfirmed) return;
    }
    commitSpec({
      ...spec,
      depthMm: nextDepth,
      assumptions: syncConfirmedAssumption(spec.assumptions, 'depthMm', nextDepth),
    });
  }

  function handleDepthInputChange(value: string): void {
    setDepthDraft(value);
    if (value.trim() === '') return;
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric >= DEPTH_MIN_MM && numeric <= DEPTH_MAX_MM) {
      applyDepth(numeric);
    }
  }

  function handleDepthInputBlur(): void {
    const numeric = Number(depthDraft);
    if (!Number.isFinite(numeric)) {
      setDepthDraft(String(spec.depthMm));
      return;
    }
    applyDepth(numeric);
  }

  function handleGradeChange(grade: PlywoodGrade): void {
    commitSpec({
      ...spec,
      plywoodGrade: grade,
      assumptions: syncConfirmedAssumption(spec.assumptions, 'plywoodGrade', grade),
    });
  }

  function handleSheetSizeChange(sheetSize: SheetSize): void {
    commitSpec({
      ...spec,
      sheetSize,
      assumptions: syncConfirmedAssumption(spec.assumptions, 'sheetSize', sheetSize),
    });
  }

  function getWarningHeadline(warning: GeometryWarning): string | null {
    switch (warning.code) {
      case 'EXCEEDS_USABLE_SHEET':
        return t.warningExceedsSheet;
      case 'SHELF_SPAN_EXCEEDED':
        return t.warningShelfSpan;
      case 'DOOR_LEAF_TOO_WIDE':
        return t.warningDoorWide;
      case 'HANGING_DEPTH_BELOW_MIN':
        return t.warningHangingDepth;
      default:
        return null;
    }
  }

  return (
    <section className="rounded-xl border border-[#DDD6C8] bg-[#FFFDF9] p-4 text-[#181A1F] shadow-xs">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#EAE4D8] pb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-[#181A1F]">
              {t.assumptionsTitle}
            </h2>
            {totalCount > 0 && (
              <span
                className={
                  allConfirmed
                    ? 'inline-flex items-center gap-1 rounded-full border border-[#BBDAD8] bg-[#EAF4F3] px-2 py-0.5 text-[11px] font-medium text-[#0F6B6E]'
                    : 'inline-flex items-center rounded-full border border-[#E7C89E] bg-[#FDF5E9] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[#9A5918]'
                }
              >
                {allConfirmed ? (
                  <>
                    <Check className="h-3 w-3" aria-hidden="true" />
                    {t.allConfirmed}
                  </>
                ) : (
                  <>
                    {unconfirmedCount} {t.unconfirmedCount}
                  </>
                )}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={handleConfirmAll}
          disabled={totalCount === 0 || allConfirmed}
          className={
            allConfirmed
              ? 'inline-flex items-center gap-1.5 rounded-lg border border-[#BBDAD8] bg-[#EAF4F3] px-3 py-1.5 text-xs font-semibold text-[#0F6B6E] cursor-default'
              : totalCount === 0
                ? 'inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6C8] bg-[#F4F0E8] px-3 py-1.5 text-xs font-semibold text-[#8A8F99] cursor-not-allowed'
                : 'inline-flex items-center gap-1.5 rounded-lg bg-[#0F6B6E] px-3 py-1.5 text-xs font-semibold text-[#FFFDF9] transition hover:bg-[#0B5557] active:translate-y-px cursor-pointer'
          }
        >
          <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
          {allConfirmed ? t.allConfirmed : t.confirmAll}
        </button>
      </div>

      {/* Structural & manufacturing warnings */}
      {warnings.length > 0 && (
        <div className="mt-3 space-y-2">
          <div className="flex items-center gap-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#5A5F6B]">
              {t.warningsTitle}
            </h3>
            <span
              className={
                errorCount > 0
                  ? 'inline-flex items-center rounded-full bg-[#C84B31] px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums text-white'
                  : 'inline-flex items-center rounded-full bg-[#C87A2B] px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums text-white'
              }
            >
              {warnings.length}
            </span>
          </div>

          <ul className="space-y-2">
            {warnings.map((warning, idx) => {
              const isError = warning.severity === 'error';
              const headline = getWarningHeadline(warning);
              return (
                <li
                  key={`${warning.code}-${warning.partId ?? warning.bayId ?? idx}`}
                  className={
                    isError
                      ? 'flex items-start gap-2.5 rounded-lg border border-[#E7B5A9] bg-[#FDF1EE] px-3 py-2 text-[#7E2514]'
                      : 'flex items-start gap-2.5 rounded-lg border border-[#E8CAA0] bg-[#FDF6EB] px-3 py-2 text-[#7B4610]'
                  }
                >
                  {isError ? (
                    <AlertOctagon
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]"
                      aria-hidden="true"
                    />
                  ) : (
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#C87A2B]"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    {headline && (
                      <p className="text-xs font-semibold leading-snug">{headline}</p>
                    )}
                    <p className="font-mono text-[11px] leading-snug tabular-nums opacity-90">
                      {warning.message}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Quick inline default editors */}
      <div className="mt-3 rounded-lg border border-[#E6DFD2] bg-[#FAF6EE] p-3">
        <h3 className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[#5A5F6B]">
          {t.quickDefaultsTitle}
        </h3>

        <div className="space-y-3">
          {/* Depth editor */}
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label
                htmlFor={depthInputId}
                className="text-xs font-medium text-[#181A1F]"
              >
                {t.depthLabel}
              </label>
              <span className="font-mono text-[11px] tabular-nums text-[#5A5F6B]">
                {formatMmToFt(spec.depthMm)} {t.unitFt} · {spec.depthMm} {t.unitMm}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={DEPTH_MIN_MM}
                max={DEPTH_MAX_MM}
                step={5}
                value={spec.depthMm}
                onChange={(e) => applyDepth(Number(e.target.value))}
                aria-label={t.depthLabel}
                className="h-1.5 flex-1 cursor-pointer appearance-none rounded-lg bg-[#DDD6C8] accent-[#C87A2B]"
              />
              <div className="flex items-center rounded-md border border-[#DDD6C8] bg-[#FFFDF9] px-1.5 py-0.5">
                <input
                  id={depthInputId}
                  type="number"
                  min={DEPTH_MIN_MM}
                  max={DEPTH_MAX_MM}
                  step={5}
                  value={depthDraft}
                  onChange={(e) => handleDepthInputChange(e.target.value)}
                  onBlur={handleDepthInputBlur}
                  className="w-12 bg-transparent text-right font-mono text-xs tabular-nums text-[#181A1F] outline-none"
                />
                <span className="ml-1 font-mono text-[10px] text-[#5A5F6B]">
                  {t.unitMm}
                </span>
              </div>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {DEPTH_PRESETS_MM.map((preset) => {
                const active = spec.depthMm === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyDepth(preset)}
                    aria-pressed={active}
                    className={
                      active
                        ? 'rounded border border-[#C87A2B] bg-[#C87A2B] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[#FFFDF9] cursor-pointer'
                        : 'rounded border border-[#DDD6C8] bg-[#FFFDF9] px-2 py-0.5 font-mono text-[10px] tabular-nums text-[#5A5F6B] hover:border-[#C87A2B] hover:text-[#181A1F] cursor-pointer'
                    }
                  >
                    {preset} {t.unitMm}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Plywood grade segmented buttons */}
          <div>
            <p className="mb-1 text-xs font-medium text-[#181A1F]">
              {t.gradeLabel}
            </p>
            <div className="grid grid-cols-4 gap-1 rounded-lg border border-[#DDD6C8] bg-[#FFFDF9] p-1">
              {PLYWOOD_GRADES.map((grade) => {
                const active = spec.plywoodGrade === grade;
                return (
                  <button
                    key={grade}
                    type="button"
                    onClick={() => handleGradeChange(grade)}
                    aria-pressed={active}
                    className={
                      active
                        ? 'rounded-md bg-[#181A1F] px-2 py-1 font-mono text-xs font-semibold text-[#FFFDF9] transition cursor-pointer'
                        : 'rounded-md px-2 py-1 font-mono text-xs font-medium text-[#5A5F6B] transition hover:bg-[#F4F0E8] hover:text-[#181A1F] cursor-pointer'
                    }
                  >
                    {grade}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sheet size segmented buttons */}
          <div>
            <p className="mb-1 text-xs font-medium text-[#181A1F]">
              {t.sheetSizeLabel}
            </p>
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#DDD6C8] bg-[#FFFDF9] p-1">
              {SHEET_OPTIONS.map((option) => {
                const active = spec.sheetSize === option.id;
                const dims = SHEET_SIZES_MM[option.id];
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => handleSheetSizeChange(option.id)}
                    aria-pressed={active}
                    className={
                      active
                        ? 'rounded-md bg-[#181A1F] px-2 py-1.5 text-center text-[#FFFDF9] transition cursor-pointer'
                        : 'rounded-md px-2 py-1.5 text-center text-[#5A5F6B] transition hover:bg-[#F4F0E8] hover:text-[#181A1F] cursor-pointer'
                    }
                  >
                    <span className="block font-mono text-xs font-semibold tabular-nums">
                      {option.ftLabel} {t.unitFt}
                    </span>
                    <span className="block font-mono text-[10px] tabular-nums opacity-80">
                      {dims.widthMm}×{dims.heightMm} {t.unitMm}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Assumptions list */}
      <div className="mt-3">
        {totalCount === 0 ? (
          <div className="rounded-lg border border-dashed border-[#DDD6C8] bg-[#FAF6EE]/60 px-3 py-5 text-center text-xs text-[#5A5F6B]">
            {t.noAssumptions}
          </div>
        ) : (
          <ul className="divide-y divide-[#EAE4D8] rounded-lg border border-[#DDD6C8] bg-[#FFFDF9]">
            {spec.assumptions.map((assumption, idx) => {
              const fieldLabel = t.fieldLabels[assumption.field] ?? assumption.field;
              const formattedValue = formatAssumedValue(
                assumption.field,
                assumption.assumedValue,
                t.unitMm,
                t.unitFt,
              );
              return (
                <li
                  key={`${assumption.field}-${idx}`}
                  className={
                    assumption.confirmed
                      ? 'flex items-start justify-between gap-3 bg-[#F6FBFA]/60 px-3 py-2.5'
                      : 'flex items-start justify-between gap-3 px-3 py-2.5'
                  }
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-[#181A1F]">
                        {fieldLabel}
                      </span>
                      <span className="font-mono text-[10px] text-[#7A7F8A]">
                        {assumption.field}
                      </span>
                      <SourceBadge
                        source={assumption.source}
                        label={sourceLabels[assumption.source]}
                      />
                    </div>
                    <p className="font-mono text-xs font-semibold tabular-nums text-[#C87A2B]">
                      {formattedValue}
                    </p>
                    <p className="text-[11px] leading-snug text-[#5A5F6B]">
                      {assumption.reason}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleAssumption(idx)}
                    aria-pressed={assumption.confirmed}
                    className={
                      assumption.confirmed
                        ? 'mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md border border-[#BBDAD8] bg-[#EAF4F3] px-2.5 py-1 text-[11px] font-semibold text-[#0F6B6E] transition hover:bg-[#DCEDEB] cursor-pointer'
                        : 'mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md border border-[#E2BA82] bg-[#FFFDF9] px-2.5 py-1 text-[11px] font-semibold text-[#9A5918] transition hover:border-[#C87A2B] hover:bg-[#FDF5E9] cursor-pointer'
                    }
                  >
                    {assumption.confirmed && (
                      <Check className="h-3 w-3" aria-hidden="true" />
                    )}
                    {assumption.confirmed ? t.confirmedLabel : t.confirmLabel}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
