import { useEffect, useState } from "react";
import type { ManiaNote } from "../types";
import type { SkillsetPoint } from "../skillset";
import { msdSupportsKeyCount, notesToMsdRows, packMsdRows } from "../lib/msd/minacalc";
import type { MsdWorkerRequest, MsdWorkerResponse } from "../lib/msd/msdWorker";

const DEBOUNCE_MS = 600;

let worker: Worker | null = null;
let workerBroken = false;
let nextId = 1;
const pending = new Map<number, (points: SkillsetPoint[] | null) => void>();

function getWorker(): Worker | null {
  if (workerBroken || typeof Worker === "undefined") return null;
  if (!worker) {
    try {
      worker = new Worker(new URL("../lib/msd/msdWorker", import.meta.url), { type: "module" });
      worker.onmessage = (event: MessageEvent<MsdWorkerResponse>) => {
        const resolve = pending.get(event.data.id);
        if (!resolve) return;
        pending.delete(event.data.id);
        resolve(event.data.timeline ?? null);
      };
      worker.onerror = () => {
        workerBroken = true;
        for (const resolve of pending.values()) resolve(null);
        pending.clear();
        worker?.terminate();
        worker = null;
      };
    } catch {
      workerBroken = true;
      return null;
    }
  }
  return worker;
}

/** 真实 Etterna MinaCalc（MIT）：6s 窗口、1.5s 步进的技能分值；Web Worker 计算，停手 600ms 后重算。 */
export function useRealSkillset(notes: readonly ManiaNote[], keyCount: number, durationMs: number): SkillsetPoint[] | null {
  const [points, setPoints] = useState<SkillsetPoint[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!notes.length || !msdSupportsKeyCount(keyCount) || !(durationMs > 0)) { setPoints([]); return; }
    const timer = window.setTimeout(() => {
      const rows = notesToMsdRows(notes, keyCount);
      if (rows.length <= 1) { if (!cancelled) setPoints([]); return; }
      const target = getWorker();
      if (!target) { if (!cancelled) setPoints([]); return; }
      const id = nextId++;
      pending.set(id, (result) => { if (!cancelled) setPoints(result ?? []); });
      const packed = packMsdRows(rows);
      target.postMessage(
        { id, masks: packed.masks, times: packed.times, keyCount, kind: "timeline" } satisfies MsdWorkerRequest,
        [packed.masks.buffer as ArrayBuffer, packed.times.buffer as ArrayBuffer],
      );
    }, DEBOUNCE_MS);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [notes, keyCount, durationMs]);
  return points;
}
