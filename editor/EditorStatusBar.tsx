import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "./i18n/core";

export type EditorStatusBarProps = {
  title: string;
  difficultyName: string;
  keyCount: number;
  bpmLabel: string;
  notesCount: number | null;
  lnPercent: string | null;
  avgNps: string | null;
  peakNps: string | null;
  selectionCount: number;
  readOnlyLabel?: string;
};

const DASH = "—";
const LN_MIN_WIDTH = 760;
const AVG_MIN_WIDTH = 900;
const PEAK_MIN_WIDTH = 1040;
const DETAILS_BELOW_WIDTH = 1140;

function StatCell({ label, value, tooltip }: { label: string; value: string; tooltip?: string }) {
  return (
    <span className="shrink-0 whitespace-nowrap tabular-nums" title={tooltip}>
      {label} <span className="font-medium tabular-nums text-slate-300">{value}</span>
    </span>
  );
}

function DetailLine({ term, detail }: { term: string; detail: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-slate-400">{term}</dt>
      <dd className="min-w-[3ch] text-right font-medium tabular-nums text-slate-100">{detail}</dd>
    </div>
  );
}

/** Footer with chart identity on the left and selection / NPS readouts on the right. */
export function EditorStatusBar({
  title,
  difficultyName,
  keyCount,
  bpmLabel,
  notesCount,
  lnPercent,
  avgNps,
  peakNps,
  selectionCount,
  readOnlyLabel = t("status.readOnly"),
}: EditorStatusBarProps) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const detailsRef = useRef<HTMLDivElement | null>(null);
  const [barWidth, setBarWidth] = useState(0);
  const [detailsOpen, setDetailsOpen] = useState(false);

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const measure = () => setBarWidth(bar.getBoundingClientRect().width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  const fits = {
    ln: barWidth >= LN_MIN_WIDTH,
    avg: barWidth >= AVG_MIN_WIDTH,
    peak: barWidth >= PEAK_MIN_WIDTH,
    details: barWidth > 0 && barWidth < DETAILS_BELOW_WIDTH,
  };

  useEffect(() => {
    if (!fits.details) setDetailsOpen(false);
  }, [fits.details]);

  useEffect(() => {
    if (!detailsOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (detailsRef.current && !detailsRef.current.contains(event.target as Node)) setDetailsOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDetailsOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [detailsOpen]);

  const identity = (title.trim() ? title.trim() + " · " : "") + (difficultyName.trim() || t("status.unnamed"));
  const readouts: Array<[string, string, boolean]> = [
    ["LN", lnPercent ?? DASH, fits.ln],
    [t("status.avgNps"), avgNps ?? DASH, fits.avg],
    [t("status.peakNps"), peakNps ?? DASH, fits.peak],
  ];

  return (
    <div ref={barRef} className="relative flex h-6 shrink-0 items-center gap-2.5 px-4 text-2xs text-slate-500">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="min-w-0 flex-1 truncate font-medium text-slate-300" title={identity}>{identity}</span>
        <span className="shrink-0 whitespace-nowrap rounded bg-white/[0.07] px-1 py-px text-2xs tabular-nums text-slate-400">{keyCount}K</span>
        <span aria-hidden="true" className="h-3 w-px shrink-0 bg-white/[0.08]" />
        <StatCell label="BPM" value={bpmLabel || DASH} />
        <StatCell label={t("status.notes")} value={String(notesCount ?? DASH)} />
        {fits.ln && <StatCell label="LN" value={lnPercent ?? DASH} />}
      </div>
      <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap tabular-nums">
        {selectionCount > 0 && <span className="shrink-0 whitespace-nowrap tabular-nums text-accent">{t("status.selected", { count: selectionCount })}</span>}
        {fits.avg && <StatCell label={t("status.avgNps")} value={avgNps ?? DASH} tooltip={t("status.avgNps")} />}
        {fits.peak && <StatCell label={t("status.peakNps")} value={peakNps ?? DASH} tooltip={t("status.peakNps")} />}
        <div ref={detailsRef} className="relative flex shrink-0 items-center">
          {fits.details && (
            <button
              type="button"
              aria-expanded={detailsOpen}
              aria-controls="ce-editor-status-details"
              onClick={() => setDetailsOpen((open) => !open)}
              className="flex h-5 shrink-0 items-center rounded px-1 text-2xs font-medium text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              {t("status.details")}
            </button>
          )}
          {fits.details && detailsOpen && (
            <div id="ce-editor-status-details" className="absolute bottom-full right-0 z-30 mb-1.5 w-56 rounded-xl border border-white/[0.08] bg-ink-800 p-3 text-2xs shadow-[var(--ce-shadow-float)]">
              <div className="mb-1.5 text-2xs font-medium uppercase tracking-[0.14em] text-slate-500">{t("status.details")}</div>
              <dl className="flex flex-col gap-1">
                {readouts.map(([label, value]) => <DetailLine key={label} term={label} detail={value} />)}
              </dl>
            </div>
          )}
        </div>
        <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap"><span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400/70" />{readOnlyLabel}</span>
      </div>
    </div>
  );
}