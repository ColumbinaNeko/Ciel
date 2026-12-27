import { MAX_SV, MIN_SV, clampSv, type TimingPoint } from "../types";
import { activeTimingAt, beatLength } from "./timing";
import { makeGreenPoint } from "./timingEdit";

/** A point in the scroll integral: song time, scroll rate in effect from there, and accumulated scroll position. */
export type SvSegment = { time: number; sv: number; pos: number };
export type SvMap = { segments: SvSegment[] };
export type SvMapOptions = { endMs?: number; baseBpm?: number };

const RATE_FLOOR = 0.01;
const RATE_CEILING = 100;
const SV_MIN = 0.01;
const SV_MAX = 10;
const MUSICAL_MIN_BPM = 30;
const MUSICAL_MAX_BPM = 400;

const mapCache = new WeakMap<TimingPoint[], Map<string, SvMap>>();
const STRAIGHT_SCROLL: SvMap = { segments: [] };

const clampRate = (rate: number): number => Math.max(RATE_FLOOR, Math.min(RATE_CEILING, rate));
const isMusical = (bpm: number): boolean => bpm >= MUSICAL_MIN_BPM && bpm <= MUSICAL_MAX_BPM;

/** The BPM that covers the most song time; odd non-musical values are only used as a last resort. */
function referenceBpm(points: TimingPoint[], endMs?: number): number {
  const reds = points.filter((point) => point.uninherited && point.bpm > 0).sort((a, b) => a.time - b.time);
  if (reds.length === 0) return 120;
  const held = new Map<number, number>();
  reds.forEach((red, index) => {
    if (!isMusical(red.bpm)) return;
    const until = Math.min(reds[index + 1]?.time ?? endMs ?? red.time, endMs ?? Infinity);
    const span = Math.max(0, until - red.time);
    held.set(red.bpm, (held.get(red.bpm) ?? 0) + span);
  });
  let winner = 0;
  let longest = -1;
  held.forEach((span, bpm) => {
    if (span > longest) {
      winner = bpm;
      longest = span;
    }
  });
  if (winner) return winner;
  const usable = reds.find((red) => isMusical(red.bpm));
  return usable ? usable.bpm : reds[0].bpm;
}

/* ------------------------------------------------------------------ */
/* SV 编辑：预设、曲线生成、区间替换。画布渲染走上面的 buildSvMap。 */
/* ------------------------------------------------------------------ */

export const SV_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

/** 一段谱面里占时最长的 BPM，用作滚速基线。 */
export const dominantBpm = referenceBpm;

/** 某时刻在 map 里实际采用的斜率（开启 BPM 滚动时已计入 BPM 贡献）。 */
export function effectiveRateAt(map: SvMap, t: number): number {
  if (map.segments.length === 0) return 1;
  const index = segmentAt(map.segments, t);
  return index < 0 ? 1 : map.segments[index].sv;
}

export type SvEasing = "linear" | "sineIn" | "sineOut" | "sineInOut" | "quadIn" | "quadOut" | "quadInOut" | "expoIn" | "expoOut" | "expoInOut";

export const SV_EASINGS: SvEasing[] = ["linear", "sineIn", "sineOut", "sineInOut", "quadIn", "quadOut", "quadInOut", "expoIn", "expoOut", "expoInOut"];

export type BezierHandles = { x1: number; y1: number; x2: number; y2: number };

export const EASING_HANDLES: Record<SvEasing, BezierHandles> = {
  linear: { x1: 0.25, y1: 0.25, x2: 0.75, y2: 0.75 },
  sineIn: { x1: 0.12, y1: 0, x2: 0.39, y2: 0 },
  sineOut: { x1: 0.61, y1: 1, x2: 0.88, y2: 1 },
  sineInOut: { x1: 0.37, y1: 0, x2: 0.63, y2: 1 },
  quadIn: { x1: 0.11, y1: 0, x2: 0.5, y2: 0 },
  quadOut: { x1: 0.5, y1: 1, x2: 0.89, y2: 1 },
  quadInOut: { x1: 0.45, y1: 0, x2: 0.55, y2: 1 },
  expoIn: { x1: 0.7, y1: 0, x2: 0.84, y2: 0 },
  expoOut: { x1: 0.16, y1: 1, x2: 0.3, y2: 1 },
  expoInOut: { x1: 0.87, y1: 0, x2: 0.13, y2: 1 },
};

export type SvKeyframe = {
  x: number;
  sv: number;
  in: { x: number; y: number };
  out: { x: number; y: number };
};

const clampProgress = (v: number): number => (!Number.isFinite(v) ? 0 : v < 0 ? 0 : v > 1 ? 1 : v);

