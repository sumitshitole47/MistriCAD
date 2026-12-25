'use client';

import { useMemo, useState, type KeyboardEvent } from 'react';
import { AlertTriangle, Sparkles } from 'lucide-react';
import { CutMap2D } from '@/components/CutMap2D';
import { QuoteBOM } from '@/components/QuoteBOM';
import {
  SketchVoiceInput,
  type ParsedSpecResult,
} from '@/components/SketchVoiceInput';
import { Wardrobe3D } from '@/components/Wardrobe3D';
import { DEFAULT_EDGE_TRIM_MM, DEFAULT_KERF_MM } from '@/lib/constants';
import { generateGeometry } from '@/lib/geometry';
import { packSheets } from '@/lib/packer';
import { WARDROBE_PRESETS } from '@/lib/presets';
import { FINISH_OPTIONS, type FinishId } from '@/lib/textures3d';
import type { SheetSize, WardrobeSpec } from '@/lib/types';

type TabId = '3d' | 'cutmap' | 'quote';

const ORDERED_PRESET_IDS = ['two-door-4x7', 'master-6x7', 'family-8x7'] as const;

const VIEW_TABS: readonly { id: TabId; label: string }[] = [
  { id: '3d', label: '3D Studio' },
  { id: 'cutmap', label: '2D Cut Map' },
  { id: 'quote', label: 'INR Quote' },
];

const SHEET_SIZE_OPTIONS: readonly { id: SheetSize; label: string }[] = [
  { id: '2440x1220', label: '8×4 ft' },
  { id: '2135x1220', label: '7×4 ft' },
];

