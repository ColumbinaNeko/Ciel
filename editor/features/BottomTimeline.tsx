import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import type { ManiaNote, TimingPoint } from "../types/index";
import type { Waveform } from "../hooks/useWaveform";
import { waveformBucketAt } from "../../media/waveform";
import { BookmarkIcon, ChevronLeftIcon, ChevronRightIcon, CloseIcon } from "../components/ui/Icons";
import { reduceMotion, renderScale, usePerformanceMode } from "../state/performanceMode";
import type { AudioSeekSignal, AudioSeekTransition } from "../lib/audioSeek";
import { timelineDragStarted, timelineSeekTransition } from "../lib/timelineInput";
import { timelineKeyboardTarget } from "../lib/timelineKeys";
import { noteDensity } from "../lib/nps";
import { kiaiRanges } from "../lib/timing";
import { buildSvMap, hasSv } from "../lib/sv";
import { bookmarkLabel, type BookmarkLoopRange } from "../lib/bookmarks";
import { useT } from "../state/index";
import { accentRgbCss, accentSoftRgbCss } from "../lib/accentColor";
import { usePhoneViewport } from "../hooks/usePhoneViewport";

/* ------------------------------------------------------------------ */
/* Geometry and palette constants                                      */
/* ------------------------------------------------------------------ */

const FULL_HEIGHT = 96;
const WAVE_TOP = 34;
const WAVE_HEIGHT = FULL_HEIGHT - WAVE_TOP - 6;
const DENSITY_HEIGHT = WAVE_TOP - 6;
const DENSITY_BUCKETS = 240;
const REVEAL_LEAD_MS = 300;
const REVEAL_LENGTH_MS = 700;
const RESIZE_QUIET_MS = 90;
const PULSE_INTERVAL_MS = 60000 / 70;

const SLIM_HEIGHT = 42;
const SLIM_BASELINE = 32;
const SLIM_MARGIN = 10;

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 3;
const ZOOM_STEP = 0.1;

const RED_MARK = "#e0505f";
const AMBER_MARK = "#fbbf24";

type TrimHandle = "start" | "end" | "fadeIn" | "fadeOut" | null;

type Props = {
  waveform: Waveform | null;
  notes: ManiaNote[];
  timingPoints: TimingPoint[];
  previewTime: number;
  duration: number;
  /** Rate 难度的谱面时间倍率：谱面时间 × timeScale = 原始音频时间（波形桶按音频时间对齐）。 */
  timeScale?: number;
  getCurrentTime: () => number;
  getVisualCurrentTime: (frameNow?: number) => number;
  isVisualSeekActive: (frameNow?: number) => boolean;
  isPlaying: boolean;
  seekSignal: AudioSeekSignal;
  smoothScrolling: boolean;
  onSeek: (ms: number, transition?: AudioSeekTransition) => void;
  sensitivity: number;
  onSensitivity: (value: number) => void;
  revealWaveform: boolean;
  /** Draw audio peaks in the band; off switches the strip to its compact density form. */
  showWaveform?: boolean;
  bookmarks?: number[];
  simplified?: boolean;
  bookmarkLabels?: Record<string, string>;
  loopRange?: BookmarkLoopRange | null;
  loopEnabled?: boolean;
  onSetPreviewPoint?: (ms: number) => void;
  onAddBookmark?: (ms: number, label?: string) => void;
  onRenameBookmark?: (ms: number, label: string) => void;
  onRemoveBookmark?: (ms: number) => void;
  onPreviousBookmark?: () => void;
  onNextBookmark?: () => void;
  onSetLoopStart?: (ms: number) => void;
  onSetLoopEnd?: (ms: number) => void;
  onToggleLoop?: () => void;
  onClearLoop?: () => void;
  trimStart?: number;
  trimEnd?: number;
  fadeIn?: number;
  fadeOut?: number;
  onSetTrimStart?: (ms: number) => void;
  onSetTrimEnd?: (ms: number) => void;
  onSetFadeIn?: (ms: number) => void;
  onSetFadeOut?: (ms: number) => void;
  /** Timing points selected from the Timing menu; drawn enlarged and pulsing. */
  selectedTimingIds?: ReadonlySet<string>;
};

type LiveProps = Omit<Props, "showWaveform" | "simplified"> & { showWaveform: boolean; simplified: boolean };

type StaticSignature = {
  width: number;
  dpr: number;
  accent: string;
  waveform: Waveform | null;
  sensitivity: number;
  notes: ManiaNote[];
  timingPoints: TimingPoint[];
  duration: number;
  timeScale: number;
  bookmarks: number[] | undefined;
  previewTime: number;
  simplified: boolean;
};

type TrimGeometry = { sx: number; ex: number; fadeInX: number; fadeOutX: number; envTop: number; envBottom: number };

function stampLabel(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return minutes + ":" + String(seconds).padStart(2, "0") + "." + String(millis).padStart(3, "0");
}

/* ------------------------------------------------------------------ */
/* Compact strip                                                        */
/* ------------------------------------------------------------------ */

function slimX(width: number, duration: number, ms: number): number {
  const track = Math.max(1, width - SLIM_MARGIN * 2);
  const ratio = Math.max(0, Math.min(duration, ms)) / Math.max(1, duration);
  return SLIM_MARGIN + ratio * track;
}

function paintSlimHead(ctx: CanvasRenderingContext2D, width: number, height: number, duration: number, currentMs: number): void {
  const px = slimX(width, duration, currentMs);
  ctx.fillStyle = accentRgbCss(0.14);
  ctx.fillRect(px - 3, 2, 6, height - 6);
  ctx.fillStyle = accentRgbCss(0.9);
  ctx.fillRect(px - 0.75, 2, 1.5, height - 6);
  ctx.beginPath();
  ctx.moveTo(px - 4, 2);
  ctx.lineTo(px + 4, 2);
  ctx.lineTo(px, 8);
  ctx.closePath();
  ctx.fill();
}

