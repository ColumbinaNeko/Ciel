import type { ManiaNote, SnapDivisor, TimingPoint } from "../types";
import { snapIntervalAt } from "./timing";

const occupiedUntil = (note: ManiaNote): number =>
  note.endTime !== undefined && note.endTime > note.startTime ? note.endTime : note.startTime;

/** Mirror every column around the middle of the key mode. */
export const mirrorColumns = (notes: ManiaNote[], keyCount: number): ManiaNote[] =>
  notes.map((note) => ({ ...note, column: keyCount - 1 - note.column }));

/** Reverse the selection within its own time span; holds keep their duration and column. */
export function reverseTime(notes: ManiaNote[]): ManiaNote[] {
  if (notes.length < 2) return notes;
  let earliest = Infinity;
  let latest = -Infinity;
  for (const note of notes) {
    earliest = Math.min(earliest, note.startTime);
    latest = Math.max(latest, occupiedUntil(note));
  }
  return notes.map((note) => {
    const end = occupiedUntil(note);
    const start = Math.round(earliest + (latest - end));
    const duration = end - note.startTime;
    const flipped: ManiaNote = {
      ...note,
      startTime: start,
      endTime: duration > 0 ? Math.round(start + duration) : undefined,
    };
    return flipped;
  });
}

/** Stretch or squeeze time around the earliest note (0.5 halves the gaps, 2 doubles them). */
export function scaleTime(notes: ManiaNote[], factor: number): ManiaNote[] {
  if (notes.length < 2 || !(factor > 0) || factor === 1) return notes;
  let anchor = Infinity;
  for (const note of notes) anchor = Math.min(anchor, note.startTime);
  const remap = (time: number): number => Math.round(anchor + (time - anchor) * factor);
  return notes.map((note) => ({
    ...note,
    startTime: remap(note.startTime),
    endTime: note.endTime !== undefined ? remap(note.endTime) : undefined,
  }));
}

/** Give each chord new columns, avoiding lanes that are still held by a long note. */
export function shuffleColumns(notes: ManiaNote[], keyCount: number, random: () => number = Math.random): ManiaNote[] {
  const byMoment = new Map<number, ManiaNote[]>();
  for (const note of notes) {
    const at = Math.round(note.startTime);
    const chord = byMoment.get(at);
    if (chord) chord.push(note);
    else byMoment.set(at, [note]);
  }
  const lanesBusyUntil = new Array<number>(keyCount).fill(-Infinity);
  const result: ManiaNote[] = [];
  const moments = Array.from(byMoment.keys()).sort((a, b) => a - b);
  for (const moment of moments) {
    const chord = byMoment.get(moment)!;
    const open: number[] = [];
    for (let lane = 0; lane < keyCount; lane++) {
      if (lanesBusyUntil[lane] <= moment) open.push(lane);
    }
    if (open.length < chord.length) {
      for (const note of chord) {
        lanesBusyUntil[note.column] = Math.max(lanesBusyUntil[note.column], occupiedUntil(note) + 1);
        result.push(note);
      }
      continue;
    }
    for (let i = open.length - 1; i > 0; i--) {
      const swap = Math.floor(random() * (i + 1));
      const held = open[i];
      open[i] = open[swap];
      open[swap] = held;
    }
    for (let i = 0; i < chord.length; i++) {
      const note = chord[i];
      const lane = open[i];
      lanesBusyUntil[lane] = Math.max(lanesBusyUntil[lane], occupiedUntil(note) + 1);
      result.push({ ...note, column: lane });
    }
  }
  return result;
}

/** 全谱转 LN：每列的音符拉长到下一枚同列音符之前，留 ticksGap 个当前吸附细分；没有下一枚或无变化的保持原样。 */
export function fullLongNotes(notes: ManiaNote[], timingPoints: TimingPoint[], divisor: SnapDivisor, ticksGap: number): ManiaNote[] {
  const lanes = new Map<number, ManiaNote[]>();
  for (const n of notes) {
    const lane = lanes.get(n.column);
    if (lane) lane.push(n); else lanes.set(n.column, [n]);
  }
  const nextStart = new Map<string, number>();
  for (const lane of lanes.values()) {
    lane.sort((a, b) => a.startTime - b.startTime);
    for (let i = 0; i < lane.length - 1; i++) nextStart.set(lane[i].id, lane[i + 1].startTime);
  }
  const gap = Math.max(0, ticksGap);
  return notes.map((n) => {
    const next = nextStart.get(n.id);
    if (next === undefined) return n;
    const interval = snapIntervalAt(n.startTime, timingPoints, divisor);
    const end = Math.round(next - gap * interval);
    const curEnd = n.endTime ?? n.startTime;
    if (end <= n.startTime || end <= curEnd) return n;
    return { ...n, endTime: end };
  });
}

