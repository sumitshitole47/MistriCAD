'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import {
  AlertCircle,
  Columns2,
  Minus,
  Plus,
  Ruler,
  Scissors,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { SHEET_SIZES_MM, UNIT_TO_MM } from '@/lib/constants';
import { generateGeometry } from '@/lib/geometry';
import { getTranslations, type Locale, type Translations } from '@/lib/i18n';
import { FINISH_OPTIONS, type FinishId } from '@/lib/textures3d';
import {
  WardrobeSpecSchema,
  type BayContent,
  type BayNode,
  type DoorType,
  type LayoutNode,
  type PlywoodGrade,
  type SheetSize,
  type WardrobeSpec,
} from '@/lib/types';

export interface ParametricTunerProps {
  spec: WardrobeSpec;
  onSpecChange: (next: WardrobeSpec) => void;
  kerfMm: number;
  onKerfChange: (next: number) => void;
  edgeTrimMm: number;
  onEdgeTrimChange: (next: number) => void;
  finish: FinishId;
  onFinishChange: (next: FinishId) => void;
  locale?: Locale;
}

const WIDTH_RANGE = { min: 900, max: 3000 } as const;
const HEIGHT_RANGE = { min: 1200, max: 2400 } as const;
const DEPTH_RANGE = { min: 400, max: 750 } as const;
const KERF_RANGE = { min: 2, max: 6 } as const;
const EDGE_TRIM_RANGE = { min: 0, max: 20 } as const;
const COLUMN_RANGE = { min: 1, max: 4 } as const;
const BAY_COUNT_RANGE = { min: 0, max: 8 } as const;

const PLYWOOD_GRADES: readonly PlywoodGrade[] = ['BWP', 'BWR', 'MR', 'MDF'];

const SHEET_SIZE_OPTIONS: readonly {
  value: SheetSize;
  ftLabel: string;
  dimLabel: string;
}[] = [
  {
    value: '2440x1220',
    ftLabel: '8×4 ft',
    dimLabel: `${SHEET_SIZES_MM['2440x1220'].widthMm}×${SHEET_SIZES_MM['2440x1220'].heightMm}`,
  },
  {
    value: '2135x1220',
    ftLabel: '7×4 ft',
    dimLabel: `${SHEET_SIZES_MM['2135x1220'].widthMm}×${SHEET_SIZES_MM['2135x1220'].heightMm}`,
  },
];

const FINISH_LABEL_KEYS: Record<
  FinishId,
  keyof Pick<Translations, 'finishRawPly' | 'finishWarmOak' | 'finishTeak' | 'finishMatteSlate'>
> = {
  'raw-ply': 'finishRawPly',
  'warm-oak': 'finishWarmOak',
  teak: 'finishTeak',
  'matte-slate': 'finishMatteSlate',
};

const BAY_CONTENTS: readonly BayContent[] = ['shelves', 'drawers', 'hanging'];
const DOOR_OPTIONS: readonly DoorType[] = ['hinged', 'none'];

