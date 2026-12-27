import type { ManiaNote } from "./types";
/** 技能分布图使用的六个流派键，顺序与 SkillsetGraph 的图例一致。 */
export type SkillsetKey = "stream" | "jumpstream" | "handstream" | "jackspeed" | "chordjack" | "technical";
export const SKILLSET_KEYS: SkillsetKey[] = ["stream", "jumpstream", "handstream", "jackspeed", "chordjack", "technical"];
export type SkillsetPoint = { startSec: number; endSec: number; values: Record<SkillsetKey, number> };

/** 流派显示名；键数多于 4 时用更通用的叫法。 */
export function skillsetLabel(key: SkillsetKey, keyCount: number): string {
  const labels: Record<SkillsetKey, string> = { stream: "Stream", jumpstream: "Jumpstream", handstream: "Handstream", jackspeed: "Jackspeed", chordjack: "Chordjack", technical: "Technical" };
  if (keyCount > 4 && key === "jumpstream") return "Chordstream";
  if (keyCount > 4 && key === "handstream") return "Brackets";
  return labels[key];
}

const WINDOW_MS = 2000;
const EMPTY: Record<SkillsetKey, number> = { stream: 0, jumpstream: 0, handstream: 0, jackspeed: 0, chordjack: 0, technical: 0 };

/** 把一段音符按 2s 窗口归为六类形态分。仅作分布图的可视化估算（不是 Etterna MinaCalc 的 MSD）。 */
export function buildSkillsetPoints(notes: readonly ManiaNote[], durationMs: number): SkillsetPoint[] {
  if (!notes.length || !(durationMs > 0)) return [];
  const sorted = [...notes].sort((a, b) => a.startTime - b.startTime);
  // Group notes into chords once (2 ms buckets), then slide a O(n) prefix window.
  type Row = { start: number; size: number; pairs: number; hands: number; holds: number; jack: boolean };
  const rows: Row[] = [];
  for (let i = 0; i < sorted.length; ) {
    const bucket = Math.round(sorted[i].startTime / 2);
    let j = i; let pairs = 0; let hands = 0; let holds = 0;
    while (j < sorted.length && Math.round(sorted[j].startTime / 2) === bucket) {
      if (sorted[j].endTime !== undefined && sorted[j].endTime! > sorted[j].startTime) holds++;
      j++;
    }
    const size = j - i;
    if (size === 2) pairs = 1; if (size >= 3) hands = 1;
    rows.push({ start: sorted[i].startTime, size, pairs, hands, holds, jack: false });
    i = j;
  }
  // Jacks: same column within 180 ms of the previous chord.
  const colByBucket = new Map<number, Set<number>>();
  const noteBucket = (t: number) => Math.round(t / 2);
  for (let i = 0; i < sorted.length; ) {
    const b = noteBucket(sorted[i].startTime);
    const columns = new Set<number>();
    while (i < sorted.length && noteBucket(sorted[i].startTime) === b) { columns.add(sorted[i].column); i++; }
    colByBucket.set(b, columns);
  }
  for (let r = 1; r < rows.length; r++) {
    if (rows[r].start - rows[r - 1].start >= 180) continue;
    const prevCols = colByBucket.get(noteBucket(rows[r - 1].start));
    const curCols = colByBucket.get(noteBucket(rows[r].start));
    if (!prevCols || !curCols) continue;
    for (const c of curCols) if (prevCols.has(c)) { rows[r].jack = true; break; }
  }
  const points: SkillsetPoint[] = [];
  let previousRowsPerSec = 0;
  let left = 0; let right = 0;
  for (let start = 0; start < durationMs; start += WINDOW_MS) {
    const end = Math.min(durationMs, start + WINDOW_MS);
    while (right < rows.length && rows[right].start < end) right++;
    while (left < right && rows[left].start < start) left++;
    const span = (end - start) / 1000;
    const values = { ...EMPTY };
    const count = right - left;
    if (count > 0) {
      let pairs = 0, hands = 0, jacks = 0, holds = 0, chordNotes = 0;
      for (let r = left; r < right; r++) {
        const row = rows[r]; chordNotes += row.size; pairs += row.pairs; hands += row.hands; jacks += row.jack ? 1 : 0; holds += row.holds;
      }
      const rowsPerSec = count / span;
      const nps = chordNotes / span;
      const nonSingle = (pairs + hands) / Math.max(1, count);
      values.stream = nps * Math.max(0, 1 - nonSingle) * 1.15 + rowsPerSec * 0.3;
      values.jumpstream = (pairs / span) * 2.6 + nps * 0.35 * Math.min(1, nonSingle * 2);
      values.handstream = (hands / span) * 3.2 + nps * 0.25 * Math.min(1, (hands / Math.max(1, count)) * 2);
      values.jackspeed = (jacks / span) * 3.4;
      values.chordjack = ((pairs + hands) / span) * 1.8 / Math.max(1, span) + values.jackspeed * 0.45;
      values.technical = (holds / Math.max(1, count)) * rowsPerSec * 1.2 + Math.abs(rowsPerSec - previousRowsPerSec) * 1.4 + nonSingle * rowsPerSec * 0.4;
      previousRowsPerSec = rowsPerSec;
    }
    points.push({ startSec: start / 1000, endSec: end / 1000, values });
  }
  return points;
}
