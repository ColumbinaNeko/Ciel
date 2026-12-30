import { composing } from "../../shared/keyboardScope";
import { shortcutOverlayIsOpen } from "../hooks/useDialog";
/** 时间点编辑面板：偏移、预览点、红/绿线表格与行内编辑，以及敲击测速。
 *  由 TimingView 内嵌在左侧卡片里；数据由 EditorShell 注入，修改只留在内存。 */
import { memo, useEffect, useRef, useState } from "react";
import { CloseIcon } from "../components/ui/Icons";
import { clampSv, type TimingPoint } from "../types";
import { useTapTempo } from "../hooks/useTapTempo";
import { useMetronome } from "../hooks/useMetronome";
import { formatTime, sortedPoints } from "../lib/timing";
import { activeTimingStateAt, makeGreenPoint, makeRedPoint, svToBeatLength } from "../lib/timingEdit";
import { Modal } from "../components/ui/Modal";
import { Button, Chip, DraftNumberInput, Field, NumberInput, PrecisionNumberInput, SegmentedControl, Surface, Toggle } from "../components/ui/Controls";
import { formatUiNumber } from "../lib/formatUiNumber";
import { SvPresets } from "../components/ui/SvPresets";
import { InfoTip } from "../components/ui/Tooltip";
import { WaveformComparison } from "./WaveformComparison";
import { useT } from "../state/index";

export type TimingModalProps = {
  open: boolean;
  inline?: boolean;
  /** true：不显示页签，左列时间点 + 右列 BPM 测量同时展开（时序工作台布局）。 */
  split?: boolean;
  onClose: () => void;
  timingPoints: TimingPoint[];
  onTimingPoints: (points: TimingPoint[]) => void;
  isPlaying: boolean;
  getCurrentTime: () => number;
  onToggle: () => void;
  /** 试听点；-1 表示未设置。 */
  previewTime?: number;
  onPreviewTime?: (ms: number) => void;
  onShiftMarkers?: (deltaMs: number) => void;
  moveNotes?: boolean;
  onMoveNotes?: (value: boolean) => void;
  metronomeVolume?: number;
  /** 当前音频（useWaveform 解码出的 AudioBuffer），供下方「波形校对」画每拍峰值。 */
  audioBuffer?: AudioBuffer | null;
  /** 谱面时间 → 音频时间倍率（Rate 难度：音频以 rate 播放）。 */
  timeScale?: number;
  /**
   * 桌面端「检测 BPM」：对当前音频（已按难度 rate 换算）估一个整首单一 BPM / offset。
   * 传了 bpm 时按这个已知 BPM 原样只算 offset（不重新估 BPM）。
   * 读的是音频本身，只给建议；用户点「应用检测结果」才会写红线。Web 传 undefined → 检测禁用。
   */
  onDetectBpm?: (bpm?: number) => Promise<{ bpm: number; offsetMs: number }>;
  /** 音频或 rate 变化时重置检测结果（同一音频同一 rate 内保留）。 */
  detectKey?: string;
};

const NUDGES = [-10, -5, -1, 1, 5, 10] as const;
const TAP_MIN = 3;
const CARD = "border-t border-white/[0.08] pt-4 first:border-t-0 first:pt-0";
const LABEL = "text-xs font-semibold text-slate-200";
type Pane = "points" | "bpm";

