/** Mania 星数（SR）：按分段 strain 模型合算的最小实现
 *  （400ms 一段、按列/整体衰减、长条加成、段峰值 0.9 加权、0.018 系数）。
 *  同刻音符保持谱面顺序稳定处理；少数多押同拍的末位小数可能和 osu! 官方结果略有差别。
 *  starColor / starTier 给出难度行内的星色，沿用原有观感对应的亮度频段。 */
import type { ManiaNote } from "../types";

const SECTION_MS = 400;
const PEAK_WEIGHT = 0.9;
const COLUMN_DECAY_SEC = 0.125;
const TOTAL_DECAY_SEC = 0.3;
const RELEASE_MID_MS = 30;
const RELEASE_CURVE = 0.27;
const STAR_MULTIPLIER = 0.018;

type Hit = { start: number; end: number; column: number };
type Hold = { start: number; end: number };

const decayOver = (value: number, ms: number, base: number): number =>
  value * Math.pow(base, ms / 1000);

const releaseCurve = (ms: number): number =>
  1 / (1 + Math.exp(RELEASE_CURVE * (RELEASE_MID_MS - ms)));

/** osu-framework DefinitelyBigger：mania 的 1ms 容差。 */
const clearlyGreater = (a: number, b: number): boolean => a - 1 > b;

export function computeStarRating(
  notes: ManiaNote[],
  keyCount: number,
  clockRate = 1,
): number {
  if (notes.length < 2 || keyCount <= 0) return 0;
  const rate = Number.isFinite(clockRate) && clockRate > 0 ? clockRate : 1;

  // 与导出到 .osu 的整数毫秒对齐；列号夹在 [0, keys-1]。
  const hits: Hit[] = notes
    .map((note) => {
      const start = Math.round(note.startTime);
      const end =
        note.endTime !== undefined && note.endTime > note.startTime
          ? Math.round(note.endTime)
          : start;
      return {
        start,
        end,
        column: Math.max(0, Math.min(keyCount - 1, note.column)),
      };
    })
    .sort((a, b) => a.start - b.start);

  const columnStrain: number[] = new Array<number>(keyCount).fill(0);
  const holding: (Hold | null)[] = new Array<Hold | null>(keyCount).fill(null);
  let strongestColumn = 0;
  let sharedStrain = 1;
  let currentStrain = 0;
  let sectionEnd = 0;
  let sectionPeak = 0;
  const peaks: number[] = [];

  for (let i = 1; i < hits.length; i++) {
    const hit = hits[i];
    const prevHit = hits[i - 1];
    const at = hit.start / rate;
    const until = hit.end / rate;
    const gap = (hit.start - prevHit.start) / rate;

    if (i === 1) sectionEnd = Math.ceil(at / SECTION_MS) * SECTION_MS;
    while (at > sectionEnd) {
      peaks.push(sectionPeak);
      const elapsed = sectionEnd - prevHit.start / rate;
      sectionPeak =
        decayOver(strongestColumn, elapsed, COLUMN_DECAY_SEC) +
        decayOver(sharedStrain, elapsed, TOTAL_DECAY_SEC);
      sectionEnd += SECTION_MS;
    }

    // 压在更早开始的长条里：单列应变 ×1.25。
    let columnHoldBonus = 1;
    for (const held of holding) {
      if (
        held &&
        clearlyGreater(held.end, until) &&
        clearlyGreater(at, held.start)
      ) {
        columnHoldBonus = 1.25;
        break;
      }
    }

    // 交叠长条松手判定的加成。
    let overlaps = false;
    let sharedHoldBonus = 1;
    let nearestRelease = Math.abs(until - at);
    for (const held of holding) {
      if (!held) continue;
      if (
        clearlyGreater(held.end, at) &&
        clearlyGreater(until, held.end) &&
        clearlyGreater(at, held.start)
      ) {
        overlaps = true;
      }
      if (clearlyGreater(held.end, until) && clearlyGreater(at, held.start)) {
        sharedHoldBonus = 1.25;
      }
      nearestRelease = Math.min(nearestRelease, Math.abs(until - held.end));
    }
    const releaseBonus = overlaps ? releaseCurve(nearestRelease) : 0;

    const lastInColumn = holding[hit.column];
    const sinceColumn = lastInColumn ? at - lastInColumn.start : at;
    columnStrain[hit.column] =
      decayOver(columnStrain[hit.column], sinceColumn, COLUMN_DECAY_SEC) +
      2 * columnHoldBonus;

    // 同拍多押取最难的列，顺序不影响和弦结果。
    strongestColumn =
      gap <= 1
        ? Math.max(strongestColumn, columnStrain[hit.column])
        : columnStrain[hit.column];

    sharedStrain =
      decayOver(sharedStrain, gap, TOTAL_DECAY_SEC) +
      (1 + releaseBonus) * sharedHoldBonus;

    currentStrain = strongestColumn + sharedStrain;
    sectionPeak = Math.max(currentStrain, sectionPeak);
    holding[hit.column] = { start: at, end: until };
  }
  peaks.push(sectionPeak);

  const ranked = peaks.filter((peak) => peak > 0).sort((a, b) => b - a);
  let total = 0;
  for (let i = 0, weight = 1; i < ranked.length; i++, weight *= PEAK_WEIGHT) {
    total += ranked[i] * weight;
  }
  return total * STAR_MULTIPLIER;
}

/* ---- 难度行内星色档位：沿用既有配色的亮度区间 ---- */
type Stop = { star: number; rgb: [number, number, number] };
const STAR_SPECTRUM: Stop[] = [
  { star: 0.1, rgb: [66, 144, 251] },
  { star: 1.25, rgb: [79, 192, 255] },
  { star: 2.0, rgb: [79, 255, 213] },
  { star: 2.5, rgb: [124, 255, 79] },
  { star: 3.3, rgb: [246, 240, 92] },
  { star: 4.2, rgb: [255, 128, 104] },
  { star: 4.9, rgb: [255, 78, 111] },
  { star: 5.8, rgb: [198, 69, 184] },
  { star: 6.7, rgb: [101, 99, 222] },
  { star: 7.7, rgb: [24, 21, 142] },
  { star: 9.0, rgb: [0, 0, 0] },
];

function channelsAt(star: number): [number, number, number] {
  if (star <= 0.05) return [170, 170, 170];
  const list = STAR_SPECTRUM;
  if (star <= list[0].star) return list[0].rgb;
  const last = list[list.length - 1];
  if (star >= last.star) return last.rgb;
  for (let i = 0; i < list.length - 1; i++) {
    const lo = list[i];
    const hi = list[i + 1];
    if (star >= lo.star && star <= hi.star) {
      const t = (star - lo.star) / (hi.star - lo.star);
      return [
        Math.round(lo.rgb[0] + (hi.rgb[0] - lo.rgb[0]) * t),
        Math.round(lo.rgb[1] + (hi.rgb[1] - lo.rgb[1]) * t),
        Math.round(lo.rgb[2] + (hi.rgb[2] - lo.rgb[2]) * t),
      ];
    }
  }
  return last.rgb;
}

export function starColor(star: number): string {
  const c = channelsAt(star);
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

export function starTier(star: number): string {
  if (star < 2.0) return "Easy";
  if (star < 2.7) return "Normal";
  if (star < 4.0) return "Hard";
  if (star < 5.3) return "Insane";
  if (star < 6.5) return "Expert";
  return "Expert+";
}