interface LeafBayEntry {
  bay: BayNode;
  label: string;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

function formatDualReadout(mm: number, unitFt: string, unitMm: string): string {
  const ft = (mm / UNIT_TO_MM.ft).toFixed(1);
  return `${ft} ${unitFt} · ${Math.round(mm)} ${unitMm}`;
}

function syncAssumptionValue(
  assumptions: WardrobeSpec['assumptions'],
  field: string,
  value: unknown,
): WardrobeSpec['assumptions'] {
  let changed = false;
  const next = assumptions.map((item) => {
    if (item.field !== field) {
      return item;
    }
    changed = true;
    return { ...item, assumedValue: value };
  });
  return changed ? next : assumptions;
}

function collectNodeIds(node: LayoutNode, ids = new Set<string>()): Set<string> {
  ids.add(node.id);
  if (node.nodeType === 'split') {
    for (const child of node.children) {
      collectNodeIds(child, ids);
    }
  }
  return ids;
}

function makeUniqueNodeId(prefix: string, usedIds: Set<string>): string {
  let idx = 1;
  while (usedIds.has(`${prefix}-${idx}`)) {
    idx += 1;
  }
  const id = `${prefix}-${idx}`;
  usedIds.add(id);
  return id;
}

function getColumnCount(root: LayoutNode): number {
  if (root.nodeType === 'split' && root.dir === 'V') {
    return root.children.length;
  }
  return 1;
}

function addColumnToRoot(root: LayoutNode): LayoutNode {
  const usedIds = collectNodeIds(root);
  const newBay: BayNode = {
    id: makeUniqueNodeId('bay-col', usedIds),
    nodeType: 'bay',
    content: 'shelves',
    count: 4,
    door: 'hinged',
  };

  if (root.nodeType === 'split' && root.dir === 'V') {
    if (root.children.length >= COLUMN_RANGE.max) {
      return root;
    }
    return {
      ...root,
      ratios: [...root.ratios, 1],
      children: [...root.children, newBay],
    };
  }

  const splitId = usedIds.has('root-split')
    ? makeUniqueNodeId('root-split', usedIds)
    : 'root-split';

  return {
    id: splitId,
    nodeType: 'split',
    dir: 'V',
    ratios: [1, 1],
    children: [root, newBay],
  };
}

function removeColumnFromRoot(root: LayoutNode): LayoutNode {
  if (root.nodeType !== 'split' || root.dir !== 'V' || root.children.length <= 1) {
    return root;
  }
  if (root.children.length === 2) {
    return root.children[0];
  }
  return {
    ...root,
    ratios: root.ratios.slice(0, -1),
    children: root.children.slice(0, -1),
  };
}

function getRowSegmentLabel(index: number, total: number): string {
  if (total === 2) {
    return index === 0 ? 'Top' : 'Bottom';
  }
  if (total === 3) {
    return index === 0 ? 'Top' : index === 1 ? 'Middle' : 'Bottom';
  }
  return `Row ${index + 1}`;
}

function listLeafBays(root: LayoutNode): LeafBayEntry[] {
  if (root.nodeType === 'bay') {
    return [{ bay: root, label: 'Bay 1' }];
  }

  const entries: LeafBayEntry[] = [];

  const visit = (node: LayoutNode, path: string[], isRoot: boolean): void => {
    if (node.nodeType === 'bay') {
      entries.push({ bay: node, label: path.join(' · ') });
      return;
    }

    const total = node.children.length;
    for (let i = 0; i < total; i += 1) {
      const segment =
        node.dir === 'V'
          ? isRoot
            ? `Col ${i + 1}`
            : `Sub ${i + 1}`
          : getRowSegmentLabel(i, total);
      visit(node.children[i], [...path, segment], false);
    }
  };

  visit(root, [], true);
  return entries;
}

function updateBayInTree(
  node: LayoutNode,
  bayId: string,
  updater: (bay: BayNode) => BayNode,
): LayoutNode {
  if (node.nodeType === 'bay') {
    return node.id === bayId ? updater(node) : node;
  }

  let changed = false;
  const nextChildren = node.children.map((child) => {
    const updated = updateBayInTree(child, bayId, updater);
    if (updated !== child) {
      changed = true;
    }
    return updated;
  });

  return changed ? { ...node, children: nextChildren } : node;
}

function getNextCountForContent(content: BayContent, currentCount: number): number {
  if (content === 'hanging') {
    return currentCount > 2 ? 1 : currentCount;
  }
  if (currentCount === 0) {
    return 3;
  }
  return currentCount;
}

interface DimensionControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unitMm: string;
  unitFt: string;
  onCommit: (next: number) => boolean;
}