export default function Home() {
  const presets = useMemo(() => {
    return ORDERED_PRESET_IDS.map((id) =>
      WARDROBE_PRESETS.find((p) => p.id === id),
    ).filter((p): p is (typeof WARDROBE_PRESETS)[number] => Boolean(p));
  }, []);

  const [activeTab, setActiveTab] = useState<TabId>('3d');
  const [presetId, setPresetId] = useState<string>('master-6x7');
  const [sheetSize, setSheetSize] = useState<SheetSize>('2440x1220');
  const [finish, setFinish] = useState<FinishId>('warm-oak');
  const [selectedPartId, setSelectedPartId] = useState<string | null>(null);
  const [isInputOpen, setIsInputOpen] = useState<boolean>(false);
  const [customSpec, setCustomSpec] = useState<WardrobeSpec | null>(null);
  const [customLabel, setCustomLabel] = useState<string | null>(null);
  const [parseNotice, setParseNotice] = useState<{
    fallback: boolean;
    notice?: string;
  } | null>(null);

  const activePreset = useMemo(
    () => presets.find((p) => p.id === presetId) ?? presets[0],
    [presets, presetId],
  );

  const effectiveSpec = useMemo(
    () =>
      customSpec
        ? { ...customSpec, sheetSize }
        : { ...activePreset.spec, sheetSize },
    [customSpec, activePreset, sheetSize],
  );

  const displayLabel = customLabel ?? activePreset.name;

  const geometry = useMemo(
    () => generateGeometry(effectiveSpec),
    [effectiveSpec],
  );

  const packResult = useMemo(
    () =>
      packSheets(geometry.cutPanels, {
        sheetSize,
        kerfMm: DEFAULT_KERF_MM,
        edgeTrimMm: DEFAULT_EDGE_TRIM_MM,
      }),
    [geometry.cutPanels, sheetSize],
  );

  const selectedPart = useMemo(
    () =>
      selectedPartId
        ? geometry.parts3D.find((p) => p.id === selectedPartId) ?? null
        : null,
    [geometry.parts3D, selectedPartId],
  );

  const activeSheetLabel =
    SHEET_SIZE_OPTIONS.find((opt) => opt.id === sheetSize)?.label ?? sheetSize;

  const handlePresetChange = (nextId: string) => {
    setPresetId(nextId);
    setCustomSpec(null);
    setCustomLabel(null);
    setParseNotice(null);
    setSelectedPartId(null);
  };

  const handleSpecParsed = ({
    spec,
    fallback,
    notice,
    presetId: parsedPresetId,
  }: ParsedSpecResult) => {
    setSheetSize(spec.sheetSize);
    setSelectedPartId(null);

    const matchedPreset = parsedPresetId
      ? presets.find((p) => p.id === parsedPresetId)
      : undefined;

    if (matchedPreset) {
      setPresetId(matchedPreset.id);
      setCustomSpec(null);
      setCustomLabel(null);
      setParseNotice(null);
      return;
    }

    setCustomSpec(spec);
    setCustomLabel(fallback ? 'Fallback · 6×7 ft master' : 'AI Parsed');
    setParseNotice(fallback && notice ? { fallback: true, notice } : null);
  };

  const handleSheetSizeChange = (nextSize: SheetSize) => {
    setSheetSize(nextSize);
    setSelectedPartId(null);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex = index;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % VIEW_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + VIEW_TABS.length) % VIEW_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = VIEW_TABS.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    const nextTab = VIEW_TABS[nextIndex];
    setActiveTab(nextTab.id);
    document.getElementById(`tab-${nextTab.id}`)?.focus();
  };

  return (
    <main className="flex h-dvh w-screen flex-col gap-3 bg-[#e7e1d7] p-3 text-stone-900 print:block print:h-auto print:min-h-0 print:w-full print:overflow-visible print:bg-white print:p-0">
      {/* Compact print header strip */}
      <div className="hidden print:mb-4 print:flex print:items-baseline print:justify-between print:border-b print:border-stone-300 print:pb-2">
        <div className="flex items-baseline gap-2">
          <span className="text-base font-semibold tracking-tight text-stone-900">
            MistriCAD
          </span>
          <span className="text-sm text-stone-600">· {displayLabel}</span>
        </div>
        <div className="font-mono text-xs text-stone-600">
          {effectiveSpec.widthMm} × {effectiveSpec.heightMm} × {effectiveSpec.depthMm} mm ·{' '}
          {activeSheetLabel} · {effectiveSpec.plywoodGrade}
        </div>
      </div>

      <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-300/80 bg-white/85 px-4 py-2.5 shadow-sm backdrop-blur-sm print:hidden">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-sm font-semibold tracking-tight text-stone-900">
              MistriCAD
            </h1>
            <span className="text-xs text-stone-500">
              Phase 3 · Studio Harness
            </span>
          </div>

          {/* Top view tabs */}
          <div
            className="inline-flex items-center rounded-lg border border-stone-300 bg-stone-100/80 p-0.5"
            role="tablist"
            aria-label="Workspace view"
          >
            {VIEW_TABS.map((tab, index) => {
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
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    isSelected
                      ? 'bg-stone-900 text-stone-50 shadow-sm'
                      : 'text-stone-700 hover:bg-white/80'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Sketch / Voice drawer toggle */}
          <button
            type="button"
            onClick={() => setIsInputOpen((open) => !open)}
            aria-expanded={isInputOpen}
            aria-controls="sketch-voice-drawer"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition print:hidden ${
              isInputOpen
                ? 'border-stone-900 bg-stone-900 text-stone-50 shadow-sm'
                : 'border-stone-300 bg-white text-stone-800 hover:bg-stone-100'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sketch / Voice</span>
          </button>

          {customLabel ? (
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium print:hidden ${
                parseNotice?.fallback
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-900'
              }`}
            >
              {parseNotice?.fallback ? (
                <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
              ) : null}
              <span>{customLabel}</span>
            </span>
          ) : null}

          {/* Preset selector */}
          <div
            className="inline-flex items-center rounded-lg border border-stone-300 bg-stone-100/80 p-0.5"
            role="group"
            aria-label="Wardrobe preset"
          >
            {presets.map((preset) => {
              const isSelected = !customSpec && activePreset.id === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePresetChange(preset.id)}
                  aria-pressed={isSelected}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    isSelected
                      ? 'bg-stone-900 text-stone-50 shadow-sm'
                      : 'text-stone-700 hover:bg-white/80'
                  }`}
                >
                  {preset.name}
                </button>
              );
            })}
          </div>

          {/* Sheet size toggle */}
          <div
            className="inline-flex items-center rounded-lg border border-stone-300 bg-stone-100/80 p-0.5"
            role="group"
            aria-label="Plywood sheet size"
          >
            {SHEET_SIZE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSheetSizeChange(opt.id)}
                aria-pressed={sheetSize === opt.id}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  sheetSize === opt.id
                    ? 'bg-white text-stone-900 shadow-sm ring-1 ring-stone-300'
                    : 'text-stone-600 hover:bg-white/60'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Finish selector (3D Studio only) */}
          {activeTab === '3d' ? (
            <div
              className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-stone-100/80 p-0.5"
              role="group"
              aria-label="Wood finish"
            >
              {FINISH_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFinish(opt.id)}
                  aria-pressed={finish === opt.id}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    finish === opt.id
                      ? 'bg-white text-stone-900 shadow-sm ring-1 ring-stone-300'
                      : 'text-stone-600 hover:bg-white/60'
                  }`}
                >
                  <span
                    className="h-3 w-3 rounded-full border border-black/15"
                    style={{ backgroundColor: opt.swatch }}
                  />
                  {opt.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </header>

      {/* Fallback banner kept visible when input drawer is collapsed */}
      {parseNotice?.fallback && !isInputOpen ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50/95 px-3 py-2 text-xs text-amber-950 shadow-sm print:hidden"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle
              className="h-3.5 w-3.5 shrink-0 text-amber-700"
              aria-hidden="true"
            />
            <span>{parseNotice.notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setIsInputOpen(true)}
            className="rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-medium text-amber-900 transition hover:bg-amber-100"
          >
            Open input
          </button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row print:block print:min-h-0 print:overflow-visible">
        <aside
          id="sketch-voice-drawer"
          aria-label="Sketch and voice input"
          className={
            isInputOpen
              ? 'max-h-[45dvh] shrink-0 overflow-y-auto lg:max-h-none lg:w-[340px] print:hidden'
              : 'hidden print:hidden'
          }
        >
          <SketchVoiceInput onSpecParsed={handleSpecParsed} />
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col print:block print:min-h-0 print:overflow-visible">
          {/* 3D Studio tab */}
          {activeTab === '3d' ? (
            <section
              id="panel-3d"
              role="tabpanel"
              aria-labelledby="tab-3d"
              className="relative min-h-0 flex-1 print:hidden"
            >
              <Wardrobe3D
                spec={effectiveSpec}
                parts3D={geometry.parts3D}
                finish={finish}
                onSelectPart={(part) => setSelectedPartId(part?.id ?? null)}
              />

              {selectedPart ? (
                <div className="pointer-events-none absolute bottom-16 left-3 rounded-lg border border-stone-300/90 bg-white/92 px-3 py-2 text-xs shadow-sm backdrop-blur-sm">
                  <div className="font-mono font-semibold text-stone-900">
                    {selectedPart.id}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-stone-600">
                    <span className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-[11px]">
                      {selectedPart.role}
                    </span>
                    <span className="font-mono text-[11px]">
                      {selectedPart.size[0]} × {selectedPart.size[1]} × {selectedPart.size[2]} mm
                    </span>
                    {selectedPart.hingeSide ? (
                      <span className="text-[11px]">hinge: {selectedPart.hingeSide}</span>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div className="pointer-events-none absolute bottom-16 left-3 rounded-md bg-stone-900/65 px-2.5 py-1 text-[11px] text-stone-100 backdrop-blur-sm">
                  Click any door or drawer to open · Drag to orbit · Scroll to zoom
                </div>
              )}
            </section>
          ) : null}

          {/* INR Quote tab (always mounted for state preservation & printed first) */}
          <section
            id="panel-quote"
            role="tabpanel"
            aria-labelledby="tab-quote"
            className={
              activeTab === 'quote'
                ? 'min-h-0 flex-1 overflow-auto print:block print:overflow-visible'
                : 'hidden print:block print:overflow-visible'
            }
          >
            <QuoteBOM
              spec={effectiveSpec}
              geometry={geometry}
              packResult={packResult}
              presetName={displayLabel}
            />
          </section>

          {/* 2D Cut Map tab (always mounted for state preservation & printed on next page) */}
          <section
            id="panel-cutmap"
            role="tabpanel"
            aria-labelledby="tab-cutmap"
            className={
              activeTab === 'cutmap'
                ? 'min-h-0 flex-1 overflow-auto print:block print:break-before-page print:overflow-visible'
                : 'hidden print:block print:break-before-page print:overflow-visible'
            }
          >
            <CutMap2D
              cutPanels={geometry.cutPanels}
              sheetSize={sheetSize}
              boardThicknessMm={effectiveSpec.boardThicknessMm}
              backThicknessMm={effectiveSpec.backThicknessMm}
              kerfMm={DEFAULT_KERF_MM}
              edgeTrimMm={DEFAULT_EDGE_TRIM_MM}
              selectedPartId={selectedPartId}
              onSelectPanel={(piece) => setSelectedPartId(piece?.id ?? null)}
            />
          </section>
        </div>
      </div>
    </main>
  );
}
