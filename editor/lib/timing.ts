import { FREE_SNAP, type ManiaNote, type SnapDivisor, type TimingPoint } from "../types";

/** Milliseconds in one beat at the given tempo. */
export const beatLength = (bpm: number): number => 60000 / bpm;

type OrderedTiming = {
  all: TimingPoint[];
  reds: TimingPoint[];
  greens: TimingPoint[];
};

const orderingCache = new WeakMap<TimingPoint[], OrderedTiming>();

/** Sort once per timing array; the editor replaces timing arrays instead of editing them in place. */
function ordered(points: TimingPoint[]): OrderedTiming {
  const cached = orderingCache.get(points);
  if (cached) return cached;
  const all = points.slice().sort((a, b) => a.time - b.time);
  const entry: OrderedTiming = {
    all,
    reds: all.filter((point) => point.uninherited),
    greens: all.filter((point) => !point.uninherited),
  };
  orderingCache.set(points, entry);
  return entry;
}

export const sortedPoints = (points: TimingPoint[]): TimingPoint[] => ordered(points).all;
export const redPoints = (points: TimingPoint[]): TimingPoint[] => ordered(points).reds;
export const greenPoints = (points: TimingPoint[]): TimingPoint[] => ordered(points).greens;

/** 只切 KIAI 而 SV 没变的继承点不画蓝标；按点的 id 隐藏，同一时刻其他真正改变 SV 的点不受影响。 */
export function hiddenSpeedMarkerIds(points: TimingPoint[]): Set<string> {
  const hidden = new Set<string>();
  let kiai = false;
  let speed = 1;
  for (const point of ordered(points).all) {
    const nextSpeed = point.uninherited ? 1 : point.sv ?? 1;
    if (point.kiai !== kiai) {
      kiai = point.kiai;
      if (!point.uninherited && Math.abs(nextSpeed - speed) < 0.001) hidden.add(point.id);
    }
    speed = nextSpeed;
  }
  return hidden;
}

const FALLBACK_RED: TimingPoint = {
  id: "default-red",
  time: 0,
  uninherited: true,
  bpm: 120,
  sv: 1,
  meter: 4,
  sampleSet: 1,
  sampleIndex: 0,
  volume: 100,
  kiai: false,
};

/** Index of the final entry whose time is at or before `time`, or -1 when none is. */
function lastAtOrBefore<T extends { time: number }>(list: readonly T[], time: number): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (list[mid].time <= time) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

export function activeTimingAt(time: number, points: TimingPoint[]): TimingPoint {
  const reds = redPoints(points);
  const at = lastAtOrBefore(reds, time);
  return reds[at < 0 ? 0 : at] ?? FALLBACK_RED;
}

export function bpmAt(time: number, points: TimingPoint[]): number {
  return activeTimingAt(time, points).bpm || 120;
}

export function kiaiAt(time: number, points: TimingPoint[]): boolean {
  const timeline = sortedPoints(points);
  const at = lastAtOrBefore(timeline, time);
  return at >= 0 && timeline[at].kiai;
}

export type KiaiRange = { start: number; end: number };

/** KIAI is switched on by a true flag and off by the next false flag; an open section runs to the song end. */
export function kiaiRanges(points: TimingPoint[], songEnd: number): KiaiRange[] {
  const ranges: KiaiRange[] = [];
  let openedAt: number | null = null;
  for (const point of sortedPoints(points)) {
    if (point.kiai) {
      if (openedAt === null) openedAt = point.time;
    } else if (openedAt !== null) {
      ranges.push({ start: openedAt, end: point.time });
      openedAt = null;
    }
  }
  if (openedAt !== null) ranges.push({ start: openedAt, end: songEnd });
  return ranges;
}

type TempoSpan = { from: number; to: number; msPerBeat: number };

/** Piecewise-constant tempo spans delimited by the uninherited (red) points. */
function tempoSpans(points: TimingPoint[]): TempoSpan[] {
  const reds = redPoints(points);
  const spans: TempoSpan[] = [];
  for (let i = 0; i < reds.length; i++) {
    spans.push({
      from: i === 0 ? -Infinity : reds[i].time,
      to: i + 1 < reds.length ? reds[i + 1].time : Infinity,
      msPerBeat: beatLength(reds[i].bpm),
    });
  }
  return spans;
}

