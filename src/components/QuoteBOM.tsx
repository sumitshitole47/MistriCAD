'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { generateBom, type BomLineItem, type PartialBomRates } from '@/lib/bom';
import { SAMPLE_INR_RATES } from '@/lib/constants';
import { type GeometryResult } from '@/lib/geometry';
import { type PackResult } from '@/lib/packer';
import { type PlywoodGrade, type WardrobeSpec } from '@/lib/types';

export interface QuoteBOMProps {
  spec: WardrobeSpec;
  geometry: GeometryResult;
  packResult: PackResult;
  presetName?: string;
}

type ScalarRateKey =
  | 'edgeBandingPerMetreInr'
  | 'laminatePerSqMInr'
  | 'hingePerPieceInr'
  | 'drawerChannelPerPairInr'
  | 'handlePerPieceInr';

type RateTarget =
  | { kind: 'sheet'; grade: PlywoodGrade; tier: 'thick' | 'thin' }
  | { kind: 'scalar'; key: ScalarRateKey };

const INR_WHOLE = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const INR_FRACTIONAL = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const QTY_WHOLE = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 0,
});

function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const rounded = Math.round(safe * 100) / 100;
  return Number.isInteger(rounded) ? INR_WHOLE.format(rounded) : INR_FRACTIONAL.format(rounded);
}

function formatQty(quantity: number): string {
  const safe = Number.isFinite(quantity) ? quantity : 0;
  return Number.isInteger(safe) ? QTY_WHOLE.format(safe) : safe.toFixed(2);
}

function formatUnit(unit: string, quantity: number): string {
  if (quantity === 1) {
    return unit;
  }
  if (unit === 'sheet') {
    return 'sheets';
  }
  if (unit === 'pair') {
    return 'pairs';
  }
  if (unit === 'pc') {
    return 'pcs';
  }
  return unit;
}

function hasRateOverrides(overrides: PartialBomRates): boolean {
  if (
    overrides.edgeBandingPerMetreInr !== undefined ||
    overrides.laminatePerSqMInr !== undefined ||
    overrides.hingePerPieceInr !== undefined ||
    overrides.drawerChannelPerPairInr !== undefined ||
    overrides.handlePerPieceInr !== undefined
  ) {
    return true;
  }
  if (!overrides.sheetByGrade) {
    return false;
  }
  return Object.values(overrides.sheetByGrade).some(
    (entry) => entry?.thick !== undefined || entry?.thin !== undefined,
  );
}

function getRateTarget(itemKey: string, spec: WardrobeSpec): RateTarget | null {
  if (itemKey === `sheets-${spec.backThicknessMm}mm`) {
    return { kind: 'sheet', grade: spec.plywoodGrade, tier: 'thin' };
  }
  if (/^sheets-\d+(\.\d+)?mm$/.test(itemKey)) {
    return { kind: 'sheet', grade: spec.plywoodGrade, tier: 'thick' };
  }
  switch (itemKey) {
    case 'edge-banding':
      return { kind: 'scalar', key: 'edgeBandingPerMetreInr' };
    case 'laminate':
      return { kind: 'scalar', key: 'laminatePerSqMInr' };
    case 'hinges':
      return { kind: 'scalar', key: 'hingePerPieceInr' };
    case 'drawer-channels':
      return { kind: 'scalar', key: 'drawerChannelPerPairInr' };
    case 'handles':
      return { kind: 'scalar', key: 'handlePerPieceInr' };
    default:
      return null;
  }
}

function getSampleRate(target: RateTarget): number {
  if (target.kind === 'sheet') {
    return SAMPLE_INR_RATES.sheetByGrade[target.grade][target.tier];
  }
  return SAMPLE_INR_RATES[target.key];
}

function isTargetOverridden(overrides: PartialBomRates, target: RateTarget | null): boolean {
  if (!target) {
    return false;
  }
  if (target.kind === 'sheet') {
    return overrides.sheetByGrade?.[target.grade]?.[target.tier] !== undefined;
  }
  return overrides[target.key] !== undefined;
}

