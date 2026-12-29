/** 编辑器视觉时钟：按帧时间 × 倍率外推，并用每次媒体快照位置对齐；脱离 EditorShell 便于独立测试与复用。 */
import { useCallback, useRef } from "react";
import type { MediaSnapshot } from "../../media";
import { createEditorClock, readEditorClock, syncEditorClock } from "../lib/editorClock";

export function useEditorClock(snap: MediaSnapshot, trackMatches: boolean, durationMs: number) {
  const playingNow = snap.playing && trackMatches && durationMs > 0;
  const liveRate = typeof snap.playbackRate === "number" && snap.playbackRate > 0 ? snap.playbackRate : 1;
  const clockRef = useRef(createEditorClock(snap.positionMs, performance.now()));
  syncEditorClock(clockRef.current, snap.positionMs, playingNow, liveRate, performance.now());
  const getCurrentTime = useCallback((): number => {
    return readEditorClock(clockRef.current, performance.now());
  }, []);
  return { getCurrentTime, playingNow };
}
