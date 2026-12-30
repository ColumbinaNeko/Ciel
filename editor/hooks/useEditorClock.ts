/** 编辑器视觉时钟：实时时钟按帧时间 × 倍率外推，并在每次媒体快照到达时对齐；
 *  另叠一层 seek 缓动（画面时间 = 基准 + 衰减偏移），供画布与时间轴平滑滑过去。
 *  播放中的 seek 在解码落地前按目标外推，落地后把领先量缓慢吸收掉（见 seekVisualClock）。 */
import { useCallback, useLayoutEffect, useRef } from "react";
import { media, type MediaSnapshot } from "../../media";
import { createEditorClock, readEditorClock, syncEditorClock } from "../lib/editorClock";
import { createSeekVisualClock } from "../lib/seekVisualClock";
import type { AudioSeekTransition } from "../lib/audioSeek";

export function useEditorClock(snap: MediaSnapshot, trackMatches: boolean, durationMs: number, timeScale: number) {
  const playingNow = snap.playing && trackMatches && durationMs > 0;
  const liveRate = typeof snap.playbackRate === "number" && snap.playbackRate > 0 ? snap.playbackRate : 1;
  const clockRef = useRef(createEditorClock(snap.positionMs, performance.now()));
  const visualRef = useRef(createSeekVisualClock());
  // 时钟同步放在提交之后（layout effect）：被取消/丢弃的渲染不再提前改 ref，同帧多次渲染也只有最后提交的一次生效（F8）。
  useLayoutEffect(() => {
    const now = performance.now();
    syncEditorClock(clockRef.current, snap.positionMs, playingNow, liveRate, now);
    // 播放中 seek 还没落地就被暂停/切走：seekTarget 会被 syncEditorClock 清掉，视觉时钟同步“落地”停止外推。
    if (!playingNow) visualRef.current.land(now);
  });
  const markSeek = useCallback((target: number) => {
    const clock = clockRef.current;
    const now = performance.now();
    clock.seekDeadline = now + 1500;
    clock.seekTarget = clock.playing ? target : undefined;
    if (!clock.playing) {
      // 暂停中跳转：当场把实时时钟落到目标，不依赖下一次 React 渲染；画面缓动另由视觉时钟负责。
      clock.seekDeadline = undefined;
      clock.pos = target;
      clock.virtual = target;
      clock.snapPos = target;
      clock.last = now;
    }
  }, []);
  const getCurrentTime = useCallback((): number => {
    const holding = clockRef.current.seekTarget !== undefined;
    const live = holding ? media.getLivePositionMs() / timeScale : undefined;
    const now = performance.now();
    const current = readEditorClock(clockRef.current, now, live, holding && media.isSeekInFlight());
    // readEditorClock 解除 seek 锁（解码落地/兜底超时）的那一刻，告诉视觉时钟开始吸收外推领先量。
    if (holding && clockRef.current.seekTarget === undefined) visualRef.current.land(now);
    return current;
  }, [timeScale]);
  /** 实时时间 → 画面时间（跳转/吸附动画）；由调用方传入当前实时时间，暂停/未就绪时也适用。 */
  const readVisual = useCallback(
    (liveTime: number, frameNow = performance.now()) => visualRef.current.read(liveTime, frameNow),
    [],
  );
  const isVisualSeekActive = useCallback((frameNow = performance.now()) => visualRef.current.active(frameNow), []);
  const beginVisualSeek = useCallback(
    (previousVisual: number, target: number, transition: AudioSeekTransition, at = performance.now()) => {
      // 播放中发出的 seek 要按“从目标续播”外推；暂停中倍率为 0，只做普通缓动。
      visualRef.current.begin(previousVisual, target, transition, at, playingNow ? liveRate * 1000 : 0);
    },
    [playingNow, liveRate],
  );
  const cancelVisualSeek = useCallback(() => visualRef.current.cancel(), []);
  return { getCurrentTime, playingNow, markSeek, readVisual, isVisualSeekActive, beginVisualSeek, cancelVisualSeek };
}