/** 全谱转单点：去掉所有长条的尾巴。 */
export function fullRiceNotes(notes: ManiaNote[]): ManiaNote[] {
  return notes.map((n) => {
    if (n.endTime === undefined) return n;
    const { endTime: _dropped, ...rice } = n;
    return rice;
  });
}

/** 只把 ids 选区里的音符转 LN；尾巴仍量到全谱同列下一枚，不会穿过没选中的音符。 */
export function fullLongNotesWithin(notes: ManiaNote[], ids: ReadonlySet<string>, timingPoints: TimingPoint[], divisor: SnapDivisor, ticksGap: number): ManiaNote[] {
  if (!ids.size) return notes;
  const filled = new Map(fullLongNotes(notes, timingPoints, divisor, ticksGap).map((n) => [n.id, n]));
  return notes.map((n) => (ids.has(n.id) ? (filled.get(n.id) ?? n) : n));
}

/** 只把选区里的长条转单点。 */
export function fullRiceNotesWithin(notes: ManiaNote[], ids: ReadonlySet<string>): ManiaNote[] {
  if (!ids.size) return notes;
  return notes.map((n) => {
    if (!ids.has(n.id) || n.endTime === undefined) return n;
    const { endTime: _dropped, ...rice } = n;
    return rice;
  });
}

/** 把选区里长条的尾巴移动 deltaMs；尾巴不越过头，缩短时至少保留 minLengthMs 毫秒。 */
export function shiftLongNoteEnds(notes: ManiaNote[], ids: ReadonlySet<string>, deltaMs: number, minLengthMs = 1): ManiaNote[] {
  if (!ids.size || deltaMs === 0) return notes;
  const floor = Math.max(1, Math.round(minLengthMs));
  return notes.map((n) => {
    if (!ids.has(n.id) || n.endTime === undefined || n.endTime <= n.startTime) return n;
    const end = Math.max(n.startTime + floor, Math.round(n.endTime + deltaMs));
    return end === n.endTime ? n : { ...n, endTime: end };
  });
}

/** 把选区里短于 minMs 的长条退回单点。 */
export function dropShortLongNotes(notes: ManiaNote[], ids: ReadonlySet<string>, minMs: number): ManiaNote[] {
  if (!ids.size || minMs <= 0) return notes;
  return notes.map((n) => {
    if (!ids.has(n.id) || n.endTime === undefined) return n;
    if (n.endTime - n.startTime >= minMs) return n;
    const { endTime: _dropped, ...rice } = n;
    return rice;
  });
}

type SoundFields = Pick<ManiaNote, "hitSound" | "sampleSet" | "additionSet" | "sampleIndex" | "sampleVolume" | "sampleFile">;
function soundOf(n: ManiaNote): SoundFields {
  return { hitSound: n.hitSound, sampleSet: n.sampleSet, additionSet: n.additionSet, sampleIndex: n.sampleIndex, sampleVolume: n.sampleVolume, sampleFile: n.sampleFile };
}
function hasSound(s: SoundFields): boolean {
  return (s.hitSound ?? 0) !== 0 || (s.sampleFile ?? "") !== "";
}

/** 把 source 的打击音按时间就近（同列优先、容差 toleranceMs）拷给 target；只返回真正变了的音符。 */
export function copyHitsounds(target: ManiaNote[], source: ManiaNote[], toleranceMs = 2): { before: ManiaNote[]; after: ManiaNote[]; changed: number } {
  const byTime = new Map<number, ManiaNote[]>();
  for (const s of source) {
    const key = Math.round(s.startTime);
    const bucket = byTime.get(key);
    if (bucket) bucket.push(s); else byTime.set(key, [s]);
  }
  const before: ManiaNote[] = [];
  const after: ManiaNote[] = [];
  const tol = Math.max(0, Math.round(toleranceMs));
  for (const t of target) {
    const center = Math.round(t.startTime);
    let best: ManiaNote | null = null;
    let bestScore = Infinity;
    for (let dt = -tol; dt <= tol; dt++) {
      for (const s of byTime.get(center + dt) ?? []) {
        const score = Math.abs(s.startTime - t.startTime) + (s.column === t.column ? 0 : 1000);
        if (score < bestScore) { bestScore = score; best = s; }
      }
    }
    if (!best) continue;
    const sound = soundOf(best);
    const cur = soundOf(t);
    const same = (Object.keys(sound) as (keyof SoundFields)[]).every((k) => sound[k] === cur[k]);
    if (same) continue;
    before.push(t);
    after.push({ ...t, ...sound });
  }
  return { before, after, changed: after.length };
}

/** 有多少音符带着打击音。 */
export function countHitsounds(notes: readonly ManiaNote[]): number {
  let count = 0;
  for (const n of notes) if (hasSound(soundOf(n))) count++;
  return count;
}
