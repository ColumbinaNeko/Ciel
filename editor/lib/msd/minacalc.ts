import { makeWasiStubs } from "./wasi";
export type MsdKey = "overall"|"stream"|"jumpstream"|"handstream"|"stamina"|"jackspeed"|"chordjack"|"technical";
export type MsdRating = Record<MsdKey, number>;
export type MsdRow = { mask: number; timeSec: number };
const KEYS: MsdKey[] = ["overall","stream","jumpstream","handstream","stamina","jackspeed","chordjack","technical"];
type Ex = { memory: WebAssembly.Memory; _initialize?: () => void; msd_version: () => number; msd_create: () => number; msd_destroy: (h: number) => void; msd_compute: (h: number, m: number, t: number, n: number, k: number, r: number, o: number) => number; malloc: (n: number) => number; free: (p: number) => void };
export function msdSupportsKeyCount(k: number): boolean { return k === 4 || k === 6 || k === 7; }
export async function loadMinacalc(bytes: BufferSource) {
  let memory: WebAssembly.Memory | null = null;
  const { instance } = await WebAssembly.instantiate(bytes, { wasi_snapshot_preview1: makeWasiStubs(() => memory!) });
  const ex = instance.exports as unknown as Ex; memory = ex.memory; ex._initialize?.();
  const handle = ex.msd_create();
  const version = ex.msd_version();
  const compute = (rows: MsdRow[], keys: number, rate = 1): MsdRating => {
    const n = rows.length; const m = ex.malloc(Math.max(4, n * 4)); const t = ex.malloc(Math.max(4, n * 4)); const o = ex.malloc(32);
    try {
      const masks = new Uint32Array(ex.memory.buffer, m, n); const times = new Float32Array(ex.memory.buffer, t, n);
      for (let i = 0; i < n; i++) { masks[i] = rows[i].mask; times[i] = rows[i].timeSec; }
      ex.msd_compute(handle, m, t, n, keys, rate, o);
      const out = new Float32Array(ex.memory.buffer, o, 8); const rating = {} as MsdRating;
      KEYS.forEach((k, i) => { const v = out[i]; rating[k] = Number.isFinite(v) ? Math.max(0, v) : 0; });
      return rating;
    } finally { ex.free(m); ex.free(t); ex.free(o); }
  };
  return { version, compute };
}
export type Minacalc = Awaited<ReturnType<typeof loadMinacalc>>;
export function notesToMsdRows(notes: readonly { column: number; startTime: number }[], keyCount: number): MsdRow[] {
  const byTime = new Map<number, number>();
  for (const n of notes) { if (n.column < 0 || n.column >= keyCount) continue; const ms = Math.round(n.startTime); byTime.set(ms, (byTime.get(ms) ?? 0) | (1 << n.column)); }
  return [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([ms, mask]) => ({ mask, timeSec: ms / 1000 }));
}

/** 一帧技能分：覆盖窗口中间 stepSec 的时间段，row 时间已平移到窗口起点。 */
export type SkillsetWindow = { startSec: number; endSec: number; rows: MsdRow[] };

/**
 * 为技能分布图切出重叠窗口：每窗 windowSec 长、步进 stepSec；MinaCalc 对整窗评分，
 * 分值记在窗口中间的 stepSec 上，相邻柱首尾相接。行时间平移到窗口起点，让它像一份短谱。
 */
export function skillsetWindows(rows: MsdRow[], windowSec = 6, stepSec = 1.5, minRows = 4): SkillsetWindow[] {
  if (rows.length < minRows) return [];
  const first = rows[0].timeSec;
  const last = rows[rows.length - 1].timeSec;
  const pad = (windowSec - stepSec) / 2;
  const windows: SkillsetWindow[] = [];
  let from = 0;
  for (let start = first - pad; start <= last; start += stepSec) {
    const end = start + windowSec;
    while (from < rows.length && rows[from].timeSec < start) from++;
    let to = from;
    while (to < rows.length && rows[to].timeSec < end) to++;
    if (to - from >= minRows) {
      const middle = start + pad;
      windows.push({
        startSec: Math.max(0, middle),
        endSec: middle + stepSec,
        rows: rows.slice(from, to).map((row) => ({ mask: row.mask, timeSec: row.timeSec - start })),
      });
    }
  }
  return windows;
}

/** 传给 Worker 的两条类型化数组（转移所有权，不复制）。 */
export type PackedMsdRows = { masks: Uint32Array; times: Float64Array };
export function packMsdRows(rows: MsdRow[]): PackedMsdRows {
  const masks = new Uint32Array(rows.length);
  const times = new Float64Array(rows.length);
  for (let i = 0; i < rows.length; i++) { masks[i] = rows[i].mask; times[i] = rows[i].timeSec; }
  return { masks, times };
}
export function unpackMsdRows(packed: PackedMsdRows): MsdRow[] {
  const rows: MsdRow[] = new Array(packed.masks.length);
  for (let i = 0; i < packed.masks.length; i++) rows[i] = { mask: packed.masks[i], timeSec: packed.times[i] };
  return rows;
}
