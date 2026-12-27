/** 把 OsuChart 的时间点转成画布使用的 TimingPoint：绿线继承所在红线的 bpm，红线 sv 固定为 1。 */
import type { OsuChart } from "../osu";
import type { TimingPoint } from "../types";

const NO_TIMING: TimingPoint[] = [];

export function toTimingPoints(chart: OsuChart | null): TimingPoint[] {
  if (!chart) return NO_TIMING;
  let bpm = chart.timingPoints.find((p) => p.uninherited && p.bpm !== null)?.bpm ?? 120;
  return chart.timingPoints.map((p, i) => {
    if (p.uninherited && p.bpm !== null) bpm = p.bpm;
    return {
      id: "tp" + i, time: p.time, uninherited: p.uninherited, bpm,
      sv: p.uninherited ? 1 : p.sv ?? 1, meter: p.meter, sampleSet: p.sampleSet ?? 1, sampleIndex: p.sampleIndex ?? 0, volume: p.volume ?? 100, kiai: p.kiai,
      // effects bit3 = omit first barline（taiko/mania），回填到独立字段供 UI 编辑与序列化比较。
      omitFirstBarline: ((p.effects ?? 0) & 8) !== 0, effects: p.effects, rawTokens: p.rawTokens,
    };
  });
}