/** 只有首尾两个关键帧的缓动曲线，控制柄来自 CSS 风格的三次贝塞尔参数。 */
export function defaultSvCurve(svStart: number, svEnd: number, handles: BezierHandles = EASING_HANDLES.sineInOut): SvKeyframe[] {
  const delta = svEnd - svStart;
  return [
    { x: 0, sv: svStart, in: { x: 0, y: 0 }, out: { x: handles.x1, y: handles.y1 * delta } },
    { x: 1, sv: svEnd, in: { x: handles.x2 - 1, y: (handles.y2 - 1) * delta }, out: { x: 0, y: 0 } },
  ];
}

/** 按 x 排序并把每根控制柄限制在相邻关键帧之间，保证曲线对时间单值。 */
export function clampCurveHandles(kfs: SvKeyframe[]): SvKeyframe[] {
  const sorted = [...kfs].sort((a, b) => a.x - b.x);
  return sorted.map((kf, i) => {
    const left = i > 0 ? kf.x - sorted[i - 1].x : 0;
    const right = i < sorted.length - 1 ? sorted[i + 1].x - kf.x : 0;
    return {
      ...kf,
      in: { x: Math.max(-left, Math.min(0, kf.in.x)), y: kf.in.y },
      out: { x: Math.max(0, Math.min(right, kf.out.x)), y: kf.out.y },
    };
  });
}