function DimensionControl({
  label,
  value,
  min,
  max,
  unitMm,
  unitFt,
  onCommit,
}: DimensionControlProps) {
  const inputId = useId();
  const [draft, setDraft] = useState(() => String(value));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setDraft(String(value));
    }
  }, [value, isFocused]);

  const handleTextChange = (raw: string) => {
    setDraft(raw);
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) {
      return;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (parsed >= min && parsed <= max && parsed !== value) {
      onCommit(parsed);
    }
  };

  const commitDraft = () => {
    const trimmed = draft.trim();
    if (trimmed === '') {
      setDraft(String(value));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = clampInt(parsed, min, max);
    if (clamped === value) {
      setDraft(String(value));
      return;
    }
    const ok = onCommit(clamped);
    setDraft(ok ? String(clamped) : String(value));
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-xs font-medium text-[#181A1F]">
          {label}
        </label>
        <span className="font-mono text-[11px] tabular-nums text-[#5A5F6B]">
          {formatDualReadout(value, unitFt, unitMm)}
        </span>
      </div>

      <div className="flex items-center gap-2.5">
        <input
          type="range"
          min={min}
          max={max}
          step={1}
          value={value}
          onChange={(e) => {
            const next = clampInt(Number(e.target.value), min, max);
            if (next !== value) {
              onCommit(next);
            }
          }}
          aria-label={label}
          className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-[#E8E1D3] accent-[#C87A2B]"
        />
        <div className="relative flex items-center">
          <input
            id={inputId}
            type="text"
            inputMode="numeric"
            value={draft}
            onFocus={() => {
              setIsFocused(true);
              setDraft(String(value));
            }}
            onChange={(e) => handleTextChange(e.target.value)}
            onBlur={() => {
              setIsFocused(false);
              commitDraft();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setDraft(String(value));
                e.currentTarget.blur();
              }
            }}
            className="w-[74px] rounded-md border border-[#DDD6C8] bg-white px-2 py-1 pr-7 text-right font-mono text-xs tabular-nums text-[#181A1F] outline-none transition focus:border-[#0F6B6E] focus:ring-1 focus:ring-[#0F6B6E]/25"
          />
          <span className="pointer-events-none absolute right-2 font-mono text-[10px] text-[#5A5F6B]">
            {unitMm}
          </span>
        </div>
      </div>

      <div className="flex justify-between font-mono text-[10px] tabular-nums text-[#5A5F6B]/75">
        <span>{min}</span>
        <span>{max}</span>
      </div>
    </div>
  );
}

interface CutParamControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unitMm: string;
  onChange: (next: number) => void;
}

function CutParamControl({ label, value, min, max, unitMm, onChange }: CutParamControlProps) {
  const inputId = useId();
  const [draft, setDraft] = useState(() => String(value));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setDraft(String(value));
    }
  }, [value, isFocused]);

  const commitDraft = () => {
    const parsed = Number(draft.trim());
    if (!Number.isFinite(parsed) || draft.trim() === '') {
      setDraft(String(value));
      return;
    }
    const clamped = clampInt(parsed, min, max);
    onChange(clamped);
    setDraft(String(clamped));
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-[11px] font-medium text-[#5A5F6B]">
          {label}
        </label>
        <div className="relative flex items-center">
          <input
            id={inputId}
            type="text"
            inputMode="numeric"
            value={draft}
            onFocus={() => {
              setIsFocused(true);
              setDraft(String(value));
            }}
            onChange={(e) => {
              const raw = e.target.value;
              setDraft(raw);
              if (/^\d+$/.test(raw.trim())) {
                const parsed = Number.parseInt(raw.trim(), 10);
                if (parsed >= min && parsed <= max) {
                  onChange(parsed);
                }
              }
            }}
            onBlur={() => {
              setIsFocused(false);
              commitDraft();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setDraft(String(value));
                e.currentTarget.blur();
              }
            }}
            className="w-[58px] rounded border border-[#DDD6C8] bg-white px-1.5 py-0.5 pr-6 text-right font-mono text-xs tabular-nums text-[#181A1F] outline-none transition focus:border-[#0F6B6E]"
          />
          <span className="pointer-events-none absolute right-1.5 font-mono text-[10px] text-[#5A5F6B]">
            {unitMm}
          </span>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(e) => onChange(clampInt(Number(e.target.value), min, max))}
        aria-label={label}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[#E8E1D3] accent-[#0F6B6E]"
      />
    </div>
  );
}

