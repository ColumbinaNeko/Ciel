/** SV 编辑面板：恒定 / 曲线 / 顿挫 / 归一化 / 移除五种写入方式，带区间预览与关键帧编辑。
 *  由 TimingView 内嵌在右侧卡片里；所有写入只作用于传入的内存时间点数组。 */
import { useEffect, useMemo, useRef, useState } from "react";
import { MAX_SV, MIN_SV, clampSv, type TimingPoint } from "../types";
import { formatTime } from "../lib/timing";
import { effectiveSvAt, makeGreenPoint } from "../lib/timingEdit";
import { bookmarkLabel, sortedBookmarks } from "../lib/bookmarks";
import {
  EASING_HANDLES, SV_EASINGS, applySvToRange, buildSvMap, clampCurveHandles, constantSv, curveSv,
  dominantBpm, defaultSvCurve, effectiveRateAt, greensInRange, normalizationSv, removeGreensInRange, stutterLowSv, stutterSv,
  type SvEasing, type SvKeyframe, type SvMap,
} from "../lib/sv";
import { SvPresets } from "../components/ui/SvPresets";
import { CurveEditor } from "../components/ui/CurveEditor";
import { Modal } from "../components/ui/Modal";
import { Button, Field, NumberInput, PrecisionNumberInput, SegmentedControl, Surface, Toggle } from "../components/ui/Controls";
import { Dropdown } from "../components/ui/Dropdown";
import { Menu } from "../components/ui/Menu";
import { BookmarkIcon } from "../components/ui/Icons";
import { FONT_STACK } from "../lib/fontStack";
import { InfoTip } from "../components/ui/Tooltip";
import { useT, type Translate } from "../state/index";

export type SvModalProps = {
  endMs?: number;
  inline?: boolean;
  open: boolean;
  onClose: () => void;
  timingPoints: TimingPoint[];
  onTimingPoints: (points: TimingPoint[]) => void;
  getCurrentTime: () => number;
  selectionRange: { start: number; end: number; count: number } | null;
  readOnly?: boolean;
  bookmarks?: number[];
  bookmarkLabels?: Record<string, string>;
};

type Tab = "constant" | "curve" | "stutter" | "normalize" | "remove";
const TABS: { value: Tab; label: string }[] = [
  { value: "constant", label: "sv.tabConstant" },
  { value: "curve", label: "sv.tabCurve" },
  { value: "stutter", label: "sv.tabStutter" },
  { value: "normalize", label: "sv.tabNormalize" },
  { value: "remove", label: "sv.tabRemove" },
];
const DENSITIES = [1, 2, 4, 8, 16] as const;
const CARD = "min-w-0 border-t border-white/[0.06] pt-4";
const LABEL = "text-xs font-semibold text-slate-300";
const EASING_PARTS: Record<SvEasing, [string, "in" | "out" | "inOut"] | null> = {
  linear: null,
  sineIn: ["Sine", "in"], sineOut: ["Sine", "out"], sineInOut: ["Sine", "inOut"],
  quadIn: ["Quad", "in"], quadOut: ["Quad", "out"], quadInOut: ["Quad", "inOut"],
  expoIn: ["Expo", "in"], expoOut: ["Expo", "out"], expoInOut: ["Expo", "inOut"],
};
function easingLabel(id: SvEasing, t: Translate): string {
  const parts = EASING_PARTS[id];
  if (!parts) return t("sv.easeLinear");
  const [curve, kind] = parts;
  return kind === "in" ? t("sv.easeIn", { curve }) : kind === "out" ? t("sv.easeOut", { curve }) : t("sv.easeInOut", { curve });
}
const TAB_HELP: Record<Tab, string> = {
  constant: "sv.helpConstant",
  curve: "sv.helpCurve",
  stutter: "sv.helpStutter",
  normalize: "sv.helpNormalize",
  remove: "sv.helpRemove",
};

