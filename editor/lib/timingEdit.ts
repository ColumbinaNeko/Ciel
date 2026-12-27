/** 时间点编辑用的小工具：红/绿线工厂与区间内生效的 SV 查询。 */
import { clampSv, uid, type TimingPoint } from "../types";
import { sortedPoints } from "./timing";

/** 绿线在 .osu 里的 beatLength 写法（-100 / SV），只用于界面提示。 */
export const svToBeatLength = (sv: number): number => -100 / clampSv(sv);

const DEFAULTS = { bpm: 120, sv: 1, meter: 4, sampleSet: 1, sampleIndex: 0, volume: 100, kiai: false, omitFirstBarline: false };

export function makeRedPoint(time: number, bpm = 120, extra: Partial<TimingPoint> = {}): TimingPoint {
  return {
    ...DEFAULTS,
    id: uid("tp"),
    time: Number.isFinite(time) ? time : 0,
    uninherited: true,
    bpm,
    ...extra,
  };
}

export function makeGreenPoint(time: number, sv = 1, extra: Partial<TimingPoint> = {}): TimingPoint {
  return {
    ...DEFAULTS,
    id: uid("tp"),
    time: Number.isFinite(time) ? time : 0,
    uninherited: false,
    sv: clampSv(sv),
    ...extra,
  };
}

/** 时刻 time 处生效的采样/Kiai/effects 状态（供新建红/绿线继承，避免插入点意外关掉 Kiai 或重置音量/采样）。 */
export function activeTimingStateAt(
  time: number,
  points: TimingPoint[],
): Pick<TimingPoint, "sampleSet" | "sampleIndex" | "volume" | "kiai" | "effects" | "omitFirstBarline"> {
  let active: TimingPoint | null = null;
  for (const p of sortedPoints(points)) {
    if (p.time <= time) active = p;
    else break;
  }
  return {
    sampleSet: active?.sampleSet ?? 1,
    sampleIndex: active?.sampleIndex ?? 0,
    volume: active?.volume ?? 100,
    kiai: active?.kiai ?? false,
    effects: active?.effects,
    omitFirstBarline: active ? active.omitFirstBarline ?? ((active.effects ?? 0) & 8) !== 0 : false,
  };
}

/** 时刻 time 处真正生效的 SV：之后最近的时间点是绿线才取它的 sv，否则重置为 1。 */
export function effectiveSvAt(time: number, points: TimingPoint[]): number {
  const ordered = sortedPoints(points);
  let found = -1;
  for (let i = 0; i < ordered.length; i++) if (ordered[i].time <= time) found = i;
  if (found < 0 || ordered[found].uninherited) return 1;
  return ordered[found].sv;
}
