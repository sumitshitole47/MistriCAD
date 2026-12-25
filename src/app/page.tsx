'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  AlertTriangle,
  Box,
  Check,
  ClipboardCheck,
  Printer,
  ReceiptText,
  Scissors,
  Share2,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { AssumptionsCard } from '@/components/AssumptionsCard';
import { CutMap2D } from '@/components/CutMap2D';
import { ParametricTuner } from '@/components/ParametricTuner';
import { QuoteBOM } from '@/components/QuoteBOM';
import {
  SketchVoiceInput,
  type ParsedSpecResult,
} from '@/components/SketchVoiceInput';
import { Wardrobe3D } from '@/components/Wardrobe3D';
import { generateBom } from '@/lib/bom';
import {
  DEFAULT_EDGE_TRIM_MM,
  DEFAULT_KERF_MM,
  SHEET_SIZES_MM,
} from '@/lib/constants';
import { generateGeometry } from '@/lib/geometry';
import { getTranslations, LOCALES, type Locale } from '@/lib/i18n';
import { packSheets } from '@/lib/packer';
import { WARDROBE_PRESETS } from '@/lib/presets';
import type { FinishId } from '@/lib/textures3d';
import {
  WardrobeSpecSchema,
  type SheetSize,
  type WardrobeSpec,
} from '@/lib/types';

type TabId = '3d' | 'cutmap' | 'quote';
type StepId = 1 | 2 | 3;

const DEFAULT_PRESET =
  WARDROBE_PRESETS.find((preset) => preset.id === 'master-6x7') ??
  WARDROBE_PRESETS[0];

const SHEET_SIZE_OPTIONS: readonly { id: SheetSize; label: string }[] = [
  { id: '2440x1220', label: '8×4 ft' },
  { id: '2135x1220', label: '7×4 ft' },
];

const INR_FORMATTER = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

function formatInr(amount: number): string {
  return INR_FORMATTER.format(Number.isFinite(amount) ? Math.round(amount) : 0);
}

function encodeSpecToHash(spec: WardrobeSpec): string {
  const json = JSON.stringify(spec);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64url = btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  return `#spec=${base64url}`;
}

function decodeSpecFromHash(hash: string): WardrobeSpec | null {
  if (!hash.startsWith('#spec=')) {
    return null;
  }
  const raw = hash.slice('#spec='.length).trim();
  if (!raw) {
    return null;
  }
  try {
    const base64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const padLength = (4 - (base64.length % 4)) % 4;
    const binary = atob(base64 + '='.repeat(padLength));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = WardrobeSpecSchema.safeParse(JSON.parse(json));
    if (!parsed.success) {
      return null;
    }
    generateGeometry(parsed.data);
    return parsed.data;
  } catch {
    return null;
  }
}