function beatSum(from: number, to: number, spans: readonly TempoSpan[]): number {
  const left = Math.min(from, to);
  const right = Math.max(from, to);
  let beats = 0;
  for (const span of spans) {
    if (!(span.msPerBeat > 0)) continue;
    const overlapStart = Math.max(left, span.from);
    const overlapEnd = Math.min(right, span.to);
    if (overlapEnd > overlapStart) beats += (overlapEnd - overlapStart) / span.msPerBeat;
  }
  return to < from ? -beats : beats;
}

export const beatsBetween = (from: number, to: number, points: TimingPoint[]): number =>
  beatSum(from, to, tempoSpans(points));

/** Time that lies `beats` beats away from `from`; the inverse of beatsBetween through numerical search. */
export function timeAtBeatOffset(from: number, beats: number, points: TimingPoint[]): number {
  if (!beats) return from;
  if (redPoints(points).length === 0) return from;
  const spans = tempoSpans(points);
  const direction = beats > 0 ? 1 : -1;
  const rateAt = (time: number): number => 1 / beatLength(activeTimingAt(time, points).bpm);
  let tries = 0;
  let far = from + direction * Math.max(1, (Math.abs(beats) / Math.max(1e-9, rateAt(from))) * 2);
  while (Math.abs(beatSum(from, far, spans)) < Math.abs(beats) && tries++ < 40) {
    far = from + (far - from) * 2;
  }
  let near = from;
  for (let step = 0; step < 80; step++) {
    const mid = (near + far) / 2;
    const reached = beatSum(from, mid, spans);
    if ((reached < beats) === (direction > 0)) near = mid;
    else far = mid;
  }
  return (near + far) / 2;
}

export const snapTickDivisor = (divisor: SnapDivisor): number => (divisor === FREE_SNAP ? 16 : divisor);

export function snapIntervalAt(time: number, points: TimingPoint[], divisor: SnapDivisor): number {
  const timing = activeTimingAt(time, points);
  return beatLength(timing.bpm) / snapTickDivisor(divisor);
}

/** Editor ticks are whole milliseconds. */
export const stableTickMs = (ms: number): number => Math.round(ms);
export const toStableTick = (time: number, _points?: TimingPoint[]): number => Math.round(time);

export function snapTime(time: number, points: TimingPoint[], divisor: SnapDivisor): number {
  if (divisor === FREE_SNAP) return Math.round(time);
  const timing = activeTimingAt(time, points);
  const step = beatLength(timing.bpm) / divisor;
  if (!(step > 0)) return Math.round(time);
  const ticks = Math.round((time - timing.time) / step);
  return stableTickMs(timing.time + ticks * step);
}

export function stepToSnap(time: number, points: TimingPoint[], divisor: SnapDivisor, dir: 1 | -1): number {
  const step = snapIntervalAt(time, points, divisor);
  if (!(step > 0)) return Math.round(time + dir);
  const slack = 1;
  const snapped = snapTime(time, points, divisor);
  if (dir > 0) {
    return snapped > time + slack ? snapped : snapTime(time + step, points, divisor);
  }
  return snapped < time - slack ? snapped : snapTime(time - step, points, divisor);
}

export type GridLine = { time: number; idxInBeat: number; barline: boolean };

/** Every beat, bar and subdivision of the editor grid that falls in [fromTime, toTime], split by red point. */
export function gridLinesInRange(fromTime: number, toTime: number, points: TimingPoint[], divisor: SnapDivisor): GridLine[] {
  const lines: GridLine[] = [];
  if (!(toTime > fromTime)) return lines;
  const reds = redPoints(points);
  const perBeat = divisor === FREE_SNAP ? 1 : divisor;
  for (let index = 0; index < reds.length; index++) {
    const red = reds[index];
    const next = reds[index + 1];
    const spanFrom = index === 0 ? -Infinity : red.time;
    const spanTo = next ? next.time : Infinity;
    const meter = Math.max(1, Math.round(red.meter || 4));
    const step = beatLength(red.bpm) / perBeat;
    if (!(step > 0)) continue;
    const left = Math.max(spanFrom, fromTime);
    const right = Math.min(spanTo, toTime);
    if (right < left) continue;
    const first = Math.ceil((left - red.time) / step);
    let last = Math.floor((right - red.time) / step);
    if (next && red.time + last * step >= spanTo - 1e-6) last -= 1;
    if (last - first > 20000) continue;
    for (let k = first; k <= last; k++) {
      const idxInBeat = ((k % perBeat) + perBeat) % perBeat;
      const beatIndex = Math.round(k / perBeat);
      const onWholeBeat = Math.abs(k / perBeat - beatIndex) < 1e-6;
      const barline = idxInBeat === 0 && onWholeBeat && ((beatIndex % meter) + meter) % meter === 0;
      lines.push({ time: red.time + k * step, idxInBeat, barline });
    }
  }
  return lines;
}