export function SvModal({
  endMs, inline, open, onClose, timingPoints, onTimingPoints, getCurrentTime, selectionRange,
  readOnly, bookmarks, bookmarkLabels,
}: SvModalProps) {
  const t = useT();
  const [tab, setTab] = useState<Tab>("constant");
  const [rangeStart, setRangeStart] = useState(0);
  const [rangeEnd, setRangeEnd] = useState(2000);
  const [sv, setSv] = useState(2);
  const [keyframes, setKeyframes] = useState<SvKeyframe[]>(() => defaultSvCurve(1, 2, EASING_HANDLES.sineInOut));
  const [selectedKf, setSelectedKf] = useState(0);
  const [density, setDensity] = useState(4);
  const [peakSv, setPeakSv] = useState(1.5);
  const [peakPercent, setPeakPercent] = useState(50);
  const [cycleBeats, setCycleBeats] = useState(1);
  const [restoreAtEnd, setRestoreAtEnd] = useState(true);
  const [applied, setApplied] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // 每次打开时用音符选区或播放头预填区间。
  useEffect(() => {
    if (!open) return;
    setApplied(false);
    if (selectionRange && selectionRange.count >= 2) {
      setRangeStart(Math.round(selectionRange.start));
      setRangeEnd(Math.round(Math.max(selectionRange.end, selectionRange.start + 1)));
      return;
    }
    const now = Math.max(0, Math.round(getCurrentTime()));
    setRangeStart(now);
    setRangeEnd(now + 2000);
  }, [open]);

  const rangeValid = rangeEnd > rangeStart && rangeStart >= 0;

  const generated = useMemo<TimingPoint[]>(() => {
    if (!rangeValid) return [];
    if (tab === "constant") return constantSv(rangeStart, clampSv(sv));
    if (tab === "curve") return curveSv(timingPoints, rangeStart, rangeEnd, keyframes, density);
    if (tab === "stutter") return stutterSv(timingPoints, rangeStart, rangeEnd, clampSv(peakSv), peakPercent / 100, cycleBeats);
    if (tab === "normalize") return normalizationSv(timingPoints, rangeStart, rangeEnd, dominantBpm(timingPoints, endMs ?? rangeEnd));
    return [];
  }, [rangeValid, tab, timingPoints, rangeStart, rangeEnd, endMs, sv, keyframes, density, peakSv, peakPercent, cycleBeats]);

  const result = useMemo<TimingPoint[]>(() => {
    if (!rangeValid) return timingPoints;
    if (tab === "remove") return removeGreensInRange(timingPoints, rangeStart, rangeEnd);
    const tail: TimingPoint[] = [];
    if (restoreAtEnd) tail.push(makeGreenPoint(rangeEnd, effectiveSvAt(rangeEnd, timingPoints)));
    else if (tab === "curve") tail.push(makeGreenPoint(rangeEnd, clampSv(keyframes[keyframes.length - 1].sv)));
    else if (tab === "stutter") tail.push(makeGreenPoint(rangeEnd, 1));
    return applySvToRange(timingPoints, rangeStart, rangeEnd, [...generated, ...tail]);
  }, [rangeValid, tab, timingPoints, rangeStart, rangeEnd, restoreAtEnd, keyframes, generated]);

  const replacedCount = useMemo(() => (rangeValid ? greensInRange(timingPoints, rangeStart, rangeEnd).length : 0), [rangeValid, timingPoints, rangeStart, rangeEnd]);
  const addedCount = tab === "remove" ? 0 : generated.length + (restoreAtEnd || tab !== "constant" ? 1 : 0);
  const stutterLow = stutterLowSv(peakSv, peakPercent / 100);
  const stutterDrifts = tab === "stutter" && stutterLow === MIN_SV;

  // 预览：灰线是当前滚速，强调色线是应用后的结果，纵轴按 log 缩放。
  useEffect(() => {
    if (!open || !rangeValid) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const accentRgb = getComputedStyle(canvas).getPropertyValue("--ce-accent-rgb").trim() || "124 147 232";
    const accent = (alpha: number) => "rgba(" + accentRgb.trim().split(/\s+/).join(", ") + ", " + alpha + ")";
    const dpr = window.devicePixelRatio || 1;
    const cssWidth = canvas.clientWidth || 560;
    const cssHeight = 120;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    const pad = (rangeEnd - rangeStart) * 0.1;
    const t0 = rangeStart - pad;
    const t1 = rangeEnd + pad;
    const xOf = (time: number) => ((time - t0) / (t1 - t0)) * cssWidth;
    const before = buildSvMap(timingPoints, {endMs: endMs ?? rangeEnd});
    const after = buildSvMap(result, {endMs: endMs ?? rangeEnd});
    const SAMPLES = 220;
    const rateAt = (map: SvMap, i: number) => effectiveRateAt(map, t0 + ((t1 - t0) * i) / SAMPLES);
    let lo = 1;
    let hi = 1;
    for (let i = 0; i <= SAMPLES; i++) {
      for (const v of [rateAt(before, i), rateAt(after, i)]) {
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    lo = Math.max(MIN_SV, lo / 1.35);
    hi = Math.min(100, hi * 1.35);
    const lgLo = Math.log10(lo);
    const lgHi = Math.log10(hi);
    const span = Math.max(0.15, lgHi - lgLo);
    const yOf = (v: number) => cssHeight - 6 - ((Math.log10(Math.max(MIN_SV, Math.min(100, v))) - lgLo) / span) * (cssHeight - 12);
    for (const v of [0.25, 0.5, 1, 2, 4, 8]) {
      if (v < lo || v > hi) continue;
      const y = yOf(v);
      ctx.strokeStyle = v === 1 ? "rgba(148,163,184,0.4)" : "rgba(148,163,184,0.15)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(cssWidth, y);
      ctx.stroke();
      ctx.fillStyle = "rgba(148,163,184,0.6)";
      ctx.font = "9px " + FONT_STACK;
      ctx.fillText(v + "×", 4, y - 2);
    }
    ctx.strokeStyle = accent(0.45);
    ctx.setLineDash([4, 3]);
    for (const time of [rangeStart, rangeEnd]) {
      ctx.beginPath();
      ctx.moveTo(xOf(time), 0);
      ctx.lineTo(xOf(time), cssHeight);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    const drawCurve = (map: SvMap, style: string, width: number) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      ctx.beginPath();
      let prevY: number | null = null;
      for (let i = 0; i <= SAMPLES; i++) {
        const time = t0 + ((t1 - t0) * i) / SAMPLES;
        const y = yOf(effectiveRateAt(map, time));
        const x = xOf(time);
        if (prevY === null) ctx.moveTo(x, y);
        else { ctx.lineTo(x, prevY); ctx.lineTo(x, y); }
        prevY = y;
      }
      ctx.stroke();
    };
    drawCurve(before, "rgba(148,163,184,0.55)", 1);
    drawCurve(after, accent(0.95), 1.5);
  }, [open, rangeValid, rangeStart, rangeEnd, endMs, timingPoints, result]);

  const apply = () => {
    if (!rangeValid || readOnly) return;
    onTimingPoints(result);
    setApplied(true);
  };

  const bookmarkOptions = useMemo(() => sortedBookmarks(bookmarks).map((ms) => ({ ms, label: bookmarkLabel(bookmarkLabels, ms) })), [bookmarks, bookmarkLabels]);
  const rangeSpan = Math.max(1, rangeEnd - rangeStart);
  const safeKf = Math.min(Math.max(0, selectedKf), keyframes.length - 1);
  const selectedValue = keyframes[safeKf] ?? keyframes[0];
  const isEdgeKf = safeKf === 0 || safeKf === keyframes.length - 1;

  const patchSelectedKf = (patch: Partial<SvKeyframe>) => {
    setKeyframes((kfs) => clampCurveHandles(kfs.map((kf, i) => (i === safeKf ? { ...kf, ...patch } : kf))));
    setApplied(false);
  };

  const matchedPreset = useMemo(() => {
    if (keyframes.length !== 2) return null;
    const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
    const [a, b] = keyframes;
    const dy = b.sv - a.sv;
    if (Math.abs(dy) < 1e-6) return null;
    return SV_EASINGS.find((id) => {
      const h = EASING_HANDLES[id];
      return near(h.x1, a.out.x) && near(h.y1 * dy, a.out.y) && near(h.x2 - 1, b.in.x) && near((h.y2 - 1) * dy, b.in.y);
    }) ?? null;
  }, [keyframes]);

  const timeHint = (ms: number) => {
    const hit = bookmarkOptions.find((b) => Math.round(b.ms) === Math.round(ms));
    return hit?.label ? formatTime(ms) + " · " + hit.label : formatTime(ms);
  };

  const bookmarkPicker = (onPick: (ms: number) => void, aria: string) =>
    bookmarkOptions.length > 0 ? (
      <Menu
        className="!h-8 shrink-0 ce-tool-field !px-2 ring-1 ring-inset ring-white/[0.08]"
        title={t("sv.fromBookmark")}
        label={<span aria-label={aria}><BookmarkIcon className="block h-5 w-5 text-slate-300" /></span>}
        items={bookmarkOptions.map(({ ms, label }) => ({ label: formatTime(ms) + (label ? " · " + label : ""), onClick: () => { onPick(Math.round(ms)); setApplied(false); } }))}
      />
    ) : null;

  const svField = (label: string, value: number, onChange: (v: number) => void) => (
    <Field stack label={label}>
      <NumberInput min={MIN_SV} max={MAX_SV} step={0.1} value={value} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(v); setApplied(false); }} />
    </Field>
  );

  const rangeField = (label: string, value: number, onChange: (ms: number) => void, which: "from" | "to") => (
    <Field stack label={label} hint={timeHint(Math.max(value, 0))}>
      <div className="flex gap-2">
        <NumberInput min={0} step={1} value={Number(value.toFixed(3))} className="min-w-0 flex-1" onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(Math.round(v)); setApplied(false); }} />
        <Button className="shrink-0" title={t("timing.setToPlayhead")} onClick={() => { onChange(Math.max(0, Math.round(getCurrentTime()))); setApplied(false); }}>⌖</Button>
        {bookmarkPicker(onChange, which === "from" ? t("sv.fromBookmarkFrom") : t("sv.fromBookmarkTo"))}
      </div>
    </Field>
  );

  return (
    <Modal
      open={open} onClose={onClose} title={t("sv.title")} inline={inline} inlineFooter
      width="max-w-2xl" height="h-[38rem]" bodyClassName="px-4 py-4 [scrollbar-gutter:stable] sm:px-5"
      footer={
        <>
          <span className="mr-auto self-center text-[11px] text-slate-500">
            {tab === "remove" ? t("sv.removes", { count: replacedCount }) : t("sv.replaces", { count: replacedCount, added: addedCount })}
            {applied && <span className="ml-2 text-emerald-300">{t("timing.applied")} ✓</span>}
          </span>
          <Button variant="accent" disabled={!rangeValid || !!readOnly} onClick={apply}>{tab === "remove" ? t("sv.removeSv") : t("sv.applySv")}</Button>
        </>
      }
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="-mx-1 min-w-0 overflow-x-auto px-1">
          <SegmentedControl className="w-full" value={tab} onChange={(next) => { setTab(next); setApplied(false); }} options={TABS.map((entry) => ({ value: entry.value, label: t(entry.label) }))} />
        </div>

        <section className={CARD}>
          <div className="flex items-center gap-1.5">
            <span className={LABEL}>{t("sv.range")}</span>
            <InfoTip content={t("sv.rangeInfo")} />
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(15rem, 1fr))" }}>
            {rangeField(t("sv.fromMs"), rangeStart, setRangeStart, "from")}
            {rangeField(t("sv.toMs"), rangeEnd, setRangeEnd, "to")}
          </div>
          {selectionRange && selectionRange.count >= 2 && (
            <button
              type="button"
              className="mt-3 text-[11px] text-accent transition-colors duration-[var(--ce-motion-quick)] hover:underline"
              onClick={() => { setRangeStart(Math.round(selectionRange.start)); setRangeEnd(Math.round(Math.max(selectionRange.end, selectionRange.start + 1))); setApplied(false); }}
            >
              {t("sv.useSelection", { notes: t("diffModal.notes", { count: selectionRange.count }), start: formatTime(selectionRange.start), end: formatTime(selectionRange.end) })}
            </button>
          )}
          {!rangeValid && <p className="mt-3 text-[11px] text-rose-300">{t("sv.rangeInvalid")}</p>}
        </section>

        <section className={CARD}>
          <div className="flex items-center gap-1.5">
            <span className={LABEL}>{t(TABS.find((entry) => entry.value === tab)?.label ?? "sv.tabConstant")}</span>
            <InfoTip content={<><p className="m-0">{t("sv.previewInfo1")}</p><p className="mt-2">{t("sv.previewInfo2")}</p></>} />
          </div>
          <p className="mt-1 text-[11px] leading-snug text-slate-500">{t(TAB_HELP[tab])}</p>

          <div className="mt-3 flex flex-col gap-3">
            {tab === "constant" && (
              <div className="grid gap-3 sm:grid-cols-2">
                {svField("SV ×", sv, setSv)}
                <Field stack label={t("nav.presets")}><SvPresets value={sv} onPick={(value) => { setSv(value); setApplied(false); }} /></Field>
              </div>
            )}

            {tab === "curve" && (
              <>
                <CurveEditor keyframes={keyframes} onChange={(kfs) => { setKeyframes(kfs); setApplied(false); }} selected={safeKf} onSelect={setSelectedKf} disabled={!!readOnly} />
                <div className="grid gap-3 sm:grid-cols-[1fr,1fr,auto] sm:items-end">
                  <Field stack label={t("sv.kfTime")}>
                    <NumberInput
                      min={rangeStart} max={rangeEnd} step={1} disabled={isEdgeKf} value={Math.round(rangeStart + selectedValue.x * rangeSpan)}
                      onChange={(e) => { const ms = Number(e.target.value); if (!Number.isFinite(ms) || rangeSpan <= 0) return; patchSelectedKf({ x: (ms - rangeStart) / rangeSpan }); }}
                    />
                  </Field>
                  <Field stack label={t("sv.kfSv")}>
                    <PrecisionNumberInput min={MIN_SV} max={MAX_SV} step={0.1} value={selectedValue.sv} onValueChange={(value) => patchSelectedKf({ sv: clampSv(value) })} />
                  </Field>
                  <Button
                    variant="danger" disabled={isEdgeKf || !!readOnly} title={isEdgeKf ? t("sv.kfEdge") : t("sv.kfRemove")}
                    onClick={() => { setKeyframes((kfs) => kfs.filter((_, i) => i !== safeKf)); setSelectedKf(Math.max(0, safeKf - 1)); setApplied(false); }}
                  >{t("common.remove")}</Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field stack label={t("sv.shape")} hint={t("sv.shapeHint")}>
                    <Dropdown
                      aria-label={t("sv.shape")} value={matchedPreset ?? ""}
                      options={[
                        ...(matchedPreset ? [] : [{ value: "" as SvEasing | "", label: t("sv.customCurve") }]),
                        ...SV_EASINGS.map((id) => ({ value: id as SvEasing | "", label: easingLabel(id, t) })),
                      ]}
                      onChange={(preset) => {
                        if (!preset) return;
                        setKeyframes((kfs) => defaultSvCurve(kfs[0].sv, kfs[kfs.length - 1].sv, EASING_HANDLES[preset]));
                        setSelectedKf(0);
                        setApplied(false);
                      }}
                    />
                  </Field>
                  <Field stack label={t("sv.spacing")}>
                    <SegmentedControl className="w-full" size="sm" value={String(density)} onChange={(value) => { setDensity(Number(value)); setApplied(false); }} options={DENSITIES.map((d) => ({ value: String(d), label: "1/" + d }))} />
                  </Field>
                </div>
              </>
            )}

            {tab === "stutter" && (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  {svField(t("sv.peakSv"), peakSv, setPeakSv)}
                  <Field stack label={t("sv.peakLength")}>
                    <NumberInput min={5} max={95} step={5} value={peakPercent} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) setPeakPercent(Math.max(5, Math.min(95, v))); setApplied(false); }} />
                  </Field>
                  <Field stack label={t("sv.cycle")}>
                    <NumberInput min={0.25} max={8} step={0.25} value={cycleBeats} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v > 0) setCycleBeats(v); setApplied(false); }} />
                  </Field>
                </div>
                <p className="text-[11px] leading-snug text-slate-500">
                  {t("sv.cycleSummary", { peak: peakSv, percent: peakPercent, low: stutterLow.toFixed(2) })}
                  {stutterDrifts && <span className="text-amber-300"> {t("sv.drift")}</span>}
                </p>
              </>
            )}

            {tab === "normalize" && (
              <Surface className="rounded-lg p-3"><p className="text-xs leading-snug text-slate-300">{t("sv.normalizeNote")}</p></Surface>
            )}

            {tab !== "remove" && (
              <label className="flex items-center justify-between gap-3 border-t border-white/[0.06] pt-3 text-sm text-slate-200">
                {t("sv.restore")}
                <Toggle checked={restoreAtEnd} onChange={(v) => { setRestoreAtEnd(v); setApplied(false); }} aria-label={t("sv.restore")} />
              </label>
            )}
          </div>
        </section>

        <section className="min-w-0 rounded-lg bg-ink-950 p-3 ring-1 ring-inset ring-white/[0.06]">
          <canvas ref={canvasRef} className="block h-[120px] w-full" />
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-2xs text-slate-500">
            <span className="inline-flex items-center gap-1"><span className="inline-block h-0.5 w-4 bg-slate-400/60" />{t("sv.current")}</span>
            <span className="inline-flex items-center gap-1"><span className="inline-block h-0.5 w-4 bg-accent" />{t("sv.afterApply")}</span>
            <span className="ml-auto text-slate-600">{t("sv.scrollWithBpm")}</span>
          </div>
        </section>
      </div>
    </Modal>
  );
}
