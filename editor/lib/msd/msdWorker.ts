/** MinaCalc Web Worker：整谱评分或技能分布时间轴，避免在界面线程上同步计算。 */
import wasmUrl from "./minacalc.wasm?url";
import { loadMinacalc, skillsetWindows, unpackMsdRows, type Minacalc } from "./minacalc";

export type MsdTimelinePoint = { startSec: number; endSec: number; values: Record<"stream" | "jumpstream" | "handstream" | "jackspeed" | "chordjack" | "technical", number> };
export type MsdWorkerRequest = { id: number; masks: Uint32Array; times: Float64Array; keyCount: number; kind: "timeline" | "rating" };
export type MsdWorkerResponse = { id: number; timeline?: MsdTimelinePoint[] | null; rating?: Record<string, number> | null; error?: string };

const scope = self as unknown as {
  postMessage(message: MsdWorkerResponse): void;
  onmessage: ((event: MessageEvent<MsdWorkerRequest>) => void) | null;
};

let engine: Promise<Minacalc> | null = null;
function getEngine(): Promise<Minacalc> {
  if (!engine) engine = fetch(wasmUrl).then((res) => { if (!res.ok) throw new Error("wasm " + res.status); return res.arrayBuffer(); }).then(loadMinacalc);
  return engine;
}

scope.onmessage = (event) => {
  const { id, keyCount, kind } = event.data;
  const rows = unpackMsdRows({ masks: event.data.masks, times: event.data.times });
  void getEngine().then((calc) => {
    if (kind === "timeline") {
      const timeline: MsdTimelinePoint[] = skillsetWindows(rows).map((window) => {
        const r = calc.compute(window.rows, keyCount);
        return {
          startSec: window.startSec,
          endSec: window.endSec,
          values: { stream: r.stream, jumpstream: r.jumpstream, handstream: r.handstream, jackspeed: r.jackspeed, chordjack: r.chordjack, technical: r.technical },
        };
      });
      scope.postMessage({ id, timeline });
    } else {
      scope.postMessage({ id, rating: calc.compute(rows, keyCount) });
    }
  }).catch((err: unknown) => {
    engine = null;
    scope.postMessage({ id, timeline: null, rating: null, error: err instanceof Error ? err.message : String(err) });
  });
};
