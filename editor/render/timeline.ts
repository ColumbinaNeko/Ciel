// Keep the last tap or LN release visible before the outro, even without cards.
export function videoBodyMs(spanMs: number): number {
  return Math.max(0, spanMs) + 500;
}

/** 谱面视频的时间轴：片头 / 正片 / 片尾同一时间基准（毫秒，从输出第 0 帧起算）。 */
export type VideoTimeline = {
  fps: number;
  introMs: number;
  bodyMs: number;
  outroMs: number;
  totalMs: number;
  frameCount: number;
};

/** 给定正片时长与片头片尾时长，算出总帧数（向上取整，避免尾帧截断音频）。 */
export function buildVideoTimeline(input: { fps: number; bodyMs: number; introMs: number; outroMs: number }): VideoTimeline {
  const fps = input.fps;
  const introMs = Math.max(0, Math.round(input.introMs));
  const outroMs = Math.max(0, Math.round(input.outroMs));
  const bodyMs = Math.max(0, input.bodyMs);
  const totalMs = introMs + bodyMs + outroMs;
  const frameCount = Math.max(1, Math.ceil((totalMs * fps) / 1000 - 1e-9));
  return { fps, introMs, bodyMs, outroMs, totalMs, frameCount };
}

export type TimelineFrame = {
  kind: "intro" | "body" | "outro";
  /** 该帧在所属段内的局部时间（毫秒）：片头/片尾为卡片时间，正片为谱面时间。 */
  localMs: number;
};

/** 帧序号 → 全局时刻 → 所属段与段内时间。边界规则：intro 到点即切正片，正片到点即切片尾。 */
export function frameAt(timeline: VideoTimeline, frameIndex: number): TimelineFrame {
  const globalMs = (frameIndex * 1000) / timeline.fps;
  if (globalMs < timeline.introMs) return { kind: "intro", localMs: globalMs };
  const bodyEnd = timeline.introMs + timeline.bodyMs;
  if (globalMs < bodyEnd) return { kind: "body", localMs: globalMs - timeline.introMs };
  return { kind: "outro", localMs: globalMs - bodyEnd };
}

/** PCM sample coordinates. Missing portions before zero or after EOF stay silent. */
export function audioWindow(timeline: VideoTimeline, startMs: number, sampleRate: number, length: number) {
  const at = (ms: number) => Math.round(ms * sampleRate / 1000);
  const offset = at(startMs) - at(timeline.introMs);
  return {
    offset,
    first: Math.max(at(timeline.introMs), -offset),
    end: Math.min(at(timeline.introMs + timeline.bodyMs), length - offset),
    samples: at(timeline.totalMs),
  };
}

// Fade only the two edges of audible PCM, in-place on the output block.
export function fadeAudioBlock(data: Float32Array, frames: number, cursor: number, first: number, end: number, rate: number) {
  const half = Math.floor((end - first - 1) / 2);
  if (half <= 0 || frames <= 0) return;
  const attack = Math.min(half, Math.round(rate * .12));
  const release = Math.min(half, Math.round(rate * 1.5));
  if (cursor >= first + attack && cursor + frames <= end - release) return;
  for (let i = Math.max(first, cursor); i < Math.min(end, cursor + frames); i++) {
    const x = Math.min((i - first) / attack, (end - 1 - i) / release, 1);
    const gain = x * x * (3 - 2 * x);
    for (let j = i - cursor; j < data.length; j += frames) data[j] *= gain;
  }
}