function cubicAt(t: number, p0: number, p1: number, p2: number, p3: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

/** 关键帧曲线在归一化进度 x 处的 SV；对时间轴做二分反解。 */
export function svCurveValueAt(kfs: SvKeyframe[], x: number): number {
  if (kfs.length === 0) return 1;
  const curve = clampCurveHandles(kfs);
  if (curve.length === 1) return curve[0].sv;
  const target = clampProgress(x);
  if (target <= curve[0].x) return curve[0].sv;
  const last = curve[curve.length - 1];
  if (target >= last.x) return last.sv;
  let i = 0;
  while (i < curve.length - 2 && curve[i + 1].x <= target) i++;
  const a = curve[i];
  const b = curve[i + 1];
  if (!(b.x > a.x)) return b.sv;
  const x1 = a.x + a.out.x;
  const x2 = b.x + b.in.x;
  let lo = 0;
  let hi = 1;
  let t = (target - a.x) / (b.x - a.x);
  for (let k = 0; k < 40; k++) {
    t = (lo + hi) / 2;
    if (cubicAt(t, a.x, x1, x2, b.x) < target) lo = t;
    else hi = t;
  }
  return cubicAt(t, a.sv, a.sv + a.out.y, b.sv + b.in.y, b.sv);
}

/** 沿关键帧曲线在 [start, end) 内每 1/density 拍生成一条绿线。 */
export function curveSv(points: TimingPoint[], start: number, end: number, kfs: SvKeyframe[], density: number): TimingPoint[] {
  if (!(end > start) || !(density > 0) || kfs.length === 0) return [];
  const curve = clampCurveHandles(kfs);
  const out: TimingPoint[] = [];
  const span = end - start;
  let t = start;
  let guard = 0;
  while (t < end - 0.5 && guard < 5000) {
    out.push(makeGreenPoint(t, svCurveValueAt(curve, (t - start) / span)));
    const bpm = activeTimingAt(t, points)?.bpm ?? 120;
    t += Math.max(1, beatLength(bpm) / density);
    guard += 1;
  }
  return out;
}

/** 从 start 起保持固定 SV 的一条绿线。 */
export const constantSv = (start: number, sv: number): TimingPoint[] => [makeGreenPoint(start, sv)];

/** 在每个红线变化处补一条绿线，把 BPM 变化抵消掉，让视觉滚动速度不变。 */
export function normalizationSv(points: TimingPoint[], start: number, end: number, baseBpm = dominantBpm(points, end)): TimingPoint[] {
  if (!(end > start) || !(baseBpm > 0)) return [];
  const atStart = activeTimingAt(start, points)?.bpm ?? baseBpm;
  const changes: { time: number; bpm: number }[] = [{ time: start, bpm: atStart }];
  for (const p of points) {
    if (p.uninherited && p.time > start && p.time < end) changes.push({ time: p.time, bpm: p.bpm });
  }
  return changes.filter((c) => c.bpm > 0).map((c) => makeGreenPoint(c.time, baseBpm / c.bpm));
}

/** 顿挫波形里低位的 SV：峰值段占 f，其余时间取使整周期平均滚速为 1 的值。 */
export function stutterLowSv(peakSv: number, peakFraction: number): number {
  const f = Math.max(0.05, Math.min(0.95, peakFraction));
  return Math.max(MIN_SV, (1 - clampSv(peakSv) * f) / (1 - f));
}

/** 每 cycleBeats 拍一个周期：先峰值保持 f，再落到补偿值。 */
export function stutterSv(points: TimingPoint[], start: number, end: number, peakSv: number, peakFraction: number, cycleBeats: number): TimingPoint[] {
  if (!(end > start) || !(cycleBeats > 0)) return [];
  const f = Math.max(0.05, Math.min(0.95, peakFraction));
  const low = stutterLowSv(peakSv, f);
  const out: TimingPoint[] = [];
  let t = start;
  let guard = 0;
  while (t < end - 0.5 && guard < 5000) {
    const bpm = activeTimingAt(t, points)?.bpm ?? 120;
    const cycle = beatLength(bpm) * cycleBeats;
    out.push(makeGreenPoint(t, peakSv));
    const drop = t + cycle * f;
    if (drop < end - 0.5) out.push(makeGreenPoint(drop, low));
    t += Math.max(1, cycle);
    guard += 1;
  }
  return out;
}

/** 去掉 [start, end] 内的绿线，红线保持不动。 */
export function removeGreensInRange(points: TimingPoint[], start: number, end: number): TimingPoint[] {
  return points.filter((p) => p.uninherited || p.time < start || p.time > end);
}

export function greensInRange(points: TimingPoint[], start: number, end: number): TimingPoint[] {
  return points.filter((p) => !p.uninherited && p.time >= start && p.time <= end);
}

/** 用 generated 替换 [start, end] 内的绿线；返回新数组并按时间排序（同一时刻红线在前）。 */
export function applySvToRange(points: TimingPoint[], start: number, end: number, generated: TimingPoint[]): TimingPoint[] {
  return [...removeGreensInRange(points, start, end), ...generated].sort((a, b) => a.time - b.time || (a.uninherited === b.uninherited ? 0 : a.uninherited ? -1 : 1));
}


/** Sort by time; at equal times a red point comes before the green points that override it. */
function orderEvents(points: readonly TimingPoint[]): TimingPoint[] {
  const rank = (point: TimingPoint): number => (point.uninherited ? 0 : 1);
  return points.slice().sort((a, b) => a.time - b.time || rank(a) - rank(b));
}

export function buildSvMap(points: TimingPoint[], options: SvMapOptions = {}): SvMap {
  // osu!mania 规则：滚动速度始终按 BPM × SV 算；基准 BPM 只用于归一化（默认取占时最长的 BPM）。
  const base = options.baseBpm && options.baseBpm > 0 ? options.baseBpm : referenceBpm(points, options.endMs);
  const cacheKey = "bpm:" + base;
  let bucket = mapCache.get(points);
  if (!bucket) {
    bucket = new Map();
    mapCache.set(points, bucket);
  }
  const known = bucket.get(cacheKey);
  if (known) return known;

  const segments: SvSegment[] = [];
  let noteSv = 1;
  let tempo = base || 120;
  let rate = 1;
  let altered = false;
  for (const event of orderEvents(points)) {
    if (event.uninherited) {
      noteSv = 1;
      if (event.bpm > 0) tempo = event.bpm;
    } else {
      noteSv = Number.isFinite(event.sv) ? Math.max(SV_MIN, Math.min(SV_MAX, event.sv)) : 1;
    }
    const next = clampRate((noteSv * tempo) / base);
    if (next !== 1) altered = true;
    const tail = segments[segments.length - 1];
    if (tail && tail.time === event.time) {
      tail.sv = next;
      rate = next;
      continue;
    }
    if (next === rate) continue;
    segments.push({
      time: event.time,
      sv: next,
      pos: tail ? tail.pos + (event.time - tail.time) * tail.sv : event.time,
    });
    rate = next;
  }
  const result: SvMap = altered && segments.length > 0 ? { segments } : STRAIGHT_SCROLL;
  bucket.set(cacheKey, result);
  return result;
}

export const hasSv = (points: TimingPoint[], options: SvMapOptions = {}): boolean =>
  buildSvMap(points, options).segments.length > 0;

/** Index of the last segment starting at or before `time`, or -1. */
function segmentAt(segments: readonly SvSegment[], time: number): number {
  let low = 0;
  let high = segments.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (segments[mid].time <= time) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return found;
}

/** Scroll position at a song time; a partial `blend` mixes in straight time so the mapping stays invertible. */
export function svPositionAt(map: SvMap, t: number, blend = 1): number {
  const segments = map.segments;
  if (segments.length === 0 || blend <= 0) return t;
  const index = segmentAt(segments, t);
  const pos = index < 0
    ? segments[0].pos - (segments[0].time - t)
    : segments[index].pos + (t - segments[index].time) * segments[index].sv;
  return blend >= 1 ? pos : blend * pos + (1 - blend) * t;
}

/** Exact inverse of svPositionAt for the same blend. */
export function svTimeAt(map: SvMap, pos: number, blend = 1): number {
  const segments = map.segments;
  if (segments.length === 0 || blend <= 0) return pos;
  const weight = Math.min(blend, 1);
  const anchor = (index: number): number =>
    weight >= 1 ? segments[index].pos : weight * segments[index].pos + (1 - weight) * segments[index].time;
  let low = 0;
  let high = segments.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (anchor(mid) <= pos) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  if (found < 0) return segments[0].time - (anchor(0) - pos);
  const seg = segments[found];
  return seg.time + (pos - anchor(found)) / (weight * seg.sv + (1 - weight));
}
