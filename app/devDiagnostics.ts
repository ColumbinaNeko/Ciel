import pkg from "../package.json";
import { resourceStats } from "../shared/resourceStats";
import { media, type MediaSnapshot } from "../media";
import { isDesktop } from "./capabilities";
import { storageWarning } from "./storage";

const events: { id: number; at: string; event: string; detail: string }[] = [];
/** G6：事件自增 id 跨重挂载/清空持续递增，日志行 key 不再依赖会变的列表下标或可能重复的时间戳。 */
let nextEventId = 1;
let dispose: (() => void) | undefined;

function record(event: string, detail = "") {
  events.push({ id: nextEventId++, at: new Date().toISOString(), event, detail });
  if (events.length > 100) events.shift();
}

// Never stringify console arguments or exceptions. They can contain absolute paths and chart data.
function describe(value: unknown) {
  if (!(value instanceof Error)) return "unknown";
  const type = /^(Type|Range|Syntax|Reference|URI|Eval|Abort|Network|NotAllowed|QuotaExceeded)?Error$/.test(value.name)
    ? value.name : "Error";
  const frame = value.stack?.match(/\/(?:app|editor|main|shared|media)\/[\w./-]+\.[jt]sx?(?:\?[^:\s]*)?:\d+:\d+/);
  return frame ? type + " " + frame[0].replace(/\?[^:]*/, "") : type;
}

const known = new Set([
  "[ciel] desktop store save failed", "[ciel] desktop store load failed", "[ciel] web storage save failed",
  "[ciel] display settings", "[ciel] window destroy", "[ciel] startup", "[ciel] reveal",
  "[media] listener failed", "[media] queue listener failed",
]);

export function installDiagnostics() {
  if (dispose) return;
  const onError = (e: ErrorEvent) => record("error", describe(e.error));
  const onReject = (e: PromiseRejectionEvent) => record("promise", describe(e.reason));
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onReject);
  const restore = (["warn", "error"] as const).map(level => {
    const original = console[level];
    const wrapped = (...args: unknown[]) => {
      original.apply(console, args);
      const label = typeof args[0] === "string" && known.has(args[0]) ? args[0] : "";
      if (label || args[0] instanceof Error) record(level, (label + " " + describe(args[label ? 1 : 0])).trim());
    };
    console[level] = wrapped;
    return () => { if (console[level] === wrapped) console[level] = original; };
  });
  let prev = media.getSnapshot();
  const unsubscribe = media.subscribe(next => {
    if (prev.track !== next.track || prev.playing !== next.playing || prev.error !== next.error ||
        prev.playbackRate !== next.playbackRate || prev.owner !== next.owner) {
      record("media", JSON.stringify(playback(next)));
    }
    prev = next;
  });
  const seek = (e: Event) => {
    const ms = (e as CustomEvent).detail;
    if (Number.isFinite(ms)) record("seek", Math.round(ms) + " ms");
  };
  window.addEventListener("ciel:dev-seek", seek);
  record("startup");
  dispose = () => {
    unsubscribe();
    restore.forEach(fn => fn());
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onReject);
    window.removeEventListener("ciel:dev-seek", seek);
    dispose = undefined;
  };
  return dispose;
}

function playback(s: MediaSnapshot) {
  return { owner: s.owner, playing: s.playing, positionMs: s.positionMs, durationMs: s.durationMs,
    rate: s.playbackRate, error: !!s.error };
}

export function markEvent() { record("marker"); }
export function clearEvents() { events.length = 0; }
export function diagnostics() {
  return {
    version: pkg.version, runtime: isDesktop() ? "Tauri" : "Web",
    resources: { ...resourceStats },
    viewport: [window.innerWidth, window.innerHeight], pixelRatio: window.devicePixelRatio,
    storageBlocked: !!storageWarning(), playback: playback(media.getSnapshot()),
    events: events.slice(),
  };
}

if (import.meta.hot) import.meta.hot.dispose(() => dispose?.());