function paintSlimScene(
  ctx: CanvasRenderingContext2D,
  width: number,
  duration: number,
  notes: ManiaNote[],
  timingPoints: TimingPoint[],
  bookmarks: number[] | undefined,
  loopRange: BookmarkLoopRange | null | undefined,
  loopEnabled: boolean | undefined,
): void {
  const left = SLIM_MARGIN;
  const right = Math.max(left + 8, width - SLIM_MARGIN);
  const track = right - left;
  const baseline = SLIM_BASELINE;
  const bandTop = 7;
  const bandHeight = baseline - bandTop;
  const mapTime = (ms: number) => left + (Math.max(0, Math.min(duration, ms)) / Math.max(1, duration)) * track;

  ctx.fillStyle = "rgba(255,255,255,0.09)";
  ctx.fillRect(left, baseline, track, 1);
  if (!(duration > 0)) return;

  if (notes.length > 0) {
    const bucketMs = duration / DENSITY_BUCKETS;
    const marks: number[] = [];
    for (const note of notes) {
      marks.push(note.startTime);
      if (note.endTime !== undefined && note.endTime - note.startTime >= bucketMs) marks.push(note.endTime);
    }
    const density = noteDensity(marks, 0, bucketMs, DENSITY_BUCKETS);
    let peak = 0;
    for (const value of density) if (value > peak) peak = value;
    const sections = kiaiRanges(timingPoints, duration);
    const inside = (time: number) => sections.some((range) => time >= range.start && time < range.end);

    for (const range of sections) {
      const from = mapTime(range.start);
      const to = mapTime(Math.min(range.end, duration));
      if (to - from < 1) continue;
      ctx.fillStyle = accentRgbCss(0.16);
      ctx.fillRect(from, bandTop, to - from, bandHeight);
      ctx.fillStyle = accentSoftRgbCss(0.85);
      ctx.fillRect(from, bandTop, to - from, 1);
    }
    if (peak > 0) {
      const column = track / DENSITY_BUCKETS;
      for (let i = 0; i < DENSITY_BUCKETS; i++) {
        const value = density[i];
        if (value === 0) continue;
        const h = Math.max(1.5, (value / peak) * bandHeight);
        const inSection = inside(((i + 0.5) / DENSITY_BUCKETS) * duration);
        ctx.fillStyle = inSection ? accentSoftRgbCss(0.98) : accentRgbCss(0.84);
        ctx.fillRect(left + i * column, baseline - h, Math.max(1, column - 0.3), h);
      }
    }
  }

  // BPM and SV marks, skipping KIAI-only points whose SV did not change.
  const silentKiai = new Set<number>();
  {
    const ordered = [...timingPoints].sort((a, b) => a.time - b.time);
    let kiai = false;
    let sv = 1;
    for (const point of ordered) {
      const value = point.uninherited ? 1 : point.sv ?? 1;
      if (point.kiai !== kiai) {
        kiai = point.kiai;
        if (!point.uninherited && Math.abs(value - sv) < 0.001) silentKiai.add(point.time);
      }
      sv = value;
    }
    // Thin only the overview, keeping hit testing and source times intact.
    let lastTempo = -Infinity;
    let lastSv = -Infinity;
    for (const point of ordered) {
      if (point.time < 0 || point.time > duration) continue;
      const x = mapTime(point.time);
      if (point.uninherited) {
        if (x - lastTempo < 6) continue;
        lastTempo = x;
        ctx.fillStyle = "rgba(240,95,114,0.48)";
        ctx.fillRect(Math.floor(x), bandTop, 1, bandHeight);
        ctx.fillStyle = RED_MARK;
        ctx.beginPath();
        ctx.moveTo(x - 3, bandTop);
        ctx.lineTo(x + 3, bandTop);
        ctx.lineTo(x, bandTop + 4);
        ctx.closePath();
        ctx.fill();
      } else if (Math.abs(point.sv - 1) > 0.001 && !silentKiai.has(point.time)) {
        if (x - lastSv < 3) continue;
        lastSv = x;
        ctx.fillStyle = accentSoftRgbCss(0.7);
        ctx.fillRect(Math.floor(x), baseline + 2, 1, 3);
      }
    }
  }

  if (loopRange && loopRange.endMs > loopRange.startMs) {
    const from = mapTime(loopRange.startMs);
    const to = mapTime(loopRange.endMs);
    ctx.fillStyle = loopEnabled ? accentRgbCss(0.1) : "rgba(148,163,184,0.06)";
    ctx.fillRect(from, bandTop, Math.max(1, to - from), bandHeight);
  }
  if (bookmarks?.length) {
    ctx.fillStyle = "rgba(251,191,36,0.82)";
    for (const bookmark of bookmarks) {
      if (bookmark < 0 || bookmark > duration) continue;
      const x = mapTime(bookmark);
      ctx.beginPath();
      ctx.roundRect(x - 1.5, 1, 3, 4, 1);
      ctx.fill();
    }
  }
}

/* ------------------------------------------------------------------ */
/* Full-band painters                                                   */
/* ------------------------------------------------------------------ */

function paintWaveBands(ctx: CanvasRenderingContext2D, width: number, waveform: Waveform, sensitivity: number, midY: number, timelineDurationMs: number): void {
  const { peaks } = waveform;
  ctx.fillStyle = "rgba(226,232,240,0.30)";
  for (let x = 0; x < width; x++) {
    // F10：按时间轴时长与 bucketMs 对齐；谱面尾长于音频时，音频结束之后不再铺波形。
    const index = waveformBucketAt(x, width, timelineDurationMs, waveform);
    if (index < 0) continue;
    const amplitude = Math.min(1, (peaks[index] ?? 0) * sensitivity);
    const half = Math.max(1, amplitude * (WAVE_HEIGHT / 2));
    ctx.fillRect(x, midY - half, 1, half * 2);
  }
}

function densityInput(notes: ManiaNote[], bucketMs: number): number[] {
  const marks: number[] = [];
  for (const note of notes) {
    marks.push(note.startTime);
    if (note.endTime !== undefined && note.endTime - note.startTime >= bucketMs) marks.push(note.endTime);
  }
  return marks;
}

function paintDensityGraph(ctx: CanvasRenderingContext2D, width: number, duration: number, notes: ManiaNote[], timingPoints: TimingPoint[]): void {
  const bucketMs = duration / DENSITY_BUCKETS;
  const density = noteDensity(densityInput(notes, bucketMs), 0, bucketMs, DENSITY_BUCKETS);
  let peak = 0;
  for (const value of density) if (value > peak) peak = value;
  const sections = kiaiRanges(timingPoints, duration);
  const inside = (time: number) => sections.some((range) => time >= range.start && time < range.end);
  const column = width / DENSITY_BUCKETS;
  const baseY = DENSITY_HEIGHT - 1;
  const usable = DENSITY_HEIGHT - 3;
  for (let i = 0; i < DENSITY_BUCKETS; i++) {
    const value = density[i];
    if (value === 0) continue;
    const bucketTime = ((i + 0.5) / DENSITY_BUCKETS) * duration;
    const lit = inside(bucketTime);
    const h = Math.max(1.5, (value / peak) * usable);
    const x = i * column;
    const barWidth = Math.max(1, column - 0.3);
    const gradient = ctx.createLinearGradient(0, baseY - h, 0, baseY);
    gradient.addColorStop(0, lit ? accentSoftRgbCss(0.95) : accentRgbCss(0.7));
    gradient.addColorStop(1, lit ? accentRgbCss(0.3) : accentRgbCss(0.14));
    ctx.fillStyle = gradient;
    ctx.fillRect(x, baseY - h, barWidth, h);
  }
}