export const TimingModal = memo(function TimingModal({
  open, inline, split = false, onClose, timingPoints, onTimingPoints, isPlaying, getCurrentTime, onToggle,
  previewTime = -1, onPreviewTime, onShiftMarkers, moveNotes = false, onMoveNotes, metronomeVolume = 1,
  audioBuffer = null, timeScale = 1, onDetectBpm, detectKey = "",
}: TimingModalProps) {
  const t = useT();
  const { tap, reset, bpm, offset, count } = useTapTempo(getCurrentTime);
  const [pane, setPane] = useState<Pane>("points");
  const [metronomeOn, setMetronomeOn] = useState(true);
  const [tapApplied, setTapApplied] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [detected, setDetected] = useState<{ bpm: number; offsetMs: number } | null>(null);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [detectApplied, setDetectApplied] = useState(false);
  const detectSeqRef = useRef(0);
  const [detectBpmText, setDetectBpmText] = useState("");
  const detectBpmValue = Number(detectBpmText);
  const detectBpmValid = detectBpmText.trim() !== "" && Number.isFinite(detectBpmValue) && detectBpmValue >= 1 && detectBpmValue <= 1000;
  const [pointTab, setPointTab] = useState<"red" | "green">("red");
  const [pointPage, setPointPage] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectedShift, setSelectedShift] = useState(0);
  const [markerShift, setMarkerShift] = useState(0);
  const [beat, setBeat] = useState<{ index: number; meter: number } | null>(null);

  useMetronome(getCurrentTime, isPlaying, timingPoints, open && metronomeOn, ({ beat: b, meter }) => {
    setBeat({ index: ((b % meter) + meter) % meter, meter });
  }, metronomeVolume);

  useEffect(() => { if (!isPlaying || !metronomeOn) setBeat(null); }, [isPlaying, metronomeOn]);

  // 内嵌页的播放由编辑器统一处理，单独弹窗才接管空格。
  const toggleRef = useRef(onToggle);
  toggleRef.current = onToggle;
  const tapRef = useRef(tap);
  tapRef.current = tap;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.defaultPrevented || composing(e) || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (inline && shortcutOverlayIsOpen()) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const typing = tag === "TEXTAREA" || tag === "SELECT" || !!target?.isContentEditable || (tag === "INPUT" && (target as HTMLInputElement).type !== "range");
      if (typing) return;
      if (!inline && (e.code === "Space" || e.key === " ")) {
        if (tag === "BUTTON" || target?.getAttribute("role") === "button") return;
        e.preventDefault();
        if (tag !== "BODY" && target) target.blur();
        toggleRef.current();
        return;
      }
      if (e.key === "t" || e.key === "T") {
        if (tag === "INPUT" || target?.getAttribute("role") === "button") return;
        e.preventDefault();
        tapRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, inline]);

  const points = sortedPoints(timingPoints);
  const reds = points.filter((p) => p.uninherited);
  const visible = points.filter((p) => (pointTab === "red" ? p.uninherited : !p.uninherited));
  const POINT_PAGE_SIZE = 5;
  const pointPageCount = Math.max(1, Math.ceil(visible.length / POINT_PAGE_SIZE));
  const pointPageSafe = Math.min(pointPage, pointPageCount - 1);
  const pagedVisible = visible.slice(pointPageSafe * POINT_PAGE_SIZE, (pointPageSafe + 1) * POINT_PAGE_SIZE);
  useEffect(() => { setPointPage(0); }, [pointTab, visible.length]);
  const firstRed = reds[0] ?? null;
  const meter = Math.max(1, Math.round(beat?.meter ?? firstRed?.meter ?? 4));

  const update = (id: string, patch: Partial<TimingPoint>) => onTimingPoints(timingPoints.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const remove = (id: string) => {
    const p = timingPoints.find((x) => x.id === id);
    if (p?.uninherited && reds.length <= 1) return;
    onTimingPoints(timingPoints.filter((x) => x.id !== id));
  };
  const addRed = () => {
    const at = Math.round(getCurrentTime());
    const base = [...reds].reverse().find((p) => p.time <= at) ?? firstRed;
    onTimingPoints([...timingPoints, makeRedPoint(at, base?.bpm ?? 120, { meter: base?.meter ?? 4, ...activeTimingStateAt(at, timingPoints) })]);
    setPointTab("red");
  };
  const addGreen = () => {
    const at = Math.round(getCurrentTime());
    const prev = [...points].reverse().find((p) => !p.uninherited && p.time <= at);
    onTimingPoints([...timingPoints, makeGreenPoint(at, prev?.sv ?? 1, activeTimingStateAt(at, timingPoints))]);
    setPointTab("green");
  };
  const duplicate = (id: string) => {
    const p = timingPoints.find((x) => x.id === id);
    if (p) onTimingPoints([...timingPoints, { ...p, id: p.id + "_copy_" + Date.now().toString(36), time: Math.round(getCurrentTime()) }]);
  };
  const toggleSelect = (id: string) => setSelectedIds((set) => { const next = new Set(set); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const shiftSelected = (delta: number) => {
    if (!delta || selectedIds.size === 0) return;
    onTimingPoints(timingPoints.map((p) => (selectedIds.has(p.id) ? { ...p, time: p.time + delta } : p)));
  };
  const setOffset = () => { if (firstRed) update(firstRed.id, { time: Math.round(getCurrentTime()) }); };
  const nudgeOffset = (delta: number) => { if (firstRed) update(firstRed.id, { time: Math.round(firstRed.time + delta) }); };
  const applyTap = (targetBpm: number, targetOffset: number) => {
    const time = Math.round(targetOffset);
    const target = [...reds].reverse().find((p) => p.time <= time) ?? firstRed;
    if (target) update(target.id, { bpm: targetBpm, time });
  };
  const applyRef = useRef(applyTap);
  applyRef.current = applyTap;

  useEffect(() => {
    if (tapApplied || bpm === null || offset === null || count < TAP_MIN) return;
    const timer = window.setTimeout(() => { applyRef.current(bpm, offset); setTapApplied(true); }, 500);
    return () => window.clearTimeout(timer);
  }, [bpm, offset, count, timingPoints, tapApplied]);

  // 只估整首单一 BPM：换音频/换 rate 后旧的检测结果作废。
  useEffect(() => {
    detectSeqRef.current += 1;
    setDetecting(false);
    setDetected(null);
    setDetectError(null);
    setDetectApplied(false);
  }, [detectKey]);

  const runDetect = async (bpmOnly?: number) => {
    if (!onDetectBpm || detecting) return;
    const seq = ++detectSeqRef.current;
    setDetecting(true);
    setDetected(null);
    setDetectError(null);
    setDetectApplied(false);
    try {
      const result = await onDetectBpm(bpmOnly);
      if (seq === detectSeqRef.current) setDetected(result);
    } catch (error) {
      if (seq === detectSeqRef.current) setDetectError(error instanceof Error ? error.message : String(error));
    } finally {
      if (seq === detectSeqRef.current) setDetecting(false);
    }
  };
  const applyDetection = () => {
    if (!detected) return;
    applyTap(Math.round(detected.bpm * 1000) / 1000, detected.offsetMs);
    setDetectApplied(true);
  };

  const pointsFooter = (
    <>
      <Button variant="secondary" onClick={addRed}>{t("timing.addUninherited")}</Button>
      <Button variant="accent" onClick={addGreen}>{t("timing.addInherited")}</Button>
    </>
  );
  const footer = pane === "points" ? pointsFooter : undefined;

  const pointsPanel = (
    <>
            <section className={CARD}>
              <div className="flex items-baseline justify-between gap-3">
                <span className={LABEL}>{t("timing.offset")}</span>
                <span className="font-mono text-xs text-slate-300">{firstRed ? firstRed.time + " ms · " + formatTime(firstRed.time) : "-"}</span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button onClick={setOffset} variant="secondary">{t("timing.setToPlayhead")}</Button>
                <Nudges onNudge={nudgeOffset} />
              </div>
              {onMoveNotes && (
                <div className="mt-3 flex items-center gap-2 text-xs text-slate-300">
                  <label className="flex items-center gap-2">
                    <Toggle size="sm" checked={moveNotes} onChange={onMoveNotes} aria-label={t("settings.moveNotesWithTiming")} />
                    {t("settings.moveNotesWithTiming")}
                  </label>
                  <InfoTip content={t("settings.moveNotesWithTimingHint")} />
                </div>
              )}
              {onShiftMarkers && (
                <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-white/[0.08] pt-4">
                  <Field stack label={t("timing.shiftEverything")}>
                    <NumberInput value={markerShift} step={1} onChange={(e) => setMarkerShift(Number(e.target.value) || 0)} className="w-28" />
                  </Field>
                  <Button variant="secondary" disabled={!markerShift} onClick={() => { onShiftMarkers(markerShift); setMarkerShift(0); }}>
                    {moveNotes ? t("timing.shiftAllWithNotes") : t("timing.shiftAll")}
                  </Button>
                </div>
              )}
            </section>

            {onPreviewTime && (
              <section className={CARD}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className={LABEL}><span className="text-slate-500">◆</span> {t("timing.previewPoint")}</span>
                  <span className="font-mono text-xs text-slate-300">{previewTime >= 0 ? Math.round(previewTime) + " ms · " + formatTime(previewTime) : t("timing.notSet")}</span>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button variant="secondary" onClick={() => onPreviewTime(getCurrentTime())}>{t("timing.setPreview")}</Button>
                  <Button variant="secondary" disabled={previewTime < 0} onClick={() => onPreviewTime(-1)}>{t("timing.clear")}</Button>
                </div>
              </section>
            )}

            <SegmentedControl size="sm" value={pointTab} onChange={(kind) => { setPointTab(kind); setExpandedId(null); }} options={[
              { value: "red", label: t("timing.uninheritedTab", { count: reds.length }) },
              { value: "green", label: t("timing.inheritedTab", { count: points.length - reds.length }) },
            ]} />

            {selectedIds.size > 0 && (
              <div className="flex flex-wrap items-center gap-2 rounded-md bg-white/[0.04] px-3 py-2 text-xs text-slate-300 ring-1 ring-inset ring-white/[0.08]">
                <span className="font-medium">{t("editor.selected", { count: selectedIds.size })}</span>
                <Nudges onNudge={shiftSelected} />
                <NumberInput value={selectedShift} step={1} onChange={(e) => setSelectedShift(Number(e.target.value) || 0)} className="w-20" aria-label={t("timing.selectedShiftLabel")} />
                <Button size="sm" variant="secondary" onClick={() => { shiftSelected(selectedShift); setSelectedShift(0); }}>{t("timing.shift")}</Button>
                <button type="button" onClick={() => setSelectedIds(new Set())} className="ml-auto text-xs text-slate-500 transition-colors duration-[var(--ce-motion-quick)] hover:text-slate-300">{t("timing.clear")}</button>
              </div>
            )}

            {visible.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-slate-500">{pointTab === "red" ? t("timing.noUninherited") : t("timing.noInherited")}</p>
            ) : (
              <Surface className="timing-point-list divide-y divide-white/[0.08] overflow-hidden rounded-xl bg-white/[0.04]">
                {pagedVisible.map((p, i) => (
                  <PointRow
                    key={p.id}
                    point={p}
                    index={pointPageSafe * POINT_PAGE_SIZE + i + 1}
                    expanded={expandedId === p.id}
                    selected={selectedIds.has(p.id)}
                    onExpand={() => setExpandedId((id) => (id === p.id ? null : p.id))}
                    onSelect={() => toggleSelect(p.id)}
                    canDelete={!(p.uninherited && reds.length <= 1)}
                    onUpdate={(patch) => update(p.id, patch)}
                    onDelete={() => remove(p.id)}
                    onDuplicate={() => duplicate(p.id)}
                    onMove={() => update(p.id, { time: Math.round(getCurrentTime()) })}
                  />
                ))}
              </Surface>
            )}
            {visible.length > POINT_PAGE_SIZE && (
              <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-slate-400">
                <span className="font-mono">{pointPageSafe * POINT_PAGE_SIZE + 1}–{Math.min(visible.length, (pointPageSafe + 1) * POINT_PAGE_SIZE)} / {visible.length}</span>
                <div className="flex items-center gap-1.5">
                  <button type="button" disabled={pointPageSafe <= 0} onClick={() => setPointPage(pointPageSafe - 1)} aria-label="上一页" className="grid h-6 w-6 place-items-center rounded-md border border-white/10 text-slate-300 transition-colors hover:bg-white/[0.06] disabled:opacity-30">‹</button>
                  <span className="font-mono text-slate-400">{pointPageSafe + 1} / {pointPageCount}</span>
                  <button type="button" disabled={pointPageSafe >= pointPageCount - 1} onClick={() => setPointPage(pointPageSafe + 1)} aria-label="下一页" className="grid h-6 w-6 place-items-center rounded-md border border-white/10 text-slate-300 transition-colors hover:bg-white/[0.06] disabled:opacity-30">›</button>
                </div>
              </div>
            )}
    </>
  );
  const bpmPanel = (
    <>
            <section className={CARD}>
              <div className="flex items-center gap-1.5">
                <span className={LABEL}>{t("timing.tapTitle")}</span>
                <InfoTip content={<><p className="m-0">{t("timing.tapHint1")}</p><p className="mt-2">{t("timing.tapHint2")}</p></>} />
              </div>
              <div className="mt-2.5 flex items-center gap-3">
                <Button variant="accent" onClick={tap} className="relative grid h-16 w-16 shrink-0 select-none place-items-center rounded-full p-0 text-xs font-semibold">
                  {count > 0 && <span key={count} className="tap-ring pointer-events-none absolute inset-0 rounded-full border-2 border-white/40" />}
                  {t("timing.tap")}
                </Button>
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-2xl leading-none text-slate-100">{bpm !== null ? bpm.toFixed(2) : "-"}<span className="ml-1.5 text-sm text-slate-500">BPM</span></div>
                  <div className="mt-1 text-xs text-slate-500">
                    {t("timing.tapCount", { count })}
                    {offset !== null && <> · {t("timing.offsetApprox", { ms: Math.round(offset) })}</>}
                    {count > 0 && count < TAP_MIN && <> · {t("timing.moreToLock", { count: TAP_MIN - count })}</>}
                  </div>
                  {tapApplied && <div className="mt-1 text-xs font-medium text-emerald-400">✓ {t("timing.appliedToTiming")}</div>}
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Button size="sm" variant="secondary" onClick={() => { reset(); setTapApplied(false); }} disabled={count === 0}>{t("common.reset")}</Button>
                    <Button size="sm" variant="secondary" onClick={() => { if (bpm !== null && offset !== null) { applyTap(bpm, offset); setTapApplied(true); } }} disabled={bpm === null}>{t("timing.applyNow")}</Button>
                  </div>
                </div>
              </div>
            </section>

            <section className={CARD}>
              <div className="flex items-center gap-1.5">
                <span className={LABEL}>{t("timing.detectTitle")}</span>
                <InfoTip content={<><p className="m-0">{t("timing.detectInfo")}</p><p className="mt-2">{t("timing.detectHint")}</p></>} />
              </div>
              {onDetectBpm ? (
                <>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="secondary" onClick={() => { void runDetect(); }} disabled={detecting}>{detecting ? t("timing.detecting") : t("timing.detectBpm")}</Button>
                    {detected && !detectApplied && <Button size="sm" variant="accent" onClick={applyDetection}>{t("timing.detectApply")}</Button>}
                    <NumberInput type="number" min={1} max={1000} step={0.001} value={detectBpmText} onChange={(e) => setDetectBpmText(e.target.value)} placeholder={t("timing.detectKnownBpm")} aria-label={t("timing.detectKnownBpm")} className="w-28" />
                    <Button size="sm" variant="secondary" onClick={() => { void runDetect(detectBpmValue); }} disabled={detecting || !detectBpmValid}>{t("timing.detectOffsetOnly")}</Button>
                  </div>
                  {detectError && <p className="mt-2 break-words text-[11px] text-rose-300">{t("timing.detectFailed")} {detectError}</p>}
                  {detected && (
                    <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 font-mono text-base text-slate-100">
                      <span>{detected.bpm.toFixed(3)} <span className="font-sans text-xs text-slate-500">BPM</span></span>
                      <span className="text-sm text-slate-300">Offset ≈ {Math.round(detected.offsetMs)} ms</span>
                      {detectApplied && <span className="font-sans text-xs font-medium text-emerald-400">✓ {t("timing.appliedToTiming")}</span>}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <p className="mt-1 text-xs leading-snug text-slate-400">{t("timing.detectUnavailable")}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <Button variant="secondary" disabled title={t("timing.detectUnavailable")}>{t("timing.detectBpm")}</Button>
                  </div>
                </>
              )}
            </section>

            <section className={CARD + " flex min-h-0 flex-1 flex-col"}>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className={LABEL}>{t("waveCompare.title")}</span>
                <InfoTip content={t("waveCompare.info")} />
              </div>
              <div className="mt-2 min-h-0 flex-1">
                <WaveformComparison audioBuffer={audioBuffer} timeScale={timeScale} timingPoints={timingPoints} getCurrentTime={getCurrentTime} playing={isPlaying} />
              </div>
            </section>
    </>
  );

  return (
    <Modal open={open} onClose={onClose} inline={inline} inlineFooter bodyScroll={!split} title={t("nav.timing")} footer={split ? undefined : footer} bodyClassName={split ? "p-3" : "p-4"}>
      {split ? (
        <div className="timing-split">
          <div className="timing-split-col flex min-w-0 flex-col gap-4">
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] pb-2.5">
              <div className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-accent"></span>
                <span className="text-[15px] font-semibold text-slate-50">{t("timing.columnPoints")}</span>
              </div>
            </div>
            {pointsPanel}
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.08] pt-4" style={{ marginTop: "auto" }}>{pointsFooter}</div>
          </div>
          <div className="timing-split-col timing-split-col-b flex min-w-0 flex-col gap-3">
            <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] pb-2.5">
              <div className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-accent"></span>
                <span className="text-[15px] font-semibold text-slate-50">{t("timing.columnBpm")}</span>
              </div>
            </div>
            {bpmPanel}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <SegmentedControl variant="tabs" value={pane} onChange={setPane} options={[
            { value: "points", label: t("timing.pointsTab", { count: points.length }) },
            { value: "bpm", label: t("timing.findBpm") },
          ]} />
          {pane === "points" ? pointsPanel : bpmPanel}
        </div>
      )}
    </Modal>
  );
});