export function ParametricTuner({
  spec,
  onSpecChange,
  kerfMm,
  onKerfChange,
  edgeTrimMm,
  onEdgeTrimChange,
  finish,
  onFinishChange,
  locale = 'en',
}: ParametricTunerProps) {
  const t = getTranslations(locale);
  const [validationError, setValidationError] = useState<string | null>(null);

  const columnCount = getColumnCount(spec.root);
  const leafBays = useMemo(() => listLeafBays(spec.root), [spec.root]);

  const commitSpec = (next: WardrobeSpec): boolean => {
    const parsed = WardrobeSpecSchema.safeParse(next);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setValidationError(issue?.message ?? 'Invalid wardrobe specification');
      return false;
    }

    try {
      generateGeometry(parsed.data);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      setValidationError(reason);
      return false;
    }

    setValidationError(null);
    onSpecChange(parsed.data);
    return true;
  };

  const handleDimensionChange = (
    field: 'widthMm' | 'heightMm' | 'depthMm',
    nextValue: number,
  ): boolean => {
    const rounded = Math.round(nextValue);
    return commitSpec({
      ...spec,
      [field]: rounded,
      assumptions: syncAssumptionValue(spec.assumptions, field, rounded),
    });
  };

  const handleGradeChange = (grade: PlywoodGrade) => {
    if (grade === spec.plywoodGrade) {
      return;
    }
    commitSpec({
      ...spec,
      plywoodGrade: grade,
      assumptions: syncAssumptionValue(spec.assumptions, 'plywoodGrade', grade),
    });
  };

  const handleSheetSizeChange = (sheetSize: SheetSize) => {
    if (sheetSize === spec.sheetSize) {
      return;
    }
    commitSpec({
      ...spec,
      sheetSize,
      assumptions: syncAssumptionValue(spec.assumptions, 'sheetSize', sheetSize),
    });
  };

  const handleAddColumn = () => {
    if (columnCount >= COLUMN_RANGE.max) {
      return;
    }
    commitSpec({
      ...spec,
      root: addColumnToRoot(spec.root),
    });
  };

  const handleRemoveColumn = () => {
    if (columnCount <= COLUMN_RANGE.min) {
      return;
    }
    commitSpec({
      ...spec,
      root: removeColumnFromRoot(spec.root),
    });
  };

  const handleBayContentChange = (bayId: string, content: BayContent) => {
    const nextRoot = updateBayInTree(spec.root, bayId, (bay) => {
      if (bay.content === content) {
        return bay;
      }
      return {
        ...bay,
        content,
        count: getNextCountForContent(content, bay.count),
      };
    });
    commitSpec({ ...spec, root: nextRoot });
  };

  const handleBayCountChange = (bayId: string, nextCount: number) => {
    const clamped = clampInt(nextCount, BAY_COUNT_RANGE.min, BAY_COUNT_RANGE.max);
    const nextRoot = updateBayInTree(spec.root, bayId, (bay) =>
      bay.count === clamped ? bay : { ...bay, count: clamped },
    );
    commitSpec({ ...spec, root: nextRoot });
  };

  const handleBayDoorChange = (bayId: string, door: DoorType) => {
    const nextRoot = updateBayInTree(spec.root, bayId, (bay) =>
      bay.door === door ? bay : { ...bay, door },
    );
    commitSpec({ ...spec, root: nextRoot });
  };

  const getContentLabel = (content: BayContent): string => {
    if (content === 'shelves') return t.contentShelves;
    if (content === 'drawers') return t.contentDrawers;
    return t.contentHanging;
  };

  return (
    <div className="rounded-xl border border-[#DDD6C8] bg-[#FFFDF9] text-[#181A1F] shadow-sm">
      <div className="flex items-center justify-between gap-2 border-b border-[#DDD6C8] px-4 py-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-[#C87A2B]" aria-hidden="true" />
          <h3 className="text-sm font-semibold tracking-tight text-[#181A1F]">{t.tunerTitle}</h3>
        </div>
        <span className="rounded border border-[#DDD6C8] bg-[#F6F1E7] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#5A5F6B]">
          {spec.widthMm}×{spec.heightMm}×{spec.depthMm}
        </span>
      </div>

      {validationError && (
        <div
          role="alert"
          className="mx-4 mt-3 flex items-start gap-2 rounded-lg border border-[#C84B31]/40 bg-[#C84B31]/10 px-3 py-2 text-xs text-[#8E2F1B]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{t.layoutInvalid}</p>
            <p className="mt-0.5 break-words font-mono text-[11px] leading-snug opacity-90">
              {validationError}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setValidationError(null)}
            aria-label="Dismiss error"
            className="rounded p-0.5 text-[#8E2F1B]/70 transition hover:bg-[#C84B31]/15 hover:text-[#8E2F1B]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="divide-y divide-[#DDD6C8]">
        {/* Dimensions */}
        <section className="space-y-3.5 p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#5A5F6B]">
            <Ruler className="h-3.5 w-3.5 text-[#0F6B6E]" aria-hidden="true" />
            <span>{t.dimensionsTitle}</span>
          </div>

          <DimensionControl
            label={t.widthLabel}
            value={spec.widthMm}
            min={WIDTH_RANGE.min}
            max={WIDTH_RANGE.max}
            unitMm={t.unitMm}
            unitFt={t.unitFt}
            onCommit={(next) => handleDimensionChange('widthMm', next)}
          />
          <DimensionControl
            label={t.heightLabel}
            value={spec.heightMm}
            min={HEIGHT_RANGE.min}
            max={HEIGHT_RANGE.max}
            unitMm={t.unitMm}
            unitFt={t.unitFt}
            onCommit={(next) => handleDimensionChange('heightMm', next)}
          />
          <DimensionControl
            label={t.depthLabel}
            value={spec.depthMm}
            min={DEPTH_RANGE.min}
            max={DEPTH_RANGE.max}
            unitMm={t.unitMm}
            unitFt={t.unitFt}
            onCommit={(next) => handleDimensionChange('depthMm', next)}
          />
        </section>

        {/* Board & Cut Settings */}
        <section className="space-y-3.5 p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#5A5F6B]">
            <Scissors className="h-3.5 w-3.5 text-[#0F6B6E]" aria-hidden="true" />
            <span>{t.boardCutTitle}</span>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[#5A5F6B]">
              {t.plywoodGradeLabel}
            </span>
            <div className="grid grid-cols-4 gap-1 rounded-lg border border-[#DDD6C8] bg-[#F6F1E7] p-0.5">
              {PLYWOOD_GRADES.map((grade) => {
                const active = spec.plywoodGrade === grade;
                return (
                  <button
                    key={grade}
                    type="button"
                    onClick={() => handleGradeChange(grade)}
                    aria-pressed={active}
                    className={`rounded-md px-2 py-1.5 font-mono text-xs font-medium transition ${
                      active
                        ? 'bg-[#0F6B6E] text-[#FFFDF9] shadow-xs'
                        : 'text-[#181A1F] hover:bg-white/70'
                    }`}
                  >
                    {grade}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[#5A5F6B]">
              {t.sheetSizeLabel}
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {SHEET_SIZE_OPTIONS.map((option) => {
                const active = spec.sheetSize === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => handleSheetSizeChange(option.value)}
                    aria-pressed={active}
                    className={`flex flex-col items-center rounded-lg border px-2.5 py-1.5 transition ${
                      active
                        ? 'border-[#0F6B6E] bg-[#0F6B6E]/10 text-[#0F6B6E]'
                        : 'border-[#DDD6C8] bg-white text-[#181A1F] hover:bg-[#F6F1E7]'
                    }`}
                  >
                    <span className="text-xs font-semibold">{option.ftLabel}</span>
                    <span className="font-mono text-[10px] tabular-nums opacity-80">
                      {option.dimLabel} {t.unitMm}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <CutParamControl
              label={t.kerfLabel}
              value={kerfMm}
              min={KERF_RANGE.min}
              max={KERF_RANGE.max}
              unitMm={t.unitMm}
              onChange={(next) => onKerfChange(clampInt(next, KERF_RANGE.min, KERF_RANGE.max))}
            />
            <CutParamControl
              label={t.edgeTrimLabel}
              value={edgeTrimMm}
              min={EDGE_TRIM_RANGE.min}
              max={EDGE_TRIM_RANGE.max}
              unitMm={t.unitMm}
              onChange={(next) =>
                onEdgeTrimChange(clampInt(next, EDGE_TRIM_RANGE.min, EDGE_TRIM_RANGE.max))
              }
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[#5A5F6B]">{t.finishLabel}</span>
            <div className="grid grid-cols-2 gap-1.5">
              {FINISH_OPTIONS.map((option) => {
                const active = finish === option.id;
                const label = t[FINISH_LABEL_KEYS[option.id]];
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => onFinishChange(option.id)}
                    aria-pressed={active}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition ${
                      active
                        ? 'border-[#C87A2B] bg-[#C87A2B]/10 text-[#181A1F] ring-1 ring-[#C87A2B]/30'
                        : 'border-[#DDD6C8] bg-white text-[#5A5F6B] hover:bg-[#F6F1E7] hover:text-[#181A1F]'
                    }`}
                  >
                    <span
                      className="h-4 w-4 shrink-0 rounded-full border border-black/15 shadow-inner"
                      style={{ backgroundColor: option.swatch }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-xs font-medium">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Interactive Bay Editor */}
        <section className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#5A5F6B]">
              <Columns2 className="h-3.5 w-3.5 text-[#0F6B6E]" aria-hidden="true" />
              <span>{t.bayEditorTitle}</span>
            </div>
            <span className="font-mono text-[11px] tabular-nums text-[#5A5F6B]">
              {t.columnsLabel}: <strong className="text-[#181A1F]">{columnCount}</strong>
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={handleAddColumn}
              disabled={columnCount >= COLUMN_RANGE.max}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[#0F6B6E]/40 bg-[#0F6B6E]/8 px-2.5 py-1.5 text-xs font-medium text-[#0F6B6E] transition hover:bg-[#0F6B6E]/15 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.addColumn}</span>
            </button>
            <button
              type="button"
              onClick={handleRemoveColumn}
              disabled={columnCount <= COLUMN_RANGE.min}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-[#DDD6C8] bg-white px-2.5 py-1.5 text-xs font-medium text-[#181A1F] transition hover:bg-[#F6F1E7] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.removeColumn}</span>
            </button>
          </div>

          <div className="space-y-2.5">
            {leafBays.map(({ bay, label }) => (
              <div
                key={bay.id}
                className="space-y-2.5 rounded-lg border border-[#DDD6C8] bg-[#FBF8F1] p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#181A1F]">{label}</span>
                  <span className="font-mono text-[10px] text-[#5A5F6B]">{bay.id}</span>
                </div>

                {/* Content switcher */}
                <div className="grid grid-cols-3 gap-1 rounded-md border border-[#DDD6C8] bg-white p-0.5">
                  {BAY_CONTENTS.map((content) => {
                    const active = bay.content === content;
                    return (
                      <button
                        key={content}
                        type="button"
                        onClick={() => handleBayContentChange(bay.id, content)}
                        aria-pressed={active}
                        className={`rounded px-1.5 py-1 text-[11px] font-medium transition ${
                          active
                            ? 'bg-[#C87A2B] text-[#FFFDF9] shadow-xs'
                            : 'text-[#5A5F6B] hover:bg-[#F6F1E7] hover:text-[#181A1F]'
                        }`}
                      >
                        {getContentLabel(content)}
                      </button>
                    );
                  })}
                </div>

                {/* Count & Door row */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-[#5A5F6B]">{t.countLabel}</span>
                    <div className="flex items-center rounded-md border border-[#DDD6C8] bg-white">
                      <button
                        type="button"
                        onClick={() => handleBayCountChange(bay.id, bay.count - 1)}
                        disabled={bay.count <= BAY_COUNT_RANGE.min}
                        aria-label={`${label} decrease ${t.countLabel}`}
                        className="px-1.5 py-1 text-[#181A1F] transition hover:bg-[#F6F1E7] disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="min-w-[24px] text-center font-mono text-xs font-semibold tabular-nums text-[#181A1F]">
                        {bay.count}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleBayCountChange(bay.id, bay.count + 1)}
                        disabled={bay.count >= BAY_COUNT_RANGE.max}
                        aria-label={`${label} increase ${t.countLabel}`}
                        className="px-1.5 py-1 text-[#181A1F] transition hover:bg-[#F6F1E7] disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-[#5A5F6B]">{t.doorLabel}</span>
                    <div className="flex rounded-md border border-[#DDD6C8] bg-white p-0.5">
                      {DOOR_OPTIONS.map((door) => {
                        const active = bay.door === door;
                        return (
                          <button
                            key={door}
                            type="button"
                            onClick={() => handleBayDoorChange(bay.id, door)}
                            aria-pressed={active}
                            className={`rounded px-1.5 py-0.5 text-[11px] font-medium transition ${
                              active
                                ? 'bg-[#0F6B6E] text-[#FFFDF9]'
                                : 'text-[#5A5F6B] hover:bg-[#F6F1E7] hover:text-[#181A1F]'
                            }`}
                          >
                            {door === 'hinged' ? t.doorHinged : t.doorNone}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