function paintTempoMarks(ctx: CanvasRenderingContext2D, width: number, duration: number, timingPoints: TimingPoint[]): void {
  for (const point of timingPoints) {
    if (point.time < 0 || point.time > duration) continue;
    const x = (point.time / duration) * width;
    if (point.uninherited) {
      ctx.fillStyle = RED_MARK;
      ctx.fillRect(x, WAVE_TOP, 1.5, WAVE_HEIGHT);
      ctx.beginPath();
      ctx.moveTo(x, WAVE_TOP);
      ctx.lineTo(x + 5, WAVE_TOP);
      ctx.lineTo(x, WAVE_TOP + 5);
      ctx.fill();
    } else if (Math.abs(point.sv - 1) > 0.001) {
      ctx.fillStyle = accentRgbCss(0.85);
      ctx.fillRect(x, WAVE_TOP + WAVE_HEIGHT * 0.4, 1.2, WAVE_HEIGHT * 0.6);
    }
  }
}

function paintScrollCurve(ctx: CanvasRenderingContext2D, width: number, duration: number, timingPoints: TimingPoint[]): void {
  const segments = buildSvMap(timingPoints, {endMs: duration}).segments;
  const bottom = WAVE_TOP + WAVE_HEIGHT - 1;
  const amplitude = WAVE_HEIGHT * 0.45;
  const yAt = (rate: number) => bottom - ((Math.log10(Math.max(0.01, Math.min(100, rate))) + 2) / 4) * amplitude;
  const xAt = (time: number) => (Math.max(0, time) / duration) * width;
  ctx.strokeStyle = accentRgbCss(0.55);
  ctx.lineWidth = 1;
  ctx.beginPath();
  let lastX = 0;
  let lastY = yAt(1);
  ctx.moveTo(0, lastY);
  for (const segment of segments) {
    if (segment.time > duration) break;
    const x = xAt(segment.time);
    const y = yAt(segment.sv);
    ctx.lineTo(x, lastY);
    ctx.lineTo(x, y);
    lastX = x;
    lastY = y;
  }
  if (lastX < width) ctx.lineTo(width, lastY);
  ctx.stroke();
}

function paintBookmarkNotches(ctx: CanvasRenderingContext2D, width: number, duration: number, bookmarks: number[]): void {
  for (const bookmark of bookmarks) {
    if (bookmark < 0 || bookmark > duration) continue;
    const x = (bookmark / duration) * width;
    ctx.fillStyle = AMBER_MARK;
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x - 2.2, FULL_HEIGHT - 6, 4.4, 5, 1.4);
    ctx.fill();
    ctx.stroke();
  }
}

function paintPreviewMarker(ctx: CanvasRenderingContext2D, width: number, duration: number, previewTime: number): void {
  const x = (previewTime / duration) * width;
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.fillRect(x, WAVE_TOP, 2, WAVE_HEIGHT);
  ctx.beginPath();
  ctx.moveTo(x, WAVE_TOP);
  ctx.lineTo(x + 7, WAVE_TOP);
  ctx.lineTo(x, WAVE_TOP + 7);
  ctx.fill();
}

/* ------------------------------------------------------------------ */
/* Trim overlay                                                         */
/* ------------------------------------------------------------------ */

function trimGeometry(
  duration: number,
  width: number,
  trimStart: number | undefined,
  trimEnd: number | undefined,
  fadeIn: number | undefined,
  fadeOut: number | undefined,
): TrimGeometry | null {
  if (!(duration > 0) || !Number.isFinite(duration)) return null;
  const startMs = Math.max(0, Math.min(trimStart ?? 0, duration));
  const endMs = Math.max(startMs, Math.min(trimEnd ?? duration, duration));
  const sx = (startMs / duration) * width;
  const ex = (endMs / duration) * width;
  const region = Math.max(0, ex - sx);
  const fadeInWidth = Math.min(region, ((fadeIn ?? 0) / duration) * width);
  const fadeOutWidth = Math.min(region, ((fadeOut ?? 0) / duration) * width);
  let leftEdge = sx + fadeInWidth;
  let rightEdge = ex - fadeOutWidth;
  if (leftEdge > rightEdge) {
    const middle = (leftEdge + rightEdge) / 2;
    leftEdge = middle;
    rightEdge = middle;
  }
  return { sx, ex, fadeInX: leftEdge, fadeOutX: rightEdge, envTop: WAVE_TOP + 3, envBottom: WAVE_TOP + WAVE_HEIGHT };
}

function paintTrimRegion(ctx: CanvasRenderingContext2D, width: number, geometry: TrimGeometry, hover: TrimHandle, drag: TrimHandle): void {
  const { sx, ex, fadeInX, fadeOutX, envTop, envBottom } = geometry;
  ctx.fillStyle = "rgba(8,9,14,0.58)";
  if (sx > 0.5) ctx.fillRect(0, WAVE_TOP, sx, WAVE_HEIGHT);
  if (ex < width - 0.5) ctx.fillRect(ex, WAVE_TOP, width - ex, WAVE_HEIGHT);

  const outline = () => {
    ctx.beginPath();
    ctx.moveTo(sx, envBottom);
    ctx.lineTo(fadeInX, envTop);
    ctx.lineTo(fadeOutX, envTop);
    ctx.lineTo(ex, envBottom);
    ctx.closePath();
  };
  outline();
  // 只留很淡的选中底色，颜色集中在边框与把手。
  ctx.fillStyle = "rgba(224,80,96,0.04)";
  ctx.fill();
  outline();
  ctx.strokeStyle = "rgba(224,80,96,0.85)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const bracket = (x: number, side: "start" | "end") => {
    const active = hover === side || drag === side;
    ctx.fillStyle = active ? "#ef6a78" : RED_MARK;
    ctx.fillRect(x - 1.25, WAVE_TOP - 2, 2.5, WAVE_HEIGHT + 4);
    const centerY = WAVE_TOP + WAVE_HEIGHT / 2;
    const direction = side === "start" ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(x, centerY - 7);
    ctx.lineTo(x + direction * 8, centerY);
    ctx.lineTo(x, centerY + 7);
    ctx.closePath();
    ctx.fill();
  };
  bracket(sx, "start");
  bracket(ex, "end");

  const knob = (x: number, side: "fadeIn" | "fadeOut") => {
    const active = hover === side || drag === side;
    ctx.beginPath();
    ctx.arc(x, envTop, active ? 5.5 : 4.5, 0, Math.PI * 2);
    ctx.fillStyle = RED_MARK;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#fff";
    ctx.stroke();
  };
  knob(fadeInX, "fadeIn");
  knob(fadeOutX, "fadeOut");
}