function fallbackCopyText(text: string): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.top = '0';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  try {
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export default function Home() {
  const [locale, setLocale] = useState<Locale>('en');
  const [activeTab, setActiveTab] = useState<TabId>('3d');
  const [activeStep, setActiveStep] = useState<StepId>(1);
  const [spec, setSpec] = useState<WardrobeSpec>(DEFAULT_PRESET.spec);
  const [presetName, setPresetName] = useState<string>(DEFAULT_PRESET.name);
  const [kerfMm, setKerfMm] = useState<number>(DEFAULT_KERF_MM);
  const [edgeTrimMm, setEdgeTrimMm] = useState<number>(DEFAULT_EDGE_TRIM_MM);
  const [finish, setFinish] = useState<FinishId>('warm-oak');
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [toggleOpenSignal, setToggleOpenSignal] = useState<number>(0);
  const [shareStatus, setShareStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [parseNotice, setParseNotice] = useState<{
    fallback: boolean;
    notice?: string;
  } | null>(null);

  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const t = getTranslations(locale);

  useEffect(() => {
    const decoded = decodeSpecFromHash(window.location.hash);
    if (decoded) {
      setSpec(decoded);
      setPresetName('Shared Design');
    }
  }, []);

  useEffect(() => {
    return () => {
      if (shareTimerRef.current !== null) {
        clearTimeout(shareTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }
      if (event.key === 'o' || event.key === 'O') {
        setToggleOpenSignal((prev) => prev + 1);
      } else if (event.key === '1') {
        setActiveTab('3d');
      } else if (event.key === '2') {
        setActiveTab('cutmap');
      } else if (event.key === '3') {
        setActiveTab('quote');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const geometry = useMemo(() => generateGeometry(spec), [spec]);

  const packResult = useMemo(
    () =>
      packSheets(geometry.cutPanels, {
        sheetSize: spec.sheetSize,
        kerfMm,
        edgeTrimMm,
      }),
    [geometry.cutPanels, spec.sheetSize, kerfMm, edgeTrimMm],
  );

  const bomSummary = useMemo(
    () => generateBom(spec, geometry, packResult),
    [spec, geometry, packResult],
  );

  const selectedPart = useMemo(
    () =>
      selectedPartId
        ? geometry.parts3D.find((part) => part.id === selectedPartId) ?? null
        : null,
    [geometry.parts3D, selectedPartId],
  );

  const unconfirmedCount = useMemo(
    () => spec.assumptions.filter((item) => !item.confirmed).length,
    [spec.assumptions],
  );
  const warningCount = geometry.warnings.length;
  const step2BadgeCount = unconfirmedCount + warningCount;
  const hasErrors = geometry.warnings.some((w) => w.severity === 'error');

  const boardSheetsCount =
    bomSummary.sheetCounts.byThickness[spec.boardThicknessMm] ?? 0;
  const backSheetsCount =
    bomSummary.sheetCounts.byThickness[spec.backThicknessMm] ?? 0;
  const activeSheetLabel =
    SHEET_SIZE_OPTIONS.find((opt) => opt.id === spec.sheetSize)?.label ??
    spec.sheetSize;
  const activeSheetDims = SHEET_SIZES_MM[spec.sheetSize];

  const viewTabs = useMemo(
    () =>
      [
        { id: '3d', label: t.tab3d, shortcut: '1', icon: Box },
        { id: 'cutmap', label: t.tabCutMap, shortcut: '2', icon: Scissors },
        { id: 'quote', label: t.tabQuote, shortcut: '3', icon: ReceiptText },
      ] as const,
    [t.tab3d, t.tabCutMap, t.tabQuote],
  );

  const inspectorSteps = useMemo(
    () =>
      [
        { id: 1 as const, label: t.step1Short, title: t.step1, icon: Sparkles },
        {
          id: 2 as const,
          label: t.step2Short,
          title: t.step2,
          icon: ClipboardCheck,
        },
        {
          id: 3 as const,
          label: t.step3Short,
          title: t.step3,
          icon: SlidersHorizontal,
        },
      ] as const,
    [
      t.step1,
      t.step1Short,
      t.step2,
      t.step2Short,
      t.step3,
      t.step3Short,
    ],
  );

  const commitSpec = useCallback((next: WardrobeSpec) => {
    const parsed = WardrobeSpecSchema.safeParse(next);
    if (!parsed.success) {
      return;
    }
    try {
      generateGeometry(parsed.data);
    } catch {
      return;
    }
    setSpec(parsed.data);
  }, []);

  const handleSheetSizeChange = useCallback(
    (nextSize: SheetSize) => {
      if (nextSize === spec.sheetSize) {
        return;
      }
      const nextAssumptions = spec.assumptions.map((item) =>
        item.field === 'sheetSize' ? { ...item, assumedValue: nextSize } : item,
      );
      commitSpec({
        ...spec,
        sheetSize: nextSize,
        assumptions: nextAssumptions,
      });
      setSelectedPartId(null);
    },
    [commitSpec, spec],
  );

  const handleSpecParsed = useCallback(
    ({ spec: rawSpec, fallback, notice, presetId }: ParsedSpecResult) => {
      const parsed = WardrobeSpecSchema.safeParse(rawSpec);
      if (!parsed.success) {
        return;
      }
      let nextGeometry;
      try {
        nextGeometry = generateGeometry(parsed.data);
      } catch {
        return;
      }

      setSpec(parsed.data);
      setSelectedPartId(null);

      const matchedPreset = presetId
        ? WARDROBE_PRESETS.find((preset) => preset.id === presetId)
        : undefined;

      if (matchedPreset) {
        setPresetName(matchedPreset.name);
        setParseNotice(null);
      } else {
        setPresetName(fallback ? 'Fallback · 6×7 ft master' : 'AI Parsed');
        setParseNotice(fallback ? { fallback: true, notice } : null);
      }

      const needsConfirm =
        parsed.data.assumptions.some((item) => !item.confirmed) ||
        nextGeometry.warnings.length > 0;
      if (needsConfirm) {
        setActiveStep(2);
      }
    },
    [],
  );

  const scheduleShareReset = useCallback(() => {
    if (shareTimerRef.current !== null) {
      clearTimeout(shareTimerRef.current);
    }
    shareTimerRef.current = setTimeout(() => {
      setShareStatus('idle');
      shareTimerRef.current = null;
    }, 2200);
  }, []);

  const handleShareLink = useCallback(async () => {
    let copied = false;
    try {
      const hash = encodeSpecToHash(spec);
      window.history.replaceState(null, '', hash);
      const url = window.location.href;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        copied = true;
      } else {
        copied = fallbackCopyText(url);
      }
    } catch {
      copied = false;
    }
    setShareStatus(copied ? 'copied' : 'error');
    scheduleShareReset();
  }, [scheduleShareReset, spec]);

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex = index;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % viewTabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + viewTabs.length) % viewTabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = viewTabs.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    const nextTab = viewTabs[nextIndex];
    setActiveTab(nextTab.id);
    document.getElementById(`tab-${nextTab.id}`)?.focus();
  };

  const handleStepKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex = index;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % inspectorSteps.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + inspectorSteps.length) % inspectorSteps.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = inspectorSteps.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    const nextStep = inspectorSteps[nextIndex];
    setActiveStep(nextStep.id);
    document.getElementById(`inspector-tab-${nextStep.id}`)?.focus();
  };

  const renderLiveSummaryPill = (positionClass: string) => (
    <div
      className={`pointer-events-none z-10 flex flex-wrap items-center gap-2 rounded-xl border border-[#DDD6C8] bg-[#FFFDF9]/94 px-3 py-1.5 text-xs shadow-sm backdrop-blur-sm print:hidden ${positionClass}`}
      aria-label="Live sheet and cost summary"
    >
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-medium uppercase tracking-wide text-[#5A5F6B]">
          {spec.boardThicknessMm}mm
        </span>
        <span className="font-mono font-semibold tabular-nums text-[#181A1F]">
          {boardSheetsCount}
        </span>
      </div>
      {spec.backThicknessMm !== spec.boardThicknessMm ? (
        <>
          <span className="h-3 w-px bg-[#DDD6C8]" aria-hidden="true" />
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-medium uppercase tracking-wide text-[#5A5F6B]">
              {spec.backThicknessMm}mm
            </span>
            <span className="font-mono font-semibold tabular-nums text-[#181A1F]">
              {backSheetsCount}
            </span>
          </div>
        </>
      ) : null}
      {packResult.unplaced.length > 0 ? (
        <>
          <span className="h-3 w-px bg-[#DDD6C8]" aria-hidden="true" />
          <span className="inline-flex items-center gap-1 rounded-full border border-[#E7B5A9] bg-[#FDF1EE] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[#C84B31]">
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
            {packResult.unplaced.length} {t.unplacedBadge}
          </span>
        </>
      ) : null}
      <span className="h-3 w-px bg-[#DDD6C8]" aria-hidden="true" />
      <span className="font-mono text-xs font-bold tabular-nums text-[#0F6B6E]">
        {formatInr(bomSummary.totalInr)}
      </span>
    </div>
  );

  return (
    <div className="flex min-h-dvh w-full flex-col gap-2.5 p-2.5 text-[#181A1F] sm:p-3 lg:h-dvh lg:overflow-hidden print:block print:h-auto print:min-h-0 print:overflow-visible print:bg-white print:p-0">
      {/* Print Workshop Job Card Header */}
      <section className="hidden print:mb-4 print:block print:border-b-2 print:border-[#181A1F] print:pb-3">
        <div className="flex items-baseline justify-between gap-4">
          <div className="flex items-baseline gap-2.5">
            <span className="font-display text-lg font-bold tracking-tight text-[#181A1F]">
              {t.brandName}
            </span>
            <span className="text-sm font-medium text-[#5A5F6B]">
              · {presetName}
            </span>
          </div>
          <span className="font-mono text-sm font-bold tabular-nums text-[#181A1F]">
            Est. {formatInr(bomSummary.totalInr)}
          </span>
        </div>
        <dl className="mt-2.5 grid grid-cols-3 gap-x-6 gap-y-1.5 text-[11px] sm:grid-cols-6">
          <div>
            <dt className="uppercase tracking-wider text-[#5A5F6B]">W × H × D</dt>
            <dd className="font-mono font-semibold tabular-nums text-[#181A1F]">
              {spec.widthMm} × {spec.heightMm} × {spec.depthMm} mm
            </dd>
          </div>
          <div>
            <dt className="uppercase tracking-wider text-[#5A5F6B]">Grade</dt>
            <dd className="font-mono font-semibold text-[#181A1F]">
              {spec.plywoodGrade}
            </dd>
          </div>
          <div>
            <dt className="uppercase tracking-wider text-[#5A5F6B]">Sheet Size</dt>
            <dd className="font-mono font-semibold tabular-nums text-[#181A1F]">
              {activeSheetLabel} ({activeSheetDims.widthMm}×{activeSheetDims.heightMm})
            </dd>
          </div>
          <div>
            <dt className="uppercase tracking-wider text-[#5A5F6B]">Sheets</dt>
            <dd className="font-mono font-semibold tabular-nums text-[#181A1F]">
              {spec.boardThicknessMm}mm: {boardSheetsCount} · {spec.backThicknessMm}mm:{' '}
              {backSheetsCount} · Tot: {bomSummary.sheetCounts.total}
            </dd>
          </div>
          <div>
            <dt className="uppercase tracking-wider text-[#5A5F6B]">Kerf / Trim</dt>
            <dd className="font-mono font-semibold tabular-nums text-[#181A1F]">
              {kerfMm} mm / {edgeTrimMm} mm
            </dd>
          </div>
          <div>
            <dt className="uppercase tracking-wider text-[#5A5F6B]">Total (Est.)</dt>
            <dd className="font-mono font-semibold tabular-nums text-[#181A1F]">
              {formatInr(bomSummary.totalInr)}
            </dd>
          </div>
        </dl>
      </section>

      {/* Top Drafting Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#DDD6C8] bg-[#FFFDF9]/95 px-3.5 py-2 shadow-xs backdrop-blur-sm print:hidden">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#181A1F] font-display text-xs font-bold tracking-tight text-[#FFFDF9]"
              aria-hidden="true"
            >
              M
            </span>
            <div className="min-w-0">
              <h1 className="font-display text-sm font-bold leading-none tracking-tight text-[#181A1F]">
                {t.brandName}
              </h1>
              <p className="mt-0.5 truncate text-[11px] leading-none text-[#5A5F6B]">
                {t.brandSubtitle}
              </p>
            </div>
          </div>

          <span className="hidden h-5 w-px bg-[#DDD6C8] sm:block" aria-hidden="true" />
          <span
            className="inline-flex max-w-[200px] items-center truncate rounded-md border border-[#DDD6C8] bg-[#F5F1E8] px-2 py-0.5 font-mono text-[11px] font-medium text-[#181A1F]"
            title={presetName}
          >
            {presetName}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Language segmented toggle */}
          <div
            className="inline-flex items-center rounded-lg border border-[#DDD6C8] bg-[#F5F1E8] p-0.5"
            role="group"
            aria-label={t.languageLabel}
          >
            {LOCALES.map((opt) => {
              const active = locale === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLocale(opt.id)}
                  aria-pressed={active}
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold transition cursor-pointer ${
                    active
                      ? 'bg-[#181A1F] text-[#FFFDF9] shadow-xs'
                      : 'text-[#5A5F6B] hover:bg-[#FFFDF9]/80 hover:text-[#181A1F]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Global sheet size toggle */}
          <div
            className="inline-flex items-center rounded-lg border border-[#DDD6C8] bg-[#F5F1E8] p-0.5"
            role="group"
            aria-label={t.sheetSizeLabel}
          >
            {SHEET_SIZE_OPTIONS.map((opt) => {
              const active = spec.sheetSize === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSheetSizeChange(opt.id)}
                  aria-pressed={active}
                  className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition cursor-pointer ${
                    active
                      ? 'bg-[#FFFDF9] text-[#181A1F] shadow-xs ring-1 ring-[#DDD6C8]'
                      : 'text-[#5A5F6B] hover:bg-[#FFFDF9]/60 hover:text-[#181A1F]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Share Link */}
          <button
            type="button"
            onClick={handleShareLink}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
              shareStatus === 'copied'
                ? 'border-[#BBDAD8] bg-[#EAF4F3] text-[#0F6B6E]'
                : shareStatus === 'error'
                  ? 'border-[#E7B5A9] bg-[#FDF1EE] text-[#C84B31]'
                  : 'border-[#DDD6C8] bg-[#FFFDF9] text-[#181A1F] hover:border-[#C87A2B] hover:bg-[#FAF6EE]'
            }`}
          >
            {shareStatus === 'copied' ? (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {shareStatus === 'copied'
                ? t.linkCopied
                : shareStatus === 'error'
                  ? t.shareFailed
                  : t.shareLink}
            </span>
          </button>

          {/* Print Cut-Sheet */}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#181A1F] px-2.5 py-1.5 text-xs font-semibold text-[#FFFDF9] shadow-xs transition hover:bg-[#2A2D35] cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t.printCutSheet}</span>
          </button>
        </div>
      </header>

      {/* 2-Zone Responsive Workbench */}
      <main className="flex min-h-0 flex-1 flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,13fr)_minmax(340px,7fr)] print:block print:min-h-0 print:overflow-visible">
        {/* Left / Center Hero Canvas (~65%) */}
        <div className="flex min-h-[460px] min-w-0 flex-1 flex-col gap-2 lg:min-h-0 print:block print:min-h-0 print:overflow-visible">
          {/* Canvas Tab Switcher */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 print:hidden">
            <div
              className="inline-flex items-center rounded-xl border border-[#DDD6C8] bg-[#FFFDF9]/95 p-1 shadow-xs"
              role="tablist"
              aria-label="Workspace view"
            >
              {viewTabs.map((tab, index) => {
                const Icon = tab.icon;
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    id={`tab-${tab.id}`}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    aria-controls={`panel-${tab.id}`}
                    tabIndex={isSelected ? 0 : -1}
                    onClick={() => setActiveTab(tab.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, index)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer sm:px-3 ${
                      isSelected
                        ? 'bg-[#181A1F] text-[#FFFDF9] shadow-xs'
                        : 'text-[#5A5F6B] hover:bg-[#F5F1E8] hover:text-[#181A1F]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{tab.label}</span>
                    <kbd
                      className={`hidden rounded px-1 py-px font-mono text-[10px] font-medium lg:inline ${
                        isSelected
                          ? 'bg-white/15 text-[#FFFDF9]/90'
                          : 'bg-[#F5F1E8] text-[#5A5F6B]'
                      }`}
                    >
                      {tab.shortcut}
                    </kbd>
                  </button>
                );
              })}
            </div>

            {activeTab !== '3d' ? renderLiveSummaryPill('self-end') : null}
          </div>

          {/* Canvas Panels */}
          <div className="relative flex min-h-0 flex-1 flex-col print:block print:min-h-0 print:overflow-visible">
            {/* 3D CAD Studio */}
            {activeTab === '3d' ? (
              <section
                id="panel-3d"
                role="tabpanel"
                aria-labelledby="tab-3d"
                className="flex min-h-[380px] flex-1 flex-col gap-2 lg:min-h-0 print:hidden"
              >
                <div className="relative min-h-[360px] flex-1 lg:min-h-0">
                  <Wardrobe3D
                    spec={spec}
                    parts3D={geometry.parts3D}
                    finish={finish}
                    selectedPartId={selectedPartId}
                    toggleOpenSignal={toggleOpenSignal}
                    onSelectPart={(part) => setSelectedPartId(part?.id ?? null)}
                  />

                  {/* Selected Part Badge or Hint (bottom-left) */}
                  {selectedPart ? (
                    <div className="absolute bottom-20 left-3 z-10 flex max-w-[260px] flex-wrap items-center gap-2 rounded-lg border border-[#0F6B6E]/45 bg-[#FFFDF9]/95 px-2.5 py-1.5 text-xs shadow-sm backdrop-blur-sm sm:bottom-16 sm:max-w-[320px]">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#0F6B6E]">
                            {t.selectedPartTitle}
                          </span>
                          <span className="truncate font-mono font-semibold text-[#181A1F]">
                            {selectedPart.id}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5A5F6B]">
                          <span className="rounded bg-[#F5F1E8] px-1.5 py-0.5 font-mono text-[10px] text-[#181A1F]">
                            {selectedPart.role}
                          </span>
                          <span className="font-mono tabular-nums">
                            {selectedPart.size[0]}×{selectedPart.size[1]}×
                            {selectedPart.size[2]} {t.unitMm}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedPartId(null)}
                        aria-label={t.clearSelection}
                        className="ml-auto rounded p-0.5 text-[#5A5F6B] transition hover:bg-[#F5F1E8] hover:text-[#181A1F] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ) : (
                    <div className="pointer-events-none absolute bottom-16 left-3 z-10 hidden max-w-[340px] rounded-md bg-[#181A1F]/72 px-2.5 py-1 text-[11px] text-[#FFFDF9] backdrop-blur-sm md:block">
                      {t.keyboardHint}
                    </div>
                  )}

                  {/* Floating Live Summary Pill (unobstructed bottom-right above Dims/Edges) */}
                  {renderLiveSummaryPill('absolute bottom-16 right-3 hidden sm:flex')}
                </div>
                {renderLiveSummaryPill('self-end flex sm:hidden')}
              </section>
            ) : null}

            {/* INR Quote & BOM (always mounted for state preservation & print order) */}
            <section
              id="panel-quote"
              role="tabpanel"
              aria-labelledby="tab-quote"
              className={
                activeTab === 'quote'
                  ? 'min-h-0 flex-1 overflow-y-auto pr-0.5 print:block print:overflow-visible print:pr-0'
                  : 'hidden print:block print:overflow-visible'
              }
            >
              <QuoteBOM
                spec={spec}
                geometry={geometry}
                packResult={packResult}
                presetName={presetName}
              />
            </section>

            {/* 2D Cut Map (always mounted for state preservation & printed on next page) */}
            <section
              id="panel-cutmap"
              role="tabpanel"
              aria-labelledby="tab-cutmap"
              className={
                activeTab === 'cutmap'
                  ? 'min-h-0 flex-1 overflow-y-auto pr-0.5 print:block print:break-before-page print:overflow-visible print:pr-0'
                  : 'hidden print:block print:break-before-page print:overflow-visible'
              }
            >
              <CutMap2D
                cutPanels={geometry.cutPanels}
                sheetSize={spec.sheetSize}
                boardThicknessMm={spec.boardThicknessMm}
                backThicknessMm={spec.backThicknessMm}
                kerfMm={kerfMm}
                edgeTrimMm={edgeTrimMm}
                selectedPartId={selectedPartId}
                onSelectPanel={(piece) => setSelectedPartId(piece?.id ?? null)}
              />
            </section>
          </div>
        </div>

        {/* Right Guided Inspector (~35%) */}
        <aside
          aria-label="Design inspector"
          className="flex min-h-0 flex-col gap-2.5 lg:overflow-hidden print:hidden"
        >
          {/* 3-Step Segmented Switcher */}
          <div
            className="grid shrink-0 grid-cols-3 gap-1 rounded-xl border border-[#DDD6C8] bg-[#FFFDF9]/95 p-1 shadow-xs"
            role="tablist"
            aria-label="Inspector steps"
          >
            {inspectorSteps.map((step, index) => {
              const Icon = step.icon;
              const isSelected = activeStep === step.id;
              const showBadge = step.id === 2 && step2BadgeCount > 0;
              return (
                <button
                  key={step.id}
                  id={`inspector-tab-${step.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls={`inspector-panel-${step.id}`}
                  tabIndex={isSelected ? 0 : -1}
                  title={step.title}
                  onClick={() => setActiveStep(step.id)}
                  onKeyDown={(e) => handleStepKeyDown(e, index)}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition cursor-pointer ${
                    isSelected
                      ? 'bg-[#0F6B6E] text-[#FFFDF9] shadow-xs'
                      : 'text-[#5A5F6B] hover:bg-[#F5F1E8] hover:text-[#181A1F]'
                  }`}
                >
                  <span
                    className={`font-mono text-[10px] ${
                      isSelected ? 'text-[#FFFDF9]/80' : 'text-[#5A5F6B]/80'
                    }`}
                  >
                    {step.id}.
                  </span>
                  <Icon className="hidden h-3.5 w-3.5 shrink-0 xl:block" aria-hidden="true" />
                  <span className="truncate">{step.label}</span>
                  {showBadge ? (
                    <span
                      className={`inline-flex min-w-[18px] items-center justify-center rounded-full px-1 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                        hasErrors
                          ? 'bg-[#C84B31] text-[#FFFDF9]'
                          : isSelected
                            ? 'bg-[#FFFDF9] text-[#C87A2B]'
                            : 'bg-[#C87A2B] text-[#FFFDF9]'
                      }`}
                    >
                      {step2BadgeCount}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          {/* Fallback notice banner (remains visible even after auto-advance to Step 2) */}
          {parseNotice?.fallback ? (
            <div
              role="status"
              className="flex shrink-0 items-start gap-2 rounded-lg border border-[#E8CAA0] bg-[#FDF6EB] px-3 py-2 text-xs text-[#7B4610]"
            >
              <AlertTriangle
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C87A2B]"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <span className="font-semibold">{t.fallbackBadge}</span>
                {parseNotice.notice ? (
                  <p className="mt-0.5 text-[11px] leading-snug opacity-90">
                    {parseNotice.notice}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setParseNotice(null)}
                aria-label={t.closeLabel}
                className="rounded p-0.5 text-[#7B4610]/70 transition hover:bg-[#E8CAA0]/40 hover:text-[#7B4610] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}

          {/* Independent Scroll Body */}
          <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
            <div
              id="inspector-panel-1"
              role="tabpanel"
              aria-labelledby="inspector-tab-1"
              className={activeStep === 1 ? 'block' : 'hidden'}
            >
              <SketchVoiceInput currentSpec={spec} onSpecParsed={handleSpecParsed} />
            </div>

            <div
              id="inspector-panel-2"
              role="tabpanel"
              aria-labelledby="inspector-tab-2"
              className={activeStep === 2 ? 'block' : 'hidden'}
            >
              <AssumptionsCard
                spec={spec}
                warnings={geometry.warnings}
                onSpecChange={commitSpec}
                locale={locale}
              />
            </div>

            <div
              id="inspector-panel-3"
              role="tabpanel"
              aria-labelledby="inspector-tab-3"
              className={activeStep === 3 ? 'block' : 'hidden'}
            >
              <ParametricTuner
                spec={spec}
                onSpecChange={commitSpec}
                kerfMm={kerfMm}
                onKerfChange={setKerfMm}
                edgeTrimMm={edgeTrimMm}
                onEdgeTrimChange={setEdgeTrimMm}
                finish={finish}
                onFinishChange={setFinish}
                locale={locale}
              />
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
