import type { ManiaNote } from "../types";
/** 按 notes 数组引用缓存计算结果（编辑器用新数组替换旧数组，不原地改）。 */
export function memoByNotes<Args extends unknown[], R>(compute: (notes: ManiaNote[], ...args: Args) => R): (notes: ManiaNote[], ...args: Args) => R {
  const cache = new WeakMap<ManiaNote[], Map<string, R>>();
  return (notes, ...args) => {
    let bucket = cache.get(notes);
    if (!bucket) { bucket = new Map(); cache.set(notes, bucket); }
    const key = args.join("|");
    if (!bucket.has(key)) bucket.set(key, compute(notes, ...args));
    return bucket.get(key) as R;
  };
}
export type NotesByTime = { list: ManiaNote[]; maxDur: number };
/** 按开始时间排好的音符列表与最长长条时长。 */
export const notesByTime = memoByNotes((notes): NotesByTime => {
  const list = [...notes].sort((a, b) => a.startTime - b.startTime);
  let maxDur = 0;
  for (const n of list) if (n.endTime !== undefined) maxDur = Math.max(maxDur, n.endTime - n.startTime);
  return { list, maxDur };
});
/** 有序列表中第一个开始时间 >= time 的下标（二分）。 */
export function firstNoteFrom(list: readonly ManiaNote[], time: number): number {
  let lo = 0, hi = list.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].startTime < time) lo = mid + 1; else hi = mid; }
  return lo;
}