function obtainLayer(ref: { current: HTMLCanvasElement | null }, width: number, height: number, dpr: number): HTMLCanvasElement {
  let layer = ref.current;
  if (!layer) {
    layer = document.createElement("canvas");
    ref.current = layer;
  }
  const pixelWidth = Math.max(1, Math.floor(width * dpr));
  const pixelHeight = Math.max(1, Math.floor(height * dpr));
  if (layer.width !== pixelWidth) layer.width = pixelWidth;
  if (layer.height !== pixelHeight) layer.height = pixelHeight;
  return layer;
}

function ContextAction({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-2 rounded-md px-2.5 py-1 text-left transition-colors hover:bg-white/[0.07]">
      {children}
    </button>
  );
}

/** Bottom timeline strip: waveform/density, timing and SV marks, bookmark and trim editing, playhead. */
export function BottomTimeline(props: Props) {
  const {
    waveform,
    notes,
    timingPoints,
    previewTime,
    duration,
    timeScale = 1,
    getCurrentTime,
    getVisualCurrentTime,
    isVisualSeekActive,
    isPlaying,
    seekSignal,
    smoothScrolling,
    onSeek,
    sensitivity,
    onSensitivity,
    revealWaveform,
    showWaveform = true,
    bookmarks,
    simplified = false,
    bookmarkLabels,
    loopRange,
    loopEnabled,
    onSetPreviewPoint,
    onAddBookmark,
    onRenameBookmark,
    onRemoveBookmark,
    onPreviousBookmark,
    onNextBookmark,
    onSetLoopStart,
    onSetLoopEnd,
    onToggleLoop,
    onClearLoop,
    trimStart,
    trimEnd,
    fadeIn,
    fadeOut,
    onSetTrimStart,
    onSetTrimEnd,
    onSetFadeIn,
    onSetFadeOut,
    selectedTimingIds,
  } = props;
  const phone = usePhoneViewport();
  const holdTimer = useRef<number | undefined>(undefined);
  const heldPointer = useRef({ x: 0, y: 0 });
  useEffect(() => () => window.clearTimeout(holdTimer.current), []);
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const lowSpec = usePerformanceMode();
  const sizeRef = useRef({ width: 800, dpr: 1 });
  const draggingRef = useRef(false);
  const dragStartXRef = useRef(0);
  const dragMovedRef = useRef(false);
  const seekRafRef = useRef(0);
  const pendingSeekXRef = useRef<number | null>(null);
  const scheduleDrawRef = useRef<() => void>(() => {});
  const renderTimeRef = useRef(smoothScrolling ? getVisualCurrentTime() : getCurrentTime());
  const seenSeekRevisionRef = useRef(seekSignal.revision);
  const trimDragRef = useRef<TrimHandle>(null);
  const trimHoverRef = useRef<TrimHandle>(null);
  const waveformRevealStartRef = useRef(0);
  const revealedWaveformRef = useRef<Waveform | null>(null);
  const staticLayerRef = useRef<HTMLCanvasElement | null>(null);
  const staticSigRef = useRef<StaticSignature | null>(null);
  const [bookmarkTip, setBookmarkTip] = useState<{ x: number; timeMs: number; label: string } | null>(null);
  const bookmarkTipKeyRef = useRef<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; ms: number; bookmark: number | null } | null>(null);
  const [bookmarkDraft, setBookmarkDraft] = useState("");
  /** Last time seeked to by the keyboard; also exposed as the slider value. */
  const [keyboardTime, setKeyboardTime] = useState(0);

  // One ref carries every changing prop into the long-lived canvas callbacks.
  const live: LiveProps = { ...props, showWaveform, simplified };
  const liveRef = useRef<LiveProps>(live);
  liveRef.current = live;

  useEffect(() => {
    const signal = seekSignal;
    if (signal.revision === seenSeekRevisionRef.current) return;
    seenSeekRevisionRef.current = signal.revision;
    scheduleDrawRef.current();
  }, [seekSignal]);

  useEffect(() => {
    const now = performance.now();
    const target = smoothScrolling ? getVisualCurrentTime(now) : getCurrentTime();
    if (Number.isFinite(target)) renderTimeRef.current = target;
    scheduleDrawRef.current();
  }, [getCurrentTime, getVisualCurrentTime, isPlaying, smoothScrolling]);

  useEffect(() => {
    if (!revealWaveform || !waveform) {
      waveformRevealStartRef.current = 0;
      revealedWaveformRef.current = null;
      return;
    }
    if (revealedWaveformRef.current !== waveform) {
      revealedWaveformRef.current = waveform;
      waveformRevealStartRef.current = performance.now();
    }
    scheduleDrawRef.current();
  }, [revealWaveform, waveform]);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const snap = liveRef.current;
    const { width, dpr } = sizeRef.current;
    const {
      waveform: wave,
      notes: chartNotes,
      timingPoints: timing,
      previewTime: preview,
      duration: total,
      sensitivity: zoom,
      revealWaveform: reveal,
      showWaveform: withWave,
      simplified: plain,
      bookmarks: marks,
      loopRange: loop,
      loopEnabled: loopOn,
      trimStart: tStart,
      trimEnd: tEnd,
      fadeIn: fadeInMs,
      fadeOut: fadeOutMs,
      selectedTimingIds: picked,
    } = snap;
    const slim = !withWave;
    const height = slim ? SLIM_HEIGHT : FULL_HEIGHT;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    // The theme string is resolved once per frame; the static layer also depends on it.
    const accent = accentRgbCss();
    const prior = staticSigRef.current;
    const staticDirty = !prior
      || prior.width !== width
      || prior.dpr !== dpr
      || prior.accent !== accent
      || prior.waveform !== wave
      || prior.sensitivity !== zoom
      || prior.notes !== chartNotes
      || prior.timingPoints !== timing
      || prior.duration !== total
      || prior.timeScale !== timeScale
      || prior.bookmarks !== marks
      || prior.previewTime !== preview
      || prior.simplified !== plain;

    if (staticDirty) {
      const layer = obtainLayer(staticLayerRef, width, withWave ? FULL_HEIGHT : SLIM_HEIGHT, dpr);
      const layerCtx = layer.getContext("2d");
      if (layerCtx) {
        layerCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        layerCtx.clearRect(0, 0, width, height);
        const middleY = WAVE_TOP + WAVE_HEIGHT / 2;
        if (slim) {
          paintSlimScene(layerCtx, width, total, chartNotes, timing, marks, loop, loopOn);
        } else if (wave) {
          // F10：total 是谱面时间；波形桶按原始音频时间划分，Rate≠1 时必须换算（音频时间 = 谱面时间 × timeScale）。
          paintWaveBands(layerCtx, width, wave, zoom, middleY, total * timeScale);
        } else {
          layerCtx.fillStyle = "rgba(255,255,255,0.10)";
          layerCtx.fillRect(0, middleY - 1, width, 2);
        }
        if (!plain && withWave && total > 0 && chartNotes.length > 0) {
          paintDensityGraph(layerCtx, width, total, chartNotes, timing);
        }
        if (total > 0 && !plain && withWave) {
          paintTempoMarks(layerCtx, width, total, timing);
        }
        if (total > 0 && !plain && withWave && hasSv(timing, {endMs: total})) {
          paintScrollCurve(layerCtx, width, total, timing);
        }
        if (!plain && withWave && total > 0 && marks?.length) {
          paintBookmarkNotches(layerCtx, width, total, marks);
        }
        if (!plain && withWave && total > 0 && preview >= 0 && preview <= total) {
          paintPreviewMarker(layerCtx, width, total, preview);
        }
      }
      staticSigRef.current = {
        width, dpr, accent, waveform: wave, sensitivity: zoom, notes: chartNotes, timingPoints: timing, duration: total, timeScale,
        bookmarks: marks, previewTime: preview, simplified: plain,
      };
    }

    if (staticLayerRef.current) ctx.drawImage(staticLayerRef.current, 0, 0, width, height);

    if (wave && withWave) {
      const startedAt = waveformRevealStartRef.current;
      const elapsed = performance.now() - startedAt - REVEAL_LEAD_MS;
      const progress = reveal ? (startedAt > 0 ? Math.min(1, Math.max(0, elapsed / REVEAL_LENGTH_MS)) : 0) : 1;
      const revealed = width * (1 - Math.pow(1 - progress, 3));
      if (revealed < width) {
        ctx.clearRect(revealed, WAVE_TOP, width - revealed, WAVE_HEIGHT);
      }
    }

    if (total > 0 && loop && loop.endMs > loop.startMs) {
      const from = (loop.startMs / total) * width;
      const to = (loop.endMs / total) * width;
      const span = Math.max(1, to - from);
      ctx.fillStyle = loopOn ? accentRgbCss(0.14) : "rgba(148,163,184,0.08)";
      ctx.strokeStyle = loopOn ? accentRgbCss(0.9) : "rgba(148,163,184,0.6)";
      ctx.lineWidth = 1.5;
      if (withWave) {
        ctx.fillRect(from, WAVE_TOP, span, WAVE_HEIGHT);
        ctx.strokeRect(from, WAVE_TOP + 0.75, span, WAVE_HEIGHT - 1.5);
      } else {
        ctx.fillRect(from, 0, span, FULL_HEIGHT);
        ctx.strokeRect(from, 0.75, span, FULL_HEIGHT - 1.5);
      }
    }

    const selected = total > 0 && picked?.size
      ? timing.filter((point) => picked.has(point.id) && point.time >= 0 && point.time <= total)
      : [];
    if (selected.length > 0 && withWave) {
      // One thump per beat at 70 BPM; reduced motion holds a steady midpoint.
      const phase = reduceMotion() ? 0.5 : (performance.now() % PULSE_INTERVAL_MS) / PULSE_INTERVAL_MS;
      const pulse = Math.pow(1 - phase, 2);
      if (selected.length > 1) {
        let first = selected[0].time;
        let last = first;
        for (const point of selected) {
          if (point.time < first) first = point.time;
          if (point.time > last) last = point.time;
        }
        const from = (first / total) * width;
        const to = (last / total) * width;
        if (to - from >= 1) {
          ctx.fillStyle = "rgba(255,255,255," + (0.06 + 0.24 * pulse) + ")";
          ctx.fillRect(from, 0, to - from, WAVE_TOP + WAVE_HEIGHT);
        }
      }
      ctx.save();
      for (const point of selected) {
        const color = point.uninherited ? RED_MARK : accentRgbCss();
        const lineWidth = 2.5 + 1.5 * pulse;
        const tab = 8 + 4 * pulse;
        const left = (point.time / total) * width + 0.75 - lineWidth / 2;
        const top = WAVE_TOP - 2;
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 4 + 8 * pulse;
        ctx.fillRect(left, top, lineWidth, WAVE_HEIGHT + 2);
        ctx.beginPath();
        ctx.moveTo(left, top);
        ctx.lineTo(left + tab, top);
        ctx.lineTo(left, top + tab);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    if (total > 0) {
      const head = renderTimeRef.current;
      if (slim) {
        paintSlimHead(ctx, width, height, total, head);
      } else {
        const px = (head / total) * width;
        ctx.fillStyle = accentRgbCss(0.1);
        ctx.fillRect(0, WAVE_TOP, px, WAVE_HEIGHT);
        ctx.fillStyle = accentRgbCss(0.14);
        ctx.fillRect(px - 3, 0, 6, height);
        ctx.strokeStyle = accentRgbCss();
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, height);
        ctx.stroke();
      }
    }

    const trim = trimGeometry(total, width, tStart, tEnd, fadeInMs, fadeOutMs);
    if (trim && withWave) paintTrimRegion(ctx, width, trim, trimHoverRef.current, trimDragRef.current);
    ctx.restore();
  }, []);

  const updateVisualTime = useCallback((frameNow = performance.now()) => {
    const snap = liveRef.current;
    const target = snap.smoothScrolling ? snap.getVisualCurrentTime(frameNow) : snap.getCurrentTime();
    if (!Number.isFinite(target)) return false;
    const before = renderTimeRef.current;
    renderTimeRef.current = target;
    return before !== target || (snap.smoothScrolling && snap.isVisualSeekActive(frameNow));
  }, []);

  useEffect(() => {
    let frame = 0;
    let stopped = false;
    const animating = () => {
      const snap = liveRef.current;
      if (snap.isPlaying) return true;
      if (snap.selectedTimingIds?.size && snap.duration > 0 && !reduceMotion()) return true;
      const startedAt = waveformRevealStartRef.current;
      return !!snap.waveform
        && snap.revealWaveform
        && startedAt > 0
        && performance.now() - startedAt < REVEAL_LEAD_MS + REVEAL_LENGTH_MS;
    };
    const schedule = () => {
      if (!stopped && frame === 0) frame = requestAnimationFrame(tick);
    };
    const tick = (frameNow: number) => {
      frame = 0;
      const moved = updateVisualTime(frameNow);
      paint();
      if (moved || animating()) schedule();
    };
    scheduleDrawRef.current = schedule;
    schedule();
    return () => {
      stopped = true;
      scheduleDrawRef.current = () => {};
      cancelAnimationFrame(frame);
    };
  }, [paint, updateVisualTime]);

  useEffect(() => scheduleDrawRef.current());

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    let settle = 0;
    let pendingWidth = -1;
    const commitWidth = (width: number) => {
      const dpr = renderScale();
      sizeRef.current = { width, dpr };
      const pixelsWide = Math.max(1, Math.floor(width * dpr));
      const pixelsHigh = Math.max(1, Math.floor((showWaveform ? FULL_HEIGHT : SLIM_HEIGHT) * dpr));
      if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
      if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
      scheduleDrawRef.current();
    };
    const readWidth = () => {
      const width = wrap.getBoundingClientRect().width;
      if (width === pendingWidth) return;
      pendingWidth = width;
      window.clearTimeout(settle);
      settle = window.setTimeout(() => commitWidth(width), RESIZE_QUIET_MS);
    };
    commitWidth(wrap.getBoundingClientRect().width);
    const observer = new ResizeObserver(readWidth);
    observer.observe(wrap);
    return () => {
      observer.disconnect();
      window.clearTimeout(settle);
    };
  }, [lowSpec, showWaveform]);

  const timeAtClientX = useCallback((clientX: number): number => {
    const canvas = canvasRef.current;
    const snap = liveRef.current;
    const { duration: total, showWaveform: withWave } = snap;
    if (!canvas || !(total > 0)) return 0;
    const rect = canvas.getBoundingClientRect();
    const local = clientX - rect.left;
    const track = Math.max(1, rect.width - SLIM_MARGIN * 2);
    const ratio = withWave ? local / rect.width : (local - SLIM_MARGIN) / track;
    return Math.max(0, Math.min(1, ratio)) * total;
  }, []);

  const seekFromEvent = useCallback((clientX: number, transition: AudioSeekTransition = "instant") => {
    const canvas = canvasRef.current;
    const { duration: total } = liveRef.current;
    if (!canvas || !(total > 0) || !Number.isFinite(total)) return;
    const target = timeAtClientX(clientX);
    onSeek(target, transition);
    scheduleDrawRef.current();
  }, [onSeek, timeAtClientX]);

  const hitTrimHandle = useCallback((clientX: number, clientY: number): TrimHandle => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const snap = liveRef.current;
    if (!snap.showWaveform) return null;
    const { duration: total, trimStart: tStart, trimEnd: tEnd, fadeIn: fadeInMs, fadeOut: fadeOutMs } = snap;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    if (my < WAVE_TOP - 5 || my > WAVE_TOP + WAVE_HEIGHT + 4) return null;
    const geometry = trimGeometry(total, rect.width, tStart, tEnd, fadeInMs, fadeOutMs);
    if (!geometry) return null;
    const knobReach = 8;
    const inDistance = Math.hypot(mx - geometry.fadeInX, my - geometry.envTop);
    const outDistance = Math.hypot(mx - geometry.fadeOutX, my - geometry.envTop);
    if (inDistance <= knobReach && inDistance <= outDistance) return "fadeIn";
    if (outDistance <= knobReach) return "fadeOut";
    if (Math.abs(mx - geometry.sx) <= 6) return "start";
    if (Math.abs(mx - geometry.ex) <= 6) return "end";
    return null;
  }, []);

  const applyTrimDrag = useCallback((handle: NonNullable<TrimHandle>, clientX: number) => {
    const canvas = canvasRef.current;
    const snap = liveRef.current;
    const { duration: total, trimStart: tStart, trimEnd: tEnd } = snap;
    if (!canvas || !(total > 0)) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ms = ratio * total;
    if (handle === "start") snap.onSetTrimStart?.(ms);
    else if (handle === "end") snap.onSetTrimEnd?.(ms);
    else if (handle === "fadeIn") snap.onSetFadeIn?.(Math.max(0, ms - (tStart ?? 0)));
    else if (handle === "fadeOut") snap.onSetFadeOut?.(Math.max(0, (tEnd ?? total) - ms));
  }, []);

  const hasTrimHandlers = !!onSetTrimStart || !!onSetTrimEnd || !!onSetFadeIn || !!onSetFadeOut;
  const hasMenuActions = !!onSetPreviewPoint || !!onAddBookmark;

  const startPress = (event: ReactMouseEvent) => {
    if (event.button !== 0) return;
    if (hasTrimHandlers) {
      const handle = hitTrimHandle(event.clientX, event.clientY);
      if (handle) {
        trimDragRef.current = handle;
        trimHoverRef.current = handle;
        return;
      }
    }
    draggingRef.current = true;
    dragStartXRef.current = event.clientX;
    dragMovedRef.current = false;
    seekFromEvent(event.clientX, timelineSeekTransition("press"));
  };

  const onCanvasContextMenu = (event: ReactMouseEvent) => {
    event.preventDefault();
    if (!hasMenuActions) return;
    const canvas = canvasRef.current;
    const snap = liveRef.current;
    const total = snap.duration;
    if (!canvas || !(total > 0)) return;
    const rect = canvas.getBoundingClientRect();
    const local = event.clientX - rect.left;
    const ms = timeAtClientX(event.clientX);
    let bookmark: number | null = null;
    let nearest = 6;
    for (const value of snap.bookmarks ?? []) {
      const x = snap.showWaveform ? (value / total) * rect.width : slimX(rect.width, total, value);
      const distance = Math.abs(x - local);
      if (distance <= nearest) {
        nearest = distance;
        bookmark = value;
      }
    }
    setBookmarkDraft(bookmark === null ? "" : bookmarkLabel(snap.bookmarkLabels, bookmark));
    setMenu({ x: event.clientX, y: event.clientY, ms, bookmark });
  };

  useEffect(() => {
    if (!menu) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);

  const clearBookmarkTip = () => {
    if (bookmarkTipKeyRef.current !== null) {
      bookmarkTipKeyRef.current = null;
      setBookmarkTip(null);
    }
  };

  const onCanvasHover = (event: ReactMouseEvent) => {
    if (draggingRef.current || trimDragRef.current) return;
    const canvas = canvasRef.current;
    const snap = liveRef.current;
    const { duration: total, bookmarks: marks, bookmarkLabels: labels } = snap;
    if (!canvas || !(total > 0)) {
      clearBookmarkTip();
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;

    if (hasTrimHandlers) {
      const handle = hitTrimHandle(event.clientX, event.clientY);
      if (trimHoverRef.current !== handle) trimHoverRef.current = handle;
      if (handle) {
        canvas.style.cursor = handle === "start" || handle === "end" ? "ew-resize" : "grab";
        clearBookmarkTip();
        return;
      }
      canvas.style.cursor = "";
    }

    let target: { timeMs: number; cx: number } | null = null;
    let nearest = 8;
    if (marks?.length && my >= DENSITY_HEIGHT - 7 && my <= WAVE_TOP + 9) {
      for (const timeMs of marks) {
        const cx = snap.showWaveform ? (timeMs / total) * rect.width : slimX(rect.width, total, timeMs);
        const distance = Math.abs(cx - mx);
        if (distance <= nearest) {
          nearest = distance;
          target = { timeMs, cx };
        }
      }
    }
    if (target) {
      if (bookmarkTipKeyRef.current !== target.timeMs) {
        bookmarkTipKeyRef.current = target.timeMs;
        setBookmarkTip({ x: target.cx, timeMs: target.timeMs, label: bookmarkLabel(labels, target.timeMs) });
      }
      return;
    }
    clearBookmarkTip();
  };

  const clearHover = () => {
    clearBookmarkTip();
    if (!trimDragRef.current && trimHoverRef.current !== null) {
      trimHoverRef.current = null;
      const canvas = canvasRef.current;
      if (canvas) canvas.style.cursor = "";
    }
  };

  const onCanvasFocus = () => {
    const now = liveRef.current.getCurrentTime();
    if (Number.isFinite(now) && duration > 0) {
      setKeyboardTime(Math.max(0, Math.min(duration, now)));
    }
  };

  // Window-level editor shortcuts ignore events from elements marked data-editor-keys; these keys only seek.
  const onCanvasKeyDown = (event: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (event.key === "PageUp" && onPreviousBookmark) {
      event.preventDefault();
      event.stopPropagation();
      onPreviousBookmark();
      return;
    }
    if (event.key === "PageDown" && onNextBookmark) {
      event.preventDefault();
      event.stopPropagation();
      onNextBookmark();
      return;
    }
    const target = timelineKeyboardTarget(event.key, liveRef.current.getCurrentTime(), duration, event.shiftKey);
    if (target === null) return;
    event.preventDefault();
    event.stopPropagation();
    setKeyboardTime(target);
    onSeek(target, "instant");
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      // Alt 或零位移不处理、也不拦：滚轮事件不能被白白吞掉而没有反应。
      if (event.altKey || event.deltaY === 0) return;
      event.preventDefault();
      const snap = liveRef.current;
      const direction = event.deltaY < 0 ? 1 : -1;
      const next = Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, snap.sensitivity + direction * ZOOM_STEP)) * 10) / 10;
      if (next !== snap.sensitivity) snap.onSensitivity(next);
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const flushSeek = () => {
      seekRafRef.current = 0;
      const clientX = pendingSeekXRef.current;
      pendingSeekXRef.current = null;
      if (clientX !== null) seekFromEvent(clientX, timelineSeekTransition("drag"));
    };
    const queueSeek = (clientX: number) => {
      pendingSeekXRef.current = clientX;
      if (!seekRafRef.current) seekRafRef.current = requestAnimationFrame(flushSeek);
    };
    const onMove = (event: PointerEvent) => {
      if (trimDragRef.current) {
        applyTrimDrag(trimDragRef.current, event.clientX);
        return;
      }
      if (!draggingRef.current) return;
      if (!dragMovedRef.current && timelineDragStarted(dragStartXRef.current, event.clientX)) {
        dragMovedRef.current = true;
      }
      if (dragMovedRef.current) queueSeek(event.clientX);
    };
    const onUp = (event: PointerEvent) => {
      if (draggingRef.current) {
        pendingSeekXRef.current = null;
        cancelAnimationFrame(seekRafRef.current);
        seekRafRef.current = 0;
        const moved = dragMovedRef.current || timelineDragStarted(dragStartXRef.current, event.clientX);
        if (moved) seekFromEvent(event.clientX, timelineSeekTransition("release"));
      }
      draggingRef.current = false;
      dragMovedRef.current = false;
      if (trimDragRef.current) {
        trimDragRef.current = null;
        trimHoverRef.current = null;
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      pendingSeekXRef.current = null;
      cancelAnimationFrame(seekRafRef.current);
      seekRafRef.current = 0;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [seekFromEvent, applyTrimDrag]);

  return (
    <div
      ref={wrapRef}
      className="group relative w-full border-t border-white/[0.06]"
      style={{ height: showWaveform ? FULL_HEIGHT : SLIM_HEIGHT }}
    >
      <canvas
        ref={canvasRef}
        className="block h-full w-full cursor-pointer touch-none focus-visible:outline-none"
        data-editor-keys="own"
        tabIndex={0}
        role="slider"
        aria-label={t("mobile.timeline")}
        aria-valuemin={0}
        aria-valuemax={Math.round(Math.max(0, duration))}
        aria-valuenow={Math.round(Math.max(0, Math.min(duration, keyboardTime)))}
        aria-valuetext={stampLabel(keyboardTime)}
        onFocus={onCanvasFocus}
        onKeyDown={onCanvasKeyDown}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          // pointerdown 的 preventDefault 会阻止默认聚焦；手动聚焦时间轴，避免焦点留在旧按钮上。
          event.currentTarget.focus({ preventScroll: true });
          event.currentTarget.setPointerCapture(event.pointerId);
          heldPointer.current = { x: event.clientX, y: event.clientY };
          startPress(event);
          if (event.pointerType !== "mouse") {
            holdTimer.current = window.setTimeout(() => {
              draggingRef.current = false;
              trimDragRef.current = null;
              onCanvasContextMenu(event);
            }, 500);
          }
        }}
        onPointerMove={(event) => {
          if (Math.hypot(event.clientX - heldPointer.current.x, event.clientY - heldPointer.current.y) > 8) {
            window.clearTimeout(holdTimer.current);
          }
          onCanvasHover(event);
        }}
        onPointerUp={() => window.clearTimeout(holdTimer.current)}
        onPointerCancel={() => {
          window.clearTimeout(holdTimer.current);
          draggingRef.current = false;
          trimDragRef.current = null;
          pendingSeekXRef.current = null;
        }}
        onPointerLeave={clearHover}
        onContextMenu={onCanvasContextMenu}
      />
      {bookmarkTip && (
        <div
          className="pointer-events-none absolute z-20 -translate-x-1/2 rounded-md border border-amber-300/30 bg-ink-900/95 px-2 py-1 text-[11px] text-slate-200 shadow-xl"
          style={{
            left: Math.min(sizeRef.current.width - 70, Math.max(70, bookmarkTip.x)),
            top: 39,
          }}
        >
          <span className="font-medium text-amber-300">
            {bookmarkTip.label || t("editor.bookmark")}
          </span>{" "}
          <span className="tabular-nums text-slate-400">
            {stampLabel(bookmarkTip.timeMs)}
          </span>
        </div>
      )}

      {showWaveform && (
        <div className="pointer-events-none absolute right-2 top-1.5 select-none rounded bg-ink-900/70 px-2 py-0.5 text-2xs tabular-nums text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          {t("timeline.waveformHint", { value: sensitivity.toFixed(1) })}
        </div>
      )}

      {!!bookmarks?.length && (
        <div
          className={"float-chip absolute bottom-1.5 z-10 flex items-center gap-0.5 p-0.5 text-[10px] " + (showWaveform ? "left-2" : "right-2")}
        >
          <button
            type="button"
            onClick={onPreviousBookmark}
            disabled={!onPreviousBookmark}
            className="flex items-center gap-0.5 rounded-md px-1.5 py-1 text-amber-300 transition duration-150 hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none disabled:opacity-40"
            title={t("timeline.previousBookmark")}
          >
            <ChevronLeftIcon className="h-3 w-3" />
            <BookmarkIcon className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onNextBookmark}
            disabled={!onNextBookmark}
            className="flex items-center gap-0.5 rounded-md px-1.5 py-1 text-amber-300 transition duration-150 hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none disabled:opacity-40"
            title={t("timeline.nextBookmark")}
          >
            <BookmarkIcon className="h-3 w-3" />
            <ChevronRightIcon className="h-3 w-3" />
          </button>
          {onToggleLoop && (
            <button
              type="button"
              onClick={onToggleLoop}
              disabled={bookmarks.length < 2}
              className={"rounded px-1.5 py-1 font-medium transition disabled:opacity-40 " + (loopEnabled ? "bg-emerald-400 text-ink-900" : "text-slate-300 hover:bg-white/10")}
              title={
                loopRange
                  ? t(loopEnabled ? "timeline.disableLoop" : "timeline.enableLoop", {
                      range: stampLabel(loopRange.startMs) + "–" + stampLabel(loopRange.endMs),
                    })
                  : t("timeline.loopHint")
              }
            >
              ↻ {t("timeline.loop")}
            </button>
          )}
          {loopRange && onClearLoop && (
            <button
              type="button"
              onClick={onClearLoop}
              className="grid h-5 w-5 place-items-center rounded text-slate-500 transition hover:bg-white/10 hover:text-slate-200"
              title={t("timeline.clearLoop")}
            >
              <CloseIcon className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      {menu &&
        createPortal(
          <div
            className="timeline-context-backdrop fixed inset-0 z-50"
            onPointerDown={() => setMenu(null)}
            onContextMenu={(event) => {
              event.preventDefault();
              setMenu(null);
            }}
          >
            <div
              className="timeline-context-menu menu-pop-in absolute min-w-[12rem] overflow-hidden rounded-xl bg-ink-700 p-1 text-sm text-slate-200 shadow-[var(--ce-shadow-float)] ring-1 ring-white/[0.09]"
              style={{
                left: Math.min(menu.x, window.innerWidth - 208),
                top: Math.min(menu.y, window.innerHeight - 292),
              }}
              onPointerDown={(event) => event.stopPropagation()}
            >
              <div className="px-2.5 pb-1 pt-1 text-2xs tabular-nums text-slate-500">
                {stampLabel(menu.ms)}
              </div>
              {onSetPreviewPoint && (
                <ContextAction
                  onClick={() => {
                    onSetPreviewPoint(menu.ms);
                    setMenu(null);
                  }}
                >
                  <span className="text-slate-300">◆</span> {t("timeline.setPreviewPoint")}
                </ContextAction>
              )}
              {((menu.bookmark === null && onAddBookmark) ||
                (menu.bookmark !== null && onRenameBookmark)) && (
                <div className="mt-1 border-t border-white/[0.07] px-1.5 pb-1 pt-2">
                  <label className="mb-1 block text-[10px] text-slate-500">
                    {menu.bookmark === null
                      ? t("timeline.bookmarkNameOptional")
                      : t("timeline.bookmarkName")}
                  </label>
                  <div className="flex gap-1">
                    <input
                      autoFocus={!phone}
                      value={bookmarkDraft}
                      maxLength={80}
                      onChange={(event) => setBookmarkDraft(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter") return;
                        if (menu.bookmark === null) {
                          onAddBookmark?.(menu.ms, bookmarkDraft);
                        } else {
                          onRenameBookmark?.(menu.bookmark, bookmarkDraft);
                        }
                        setMenu(null);
                      }}
                      placeholder={t("timeline.bookmarkPlaceholder")}
                      className="min-w-0 flex-1 rounded border border-ink-500 bg-ink-700 px-2 py-1 text-xs text-slate-100 outline-none focus:border-accent/70"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (menu.bookmark === null) {
                          onAddBookmark?.(menu.ms, bookmarkDraft);
                        } else {
                          onRenameBookmark?.(menu.bookmark, bookmarkDraft);
                        }
                        setMenu(null);
                      }}
                      className="rounded bg-accent px-2 text-[10px] font-medium text-ink-900"
                    >
                      {menu.bookmark === null ? t("common.add") : t("common.save")}
                    </button>
                  </div>
                </div>
              )}
              {menu.bookmark !== null && (
                <>
                  {onSetLoopStart && (
                    <ContextAction
                      onClick={() => {
                        onSetLoopStart(menu.bookmark!);
                        setMenu(null);
                      }}
                    >
                      <span className="text-emerald-300">[</span> {t("timeline.useAsLoopStart")}
                    </ContextAction>
                  )}
                  {onSetLoopEnd && (
                    <ContextAction
                      onClick={() => {
                        onSetLoopEnd(menu.bookmark!);
                        setMenu(null);
                      }}
                    >
                      <span className="text-emerald-300">]</span> {t("timeline.useAsLoopEnd")}
                    </ContextAction>
                  )}
                  {onRemoveBookmark && (
                    <ContextAction
                      onClick={() => {
                        onRemoveBookmark(menu.bookmark!);
                        setMenu(null);
                      }}
                    >
                      <span className="text-amber-300">⚑</span> {t("timeline.removeBookmark")}
                    </ContextAction>
                  )}
                </>
              )}
            </div>
          </div>,
          document.getElementById("ce-portal-host") ?? document.body,
        )}
    </div>
  );
}