function Nudges({ onNudge }: { onNudge: (delta: number) => void }) {
  return (
    <div className="flex gap-px overflow-hidden rounded-md ce-tool-field p-0.5 ring-1 ring-inset ring-white/[0.08]">
      {NUDGES.map((delta) => (
        <button key={delta} type="button" onClick={() => onNudge(delta)} className="h-6 rounded px-2 font-mono text-[11px] font-medium tabular-nums text-slate-300 transition-colors duration-[var(--ce-motion-quick)] hover:bg-white/[0.06] hover:text-slate-50">
          {delta > 0 ? "+" + delta : delta}
        </button>
      ))}
    </div>
  );
}

function PointRow({ point: p, index, expanded, selected, onExpand, onSelect, canDelete, onUpdate, onDelete, onDuplicate, onMove }: {
  point: TimingPoint;
  index: number;
  expanded: boolean;
  selected: boolean;
  onExpand: () => void;
  onSelect: () => void;
  canDelete: boolean;
  onUpdate: (patch: Partial<TimingPoint>) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onMove: () => void;
}) {
  const t = useT();
  const red = p.uninherited;
  return (
    <div className={"overflow-hidden transition-colors duration-[var(--ce-motion-quick)] " + (selected ? "bg-white/[0.06]" : "hover:bg-white/[0.05]")}>
      <div
        className="flex cursor-pointer select-none items-center gap-2.5 px-3 py-2"
        onClick={(event) => { if ((event.target as HTMLElement).closest("button, input, label")) return; onSelect(); }}
      >
        <input type="checkbox" checked={selected} onChange={onSelect} aria-label={t("timing.selectPoint", { index })} className="h-3.5 w-3.5 accent-accent" />
        <span aria-hidden className={"h-6 w-1 shrink-0 rounded-full " + (red ? "bg-rose-400" : "bg-emerald-400")} />
        <span className="w-20 shrink-0 font-mono text-xs text-slate-200">{formatTime(p.time)}</span>
        <span className="shrink-0 text-xs font-medium text-slate-200">{red ? formatUiNumber(p.bpm) + " BPM · " + p.meter + "/4" : formatUiNumber(p.sv) + "× SV"}</span>
        <span className="text-2xs tabular-nums text-slate-500">{t("timing.volShort", { volume: p.volume })}</span>
        {p.kiai && <span className="rounded-sm bg-white/[0.06] px-1 py-px text-[10px] font-semibold text-amber-200">Kiai</span>}
        <button type="button" onClick={onExpand} aria-expanded={expanded} className="ml-auto shrink-0 rounded-md px-2 py-1 text-[10px] text-slate-400 transition-colors duration-[var(--ce-motion-quick)] hover:bg-white/[0.06] hover:text-slate-200">
          {expanded ? t("common.close") : t("common.edit")}
        </button>
      </div>
      {expanded && (
        <div className="flex flex-col gap-3 border-t border-white/[0.08] ce-tool-field px-3 py-3">
          <div className="flex flex-wrap items-end gap-2">
            <Field stack label={t("timing.timeMs")}>
              <DraftNumberInput value={p.time} step={0.001} onValueChange={(v) => { if (v !== p.time) onUpdate({ time: v }); }} className="w-28" />
            </Field>
            {red ? (
              <>
                <Field stack label="BPM">
                  <PrecisionNumberInput value={p.bpm} step={0.01} min={1} onValueChange={(v) => { if (Number.isFinite(v) && v >= 1 && v !== p.bpm) onUpdate({ bpm: v }); }} className="w-24" />
                </Field>
                <Field stack label={t("timing.meter")}>
                  <DraftNumberInput value={p.meter} step={1} min={1} max={16} onValueChange={(raw) => { const v = Math.round(raw); if (v >= 1 && v <= 16 && v !== p.meter) onUpdate({ meter: v }); }} className="w-16" />
                </Field>
              </>
            ) : (
              <>
                <Field stack label="SV ×">
                  <PrecisionNumberInput value={p.sv} step={0.05} min={0.01} max={10} onValueChange={(v) => { if (Number.isFinite(v) && v > 0 && v !== p.sv) onUpdate({ sv: clampSv(v) }); }} className="w-20" />
                </Field>
                <Field stack label={t("nav.presets")}><SvPresets value={p.sv} onPick={(sv) => onUpdate({ sv })} /></Field>
              </>
            )}
            <Field stack label={t("settings.volume")}>
              <DraftNumberInput value={p.volume} step={1} min={0} max={100} onValueChange={(raw) => { const v = Math.round(raw); if (v >= 0 && v <= 100 && v !== p.volume) onUpdate({ volume: v }); }} className="w-16" />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-white/[0.08] pt-3">
            <span className="font-mono text-[10px] text-slate-500">{formatTime(p.time)}{!red && <> · {Math.round(svToBeatLength(p.sv) * 100) / 100}</>}</span>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
              <Toggle size="sm" checked={p.kiai} onChange={(v) => onUpdate({ kiai: v })} aria-label="Kiai" />Kiai
            </label>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
              <Toggle size="sm" checked={!!p.omitFirstBarline} onChange={(v) => onUpdate({ omitFirstBarline: v })} aria-label={t("timing.omitBarline")} />{t("timing.omitBarline")}
            </label>
            <div className="ml-auto flex items-center gap-1.5">
              <Button size="sm" variant="ghost" onClick={onMove}>{t("timing.moveHere")}</Button>
              <Button size="sm" variant="ghost" onClick={onDuplicate}>{t("common.duplicate")}</Button>
              <button type="button" onClick={onDelete} disabled={!canDelete} title={canDelete ? t("timing.deletePoint") : t("timing.cannotDeleteLast")} className="grid h-7 w-7 place-items-center rounded-md text-slate-400 transition-colors duration-[var(--ce-motion-quick)] hover:bg-white/[0.06] hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-30">
                <CloseIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