function commonDivisor(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const rest = x % y;
    x = y;
    y = rest;
  }
  return x || 1;
}

const GRID_LINE_TINTS: Record<number, string> = {
  2: "rgba(255,100,105,0.84)",
  3: "rgba(192,141,255,0.8)",
  4: "rgba(93,164,255,0.79)",
  6: "rgba(255,158,82,0.72)",
  8: "rgba(255,223,87,0.65)",
  12: "rgba(101,224,146,0.6)",
};

/** Bar lines are near-white, beat lines bright, and finer subdivisions get a hue by their denominator. */
export function editorGridLineColor(index: number, divisor: number, barline = false): string {
  if (barline) return "rgba(255,255,255,0.94)";
  if (index === 0) return "rgba(244,247,255,0.78)";
  const fraction = divisor / commonDivisor(index, divisor);
  return GRID_LINE_TINTS[fraction] ?? "rgba(176,183,195,0.36)";
}

const SNAP_CLASSIFIERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 16] as const;
const snapDivisorCache = new WeakMap<TimingPoint[], Map<number, number>>();

/** Which beat subdivision (1..16) the note falls on, or 0 when it lies off the grid. */
export function noteSnapDivisor(time: number, points: TimingPoint[]): number {
  let memo = snapDivisorCache.get(points);
  if (!memo) {
    memo = new Map<number, number>();
    snapDivisorCache.set(points, memo);
  }
  const known = memo.get(time);
  if (known !== undefined) return known;
  const reds = redPoints(points);
  let result = 0;
  const rounded = Math.round(time);
  if (reds.length > 0) {
    const index = Math.max(0, lastAtOrBefore(reds, rounded));
    const red = reds[index];
    const beat = beatLength(red.bpm);
    const next = reds[index + 1];
    if (beat > 0 && Number.isFinite(beat)) {
      scan: for (const slack of [0, 1]) {
        if (next && Math.abs(rounded - stableTickMs(next.time)) <= slack) {
          result = 1;
          break scan;
        }
        for (const candidate of SNAP_CLASSIFIERS) {
          const step = beat / candidate;
          const ticks = Math.round((rounded - red.time) / step);
          if (Math.abs(rounded - stableTickMs(red.time + ticks * step)) <= slack) {
            result = candidate;
            break scan;
          }
        }
      }
    }
  }
  memo.set(time, result);
  return result;
}

const SNAP_TINTS: Record<number, string> = {
  1: "#f2f2f2",
  2: "rgb(255,105,105)",
  3: "rgb(200,130,255)",
  4: "rgb(115,175,255)",
  5: "rgb(255,230,90)",
  6: "rgb(200,130,255)",
  7: "rgb(255,230,90)",
  8: "rgb(255,230,90)",
  9: "rgb(255,230,90)",
  12: "rgb(195,200,210)",
  16: "rgb(195,200,210)",
};

/** Display tint of a note by its subdivision; never written back into the chart data. */
export function noteSnapColour(divisor: number): string {
  return SNAP_TINTS[divisor] ?? "rgb(96,100,112)";
}

/** m:ss.mmm, optionally negative. */
export function formatTime(ms: number): string {
  const sign = ms < 0 ? "-" : "";
  const whole = Math.floor(Math.abs(ms));
  const minutes = Math.floor(whole / 60000);
  const seconds = Math.floor((whole % 60000) / 1000);
  const millis = whole % 1000;
  return sign + minutes + ":" + String(seconds).padStart(2, "0") + "." + String(millis).padStart(3, "0");
}

/** Accepts plain milliseconds, m:ss, or m:ss.mmm; any trailing osu! annotation is ignored. */
export function parseTimestamp(input: string): number | null {
  const text = input.trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) return Number(text);
  const parts = /^(\d+):(\d{1,2})(?:[:.](\d{1,3}))?(?:[\s(]|$)/.exec(text);
  if (!parts) return null;
  const minutes = Number(parts[1]);
  const seconds = Number(parts[2]);
  if (seconds >= 60) return null;
  const millis = parts[3] ? Number(parts[3].padEnd(3, "0")) : 0;
  return minutes * 60000 + seconds * 1000 + millis;
}

/** Kept only so older code can name this alias. */
export type _TimingNote = ManiaNote;
