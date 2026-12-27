/** 编辑器视觉时钟：按帧时间 × 倍率自行平滑积分，再用媒体快照位置做硬/软对齐；脱离 EditorShell 便于独立测试与复用。 */
import { useCallback, useRef } from "react";
import type { MediaSnapshot } from "../../media";

export function useEditorClock(snap: MediaSnapshot, trackMatches: boolean, durationMs: number) {
  const playingNow = snap.playing && trackMatches && durationMs > 0;
  const liveRate = typeof snap.playbackRate === "number" && snap.playbackRate > 0 ? snap.playbackRate : 1;
  const clockRef = useRef({ pos: snap.positionMs, playing: false, rate: 1, virtual: snap.positionMs, last: performance.now() });
  {
    const c = clockRef.current;
    const now = performance.now();
    if (c.playing !== playingNow || c.rate !== liveRate) {
      c.playing = playingNow; c.rate = liveRate; c.pos = snap.positionMs; c.virtual = snap.positionMs; c.last = now;
    } else if (!playingNow) {
      if (c.pos !== snap.positionMs) { c.pos = snap.positionMs; c.virtual = snap.positionMs; c.last = now; }
    } else {
      c.pos = snap.positionMs;
      // seek / 长时间卡顿恢复时直接硬对齐；其余交给逐帧积分。
      if (Math.abs(snap.positionMs - c.virtual) > 300) { c.virtual = snap.positionMs; c.last = now; }
    }
  }
  const getCurrentTime = useCallback((): number => {
    const c = clockRef.current;
    const now = performance.now();
    const dt = Math.max(0, now - c.last);
    c.last = now;
    if (!c.playing) return c.pos;
    c.virtual += dt * c.rate;
    return c.virtual;
  }, []);
  return { getCurrentTime, playingNow };
}
