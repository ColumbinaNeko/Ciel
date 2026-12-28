import { useEffect, useRef, useState } from "react";
import type { ManiaNote } from "../types";
import type { SkillsetPoint } from "../skillset";
import { msdSupportsKeyCount, notesToMsdRows, packMsdRows } from "../lib/msd/minacalc";
import type { MsdWorkerRequest, MsdWorkerResponse } from "../lib/msd/msdWorker";

const DEBOUNCE_MS = 600;

type Analysis = {
  documentId: string;
  keyCount: number;
  notes: readonly ManiaNote[];
  points: SkillsetPoint[];
};

/** Keep the last complete analysis visible only for edits of the same document. */
export function useRealSkillset(notes: readonly ManiaNote[], keyCount: number, enabled: boolean, documentId: string) {
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const worker = useRef<Worker | null>(null);
  const active = enabled && notes.length > 0 && msdSupportsKeyCount(keyCount);
  useEffect(() => {
    if (!active) return;
    return () => {
      worker.current?.terminate();
      worker.current = null;
    };
  }, [active]);
  useEffect(() => {
    if (!active) { setAnalysis(null); return; }
    let busy = false;
    const finish = (points: SkillsetPoint[]) => setAnalysis({ documentId, keyCount, notes, points });
    const timer = window.setTimeout(() => {
      const rows = notesToMsdRows(notes, keyCount);
      if (rows.length < 4 || typeof Worker === "undefined") return finish([]);
      try {
        const target = worker.current ??= new Worker(new URL("../lib/msd/msdWorker", import.meta.url), { type: "module" });
        busy = true;
        target.onmessage = (event: MessageEvent<MsdWorkerResponse>) => {
          if (worker.current !== target) return;
          busy = false;
          finish(event.data.timeline ?? []);
        };
        target.onerror = () => {
          if (worker.current !== target) return;
          target.terminate();
          worker.current = null;
          busy = false;
          finish([]);
        };
        const packed = packMsdRows(rows);
        target.postMessage(
          { id: 1, masks: packed.masks, times: packed.times, keyCount, kind: "timeline" } satisfies MsdWorkerRequest,
          [packed.masks.buffer as ArrayBuffer, packed.times.buffer as ArrayBuffer],
        );
      } catch {
        worker.current?.terminate();
        worker.current = null;
        busy = false;
        finish([]);
      }
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      // MinaCalc is synchronous inside the worker. Terminate only unfinished jobs.
      if (busy) {
        worker.current?.terminate();
        worker.current = null;
      }
    };
  }, [active, notes, keyCount, documentId]);
  return active && analysis?.documentId === documentId && analysis.keyCount === keyCount ? analysis : null;
}