function applyRateOverride(
  prev: PartialBomRates,
  target: RateTarget,
  nextValue: number | undefined,
): PartialBomRates {
  const sampleRate = getSampleRate(target);
  const resolved = nextValue !== undefined && nextValue !== sampleRate ? nextValue : undefined;

  if (target.kind === 'sheet') {
    const nextGrade = { ...(prev.sheetByGrade?.[target.grade] ?? {}) };
    if (resolved === undefined) {
      delete nextGrade[target.tier];
    } else {
      nextGrade[target.tier] = resolved;
    }

    const nextSheetByGrade = { ...(prev.sheetByGrade ?? {}) };
    if (nextGrade.thick === undefined && nextGrade.thin === undefined) {
      delete nextSheetByGrade[target.grade];
    } else {
      nextSheetByGrade[target.grade] = nextGrade;
    }

    const next: PartialBomRates = { ...prev };
    if (Object.keys(nextSheetByGrade).length === 0) {
      delete next.sheetByGrade;
    } else {
      next.sheetByGrade = nextSheetByGrade;
    }
    return next;
  }

  const next: PartialBomRates = { ...prev };
  if (resolved === undefined) {
    delete next[target.key];
  } else {
    next[target.key] = resolved;
  }
  return next;
}

function formatLineDisplay(
  item: BomLineItem,
  spec: WardrobeSpec,
  packResult: PackResult,
): { title: string; sublabel?: string; quoteLabel: string } {
  const sheetDim = `${packResult.sheetWidthMm}×${packResult.sheetHeightMm} mm`;

  if (item.key === `sheets-${spec.backThicknessMm}mm`) {
    const label = `${spec.plywoodGrade} ${spec.backThicknessMm} mm Back / Bottom Sheets (${sheetDim})`;
    return { title: label, quoteLabel: label };
  }

  const sheetMatch = /^sheets-(\d+(?:\.\d+)?)mm$/.exec(item.key);
  if (sheetMatch) {
    const label = `${spec.plywoodGrade} ${sheetMatch[1]} mm Plywood Sheets (${sheetDim})`;
    return { title: label, quoteLabel: label };
  }

  switch (item.key) {
    case 'edge-banding':
      return { title: 'Edge Banding', quoteLabel: 'Edge Banding' };
    case 'laminate':
      return {
        title: 'Laminate Area',
        sublabel: 'Estimate (exterior faces only)',
        quoteLabel: 'Laminate Area (estimate, exterior faces only)',
      };
    case 'hinges':
      return { title: 'Soft-Close Hinges', quoteLabel: 'Soft-Close Hinges' };
    case 'drawer-channels':
      return { title: 'Drawer Channels', quoteLabel: 'Drawer Channels' };
    case 'handles':
      return { title: 'Handles', quoteLabel: 'Handles' };
    default:
      return {
        title: item.label,
        sublabel: item.note,
        quoteLabel: item.note ? `${item.label} (${item.note})` : item.label,
      };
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

export function QuoteBOM({ spec, geometry, packResult, presetName }: QuoteBOMProps) {
  const [rateOverrides, setRateOverrides] = useState<PartialBomRates>({});
  const [draftRates, setDraftRates] = useState<Record<string, string>>({});
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const bom = useMemo(
    () => generateBom(spec, geometry, packResult, rateOverrides),
    [spec, geometry, packResult, rateOverrides],
  );

  const isModified = useMemo(() => hasRateOverrides(rateOverrides), [rateOverrides]);

  const sheetSummary = useMemo(() => {
    const thicknesses = new Set<number>([spec.boardThicknessMm, spec.backThicknessMm]);
    for (const key of Object.keys(bom.sheetCounts.byThickness)) {
      const n = Number(key);
      if (Number.isFinite(n)) {
        thicknesses.add(n);
      }
    }
    return Array.from(thicknesses)
      .sort((a, b) => b - a)
      .map((t) => ({
        thicknessMm: t,
        count: bom.sheetCounts.byThickness[t] ?? 0,
      }));
  }, [bom.sheetCounts.byThickness, spec.backThicknessMm, spec.boardThicknessMm]);

  const quoteText = useMemo(() => {
    const header = presetName ? `MistriCAD Quote — ${presetName}` : 'MistriCAD Quote';
    const sheetCountsText = sheetSummary
      .map((entry) => `${entry.thicknessMm} mm: ${entry.count}`)
      .join(', ');

    const lines = [
      header,
      `Dimensions: ${spec.widthMm} × ${spec.heightMm} × ${spec.depthMm} mm`,
      `Plywood Grade: ${spec.plywoodGrade}`,
      `Sheet Size: ${packResult.sheetWidthMm}×${packResult.sheetHeightMm} mm`,
      `Sheets: ${sheetCountsText} (Total: ${bom.sheetCounts.total})`,
      '',
      'Itemized Estimate:',
      ...bom.lineItems.map((item) => {
        const display = formatLineDisplay(item, spec, packResult);
        const qtyStr = formatQty(item.quantity);
        const unitStr = formatUnit(item.unit, item.quantity);
        return `- ${display.quoteLabel}: ${qtyStr} ${unitStr} × ${formatInr(item.unitRateInr)} = ${formatInr(item.amountInr)}`;
      }),
      '',
      `Estimated Total: ${formatInr(bom.totalInr)}`,
      'Sample rates — not live market rates.',
    ];

    return lines.join('\n');
  }, [bom, packResult, presetName, sheetSummary, spec]);

  const whatsappHref = useMemo(
    () => `https://wa.me/?text=${encodeURIComponent(quoteText)}`,
    [quoteText],
  );

  const handleRateChange = (itemKey: string, target: RateTarget, raw: string) => {
    const trimmed = raw.trim();

    if (trimmed === '') {
      setDraftRates((prev) => ({ ...prev, [itemKey]: '' }));
      setRateOverrides((prev) => applyRateOverride(prev, target, undefined));
      return;
    }

    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      return;
    }

    if (parsed < 0) {
      setDraftRates((prev) => ({ ...prev, [itemKey]: '0' }));
      setRateOverrides((prev) => applyRateOverride(prev, target, 0));
      return;
    }

    setDraftRates((prev) => ({ ...prev, [itemKey]: raw }));
    setRateOverrides((prev) => applyRateOverride(prev, target, parsed));
  };

  const handleRateBlur = (itemKey: string) => {
    setDraftRates((prev) => {
      if (!(itemKey in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[itemKey];
      return next;
    });
  };

  const handleResetRates = () => {
    setRateOverrides({});
    setDraftRates({});
  };

  const scheduleCopyReset = () => {
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopyStatus('idle');
      copyTimerRef.current = null;
    }, 2000);
  };

  const handleCopyQuote = async () => {
    let copied = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(quoteText);
        copied = true;
      } else {
        copied = fallbackCopyText(quoteText);
      }
    } catch {
      copied = fallbackCopyText(quoteText);
    }
    setCopyStatus(copied ? 'copied' : 'error');
    scheduleCopyReset();
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  return (
    <section
      aria-label="Bill of materials and INR quote"
      className="flex flex-col gap-3 rounded-xl border border-stone-300/90 bg-white p-4 text-stone-900 shadow-sm print:break-inside-avoid print:border-stone-400 print:shadow-none"
    >
      {/* Header row: Title + editable sample rates badge + reset */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-stone-200 pb-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-base font-semibold tracking-tight text-stone-900">
            Bill of Materials &amp; INR Quote
          </h2>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/90 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-900 print:border-stone-400 print:bg-stone-50 print:text-stone-800">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500 print:hidden" aria-hidden="true" />
            Editable sample rates — not live market rates.
          </span>
        </div>

        <button
          type="button"
          onClick={handleResetRates}
          disabled={!isModified}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-45 print:hidden"
        >
          <svg
            viewBox="0 0 16 16"
            className="h-3.5 w-3.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2.5 6.5A5.5 5.5 0 1 1 3.7 10.7" />
            <path d="M2.5 3v3.5H6" />
          </svg>
          Reset to Sample Rates
        </button>
      </div>

      {/* Compact spec strip */}
      <dl className="grid grid-cols-2 gap-2 rounded-lg border border-stone-200 bg-stone-50/75 px-3 py-2 text-xs sm:grid-cols-4 print:break-inside-avoid print:border-stone-300 print:bg-white">
        {presetName ? (
          <div className="col-span-2 sm:col-span-4 sm:border-b sm:border-stone-200/80 sm:pb-1.5">
            <dt className="sr-only">Preset</dt>
            <dd className="font-semibold text-stone-800">{presetName}</dd>
          </div>
        ) : null}
        <div>
          <dt className="text-[11px] font-medium text-stone-500">Wardrobe (W × H × D)</dt>
          <dd className="mt-0.5 font-mono font-semibold text-stone-900 tabular-nums">
            {spec.widthMm} × {spec.heightMm} × {spec.depthMm} mm
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-stone-500">Plywood Grade</dt>
          <dd className="mt-0.5 font-mono font-semibold text-stone-900">{spec.plywoodGrade}</dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-stone-500">Sheet Size</dt>
          <dd className="mt-0.5 font-mono font-semibold text-stone-900 tabular-nums">
            {packResult.sheetWidthMm} × {packResult.sheetHeightMm} mm
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-stone-500">Total Sheets</dt>
          <dd className="mt-0.5 font-mono font-semibold text-stone-900 tabular-nums">
            {bom.sheetCounts.total}{' '}
            <span className="font-normal text-stone-500">
              ({sheetSummary.map((s) => `${s.thicknessMm}mm: ${s.count}`).join(' · ')})
            </span>
          </dd>
        </div>
      </dl>

      {/* Itemized BOM table */}
      <div className="overflow-x-auto rounded-lg border border-stone-200 print:overflow-visible print:border-stone-400">
        <table className="w-full min-w-[540px] border-collapse text-left text-sm print:min-w-0">
          <thead>
            <tr className="border-b border-stone-200 bg-stone-50 text-[11px] font-semibold uppercase tracking-wide text-stone-600 print:border-stone-400 print:bg-stone-100">
              <th scope="col" className="px-3 py-2.5">
                Item
              </th>
              <th scope="col" className="px-3 py-2.5 text-right">
                Qty
              </th>
              <th scope="col" className="px-3 py-2.5 text-right">
                Unit Rate (₹)
              </th>
              <th scope="col" className="px-3 py-2.5 text-right">
                Amount
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200/80 print:divide-stone-300">
            {bom.lineItems.map((item) => {
              const display = formatLineDisplay(item, spec, packResult);
              const target = getRateTarget(item.key, spec);
              const overridden = isTargetOverridden(rateOverrides, target);
              const inputValue = draftRates[item.key] ?? String(item.unitRateInr);

              return (
                <tr
                  key={item.key}
                  className="bg-white transition-colors hover:bg-stone-50/70 print:break-inside-avoid print:hover:bg-white"
                >
                  <td className="px-3 py-2.5 align-middle">
                    <div className="flex items-center gap-1.5 font-medium text-stone-900">
                      <span>{display.title}</span>
                      {overridden ? (
                        <span
                          className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500 print:hidden"
                          title="Custom rate override"
                          aria-label="Custom rate"
                        />
                      ) : null}
                    </div>
                    {display.sublabel ? (
                      <div className="mt-0.5 text-[11px] text-stone-500">{display.sublabel}</div>
                    ) : null}
                  </td>

                  <td className="px-3 py-2.5 text-right align-middle font-mono text-xs text-stone-800 tabular-nums whitespace-nowrap">
                    {formatQty(item.quantity)}{' '}
                    <span className="text-stone-500">{formatUnit(item.unit, item.quantity)}</span>
                  </td>

                  <td className="px-3 py-2.5 text-right align-middle whitespace-nowrap">
                    {target ? (
                      <>
                        <div className="inline-flex items-center justify-end gap-1 print:hidden">
                          <span className="font-mono text-xs text-stone-500" aria-hidden="true">
                            ₹
                          </span>
                          <input
                            type="number"
                            min={0}
                            step="any"
                            inputMode="decimal"
                            value={inputValue}
                            onChange={(e) => handleRateChange(item.key, target, e.target.value)}
                            onBlur={() => handleRateBlur(item.key)}
                            aria-label={`${display.title} unit rate in INR per ${item.unit}`}
                            className={`w-24 rounded-md border px-2 py-1 text-right font-mono text-xs tabular-nums text-stone-900 transition focus:border-stone-700 focus:outline-none focus:ring-2 focus:ring-stone-300 ${
                              overridden
                                ? 'border-amber-400 bg-amber-50/60'
                                : 'border-stone-300 bg-white hover:border-stone-400'
                            }`}
                          />
                        </div>
                        <span className="hidden font-mono text-xs text-stone-800 tabular-nums print:inline">
                          {formatInr(item.unitRateInr)}
                        </span>
                      </>
                    ) : (
                      <span className="font-mono text-xs text-stone-800 tabular-nums">
                        {formatInr(item.unitRateInr)}
                      </span>
                    )}
                  </td>

                  <td className="px-3 py-2.5 text-right align-middle font-mono text-xs font-semibold text-stone-900 tabular-nums whitespace-nowrap">
                    {formatInr(item.amountInr)}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-stone-300 bg-stone-50/90 print:break-inside-avoid print:border-stone-500 print:bg-stone-100">
              <th
                scope="row"
                colSpan={3}
                className="px-3 py-3 text-right text-xs font-semibold uppercase tracking-wide text-stone-700"
              >
                Estimated Total
              </th>
              <td className="px-3 py-3 text-right font-mono text-base font-bold text-stone-900 tabular-nums whitespace-nowrap">
                {formatInr(bom.totalInr)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Export actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 print:hidden">
        <p className="text-[11px] text-stone-500">
          Laminate area is an exterior-face estimate only. Confirm final quantities and live market rates with your carpenter.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1f6f4a] px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#195c3d] focus:outline-none focus:ring-2 focus:ring-[#1f6f4a]/40"
          >
            <svg
              viewBox="0 0 16 16"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M13.5 7.8a5.5 5.5 0 0 1-8.2 4.8L2.5 13.5l.9-2.7a5.5 5.5 0 1 1 10.1-3Z" />
            </svg>
            Send on WhatsApp
          </a>

          <button
            type="button"
            onClick={handleCopyQuote}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-medium text-stone-800 shadow-sm transition hover:bg-stone-50 focus:outline-none focus:ring-2 focus:ring-stone-300"
          >
            {copyStatus === 'copied' ? (
              <>
                <svg
                  viewBox="0 0 16 16"
                  className="h-3.5 w-3.5 text-emerald-700"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3 8.5 6.3 12 13 4.5" />
                </svg>
                <span className="text-emerald-800">Copied</span>
              </>
            ) : (
              <>
                <svg
                  viewBox="0 0 16 16"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
                  <path d="M3.5 10.5h-.5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v.5" />
                </svg>
                <span>{copyStatus === 'error' ? 'Copy failed' : 'Copy Quote'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-2 text-xs font-semibold text-stone-50 shadow-sm transition hover:bg-stone-800 focus:outline-none focus:ring-2 focus:ring-stone-400"
          >
            <svg
              viewBox="0 0 16 16"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4.5 5.5V2.5h7v3" />
              <rect x="2.5" y="5.5" width="11" height="5.5" rx="1" />
              <path d="M4.5 9.5h7v4h-7z" />
            </svg>
            Print Cut-Sheet
          </button>
        </div>
      </div>

      {/* Print-only disclaimer footer */}
      <p className="hidden text-[11px] text-stone-600 print:block">
        Sample rates — not live market rates. Laminate area is an estimate (exterior faces only).
      </p>
    </section>
  );
}
