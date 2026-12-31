// 谱面视频编码 worker：OffscreenCanvas 逐帧绘制 → WebCodecs→ mediabunny 封装。
import { AudioSample, AudioSampleSource, StreamTarget, CanvasSource, Mp4OutputFormat, WebMOutputFormat, Output, canEncodeAudio, canEncodeVideo } from "mediabunny";
import { createCardRenderer } from "./cards";
import { createPlayfieldRenderer } from "./maniaFrame";
import { fadeAudioBlock, audioWindow, buildVideoTimeline, frameAt } from "./timeline";
import { profiles } from "./protocol";
import type { EncodeMessage, EncodeRequest, ProbeRequest, EncodeStart } from "./protocol";

type Scope = {
  postMessage(message: EncodeMessage, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent<EncodeStart | { type: "ack" }>) => void) | null;
};
const scope = self as unknown as Scope;

let ack: (() => void) | undefined;
let hardware = false;
let busy = false;


scope.onmessage = (event) => {
  const data = event.data;
  if (data.type === "ack") { ack?.(); ack = undefined; return; }

  if (data.type !== "start" || busy) return;
  busy = true;
  void run(data.request)
    .catch((error: unknown) => {
      scope.postMessage({
        type: "error",
        code: "encode-failed", retry: hardware,
        detail: error instanceof Error ? error.message : String(error),
      });
    })
    .finally(() => {
      busy = false;
    });
};

async function run(request: EncodeRequest | ProbeRequest): Promise<void> {
  const { width, height, fps, codec } = request;
  const profile = profiles[codec];
  if (typeof OffscreenCanvas === "undefined" || typeof VideoEncoder === "undefined") {
    scope.postMessage({ type: "error", code: "webcodecs-unavailable" });
    return;
  }
  const baseVideo = { latencyMode: "quality" as const, width, height, bitrate: request.videoBitrate, frameRate: fps };
  const software = "software" in request && request.software;
  const videoOk = await canEncodeVideo(codec, software ? { ...baseVideo, hardwareAcceleration: "prefer-software" } : baseVideo).catch(() => false);
  if (!videoOk) {
    scope.postMessage({ type: "error", code: "video-codec-unavailable" });
    return;
  }
  // 优先让浏览器用硬件编码（Windows 上 H.264 走 Media Foundation / GPU）；探测通过才用。
  if ("probe" in request) {
    const ok = await canEncodeAudio(profile.audio, { sampleRate: 48000, numberOfChannels: 2, bitrate: request.audioBitrate }).catch(() => false);
    scope.postMessage(ok ? { type: "done", bytes: 0 } : { type: "error", code: "audio-codec-unavailable" });
    return;
  }
  hardware = !software && await canEncodeVideo(codec, {
    ...baseVideo,
    hardwareAcceleration: "prefer-hardware",
  }).catch(() => false);
  const sampleRate = request.audio?.sampleRate ?? 48000;
  const channelCount = request.audio?.channels.length ?? 2;
  if (request.audio) {
    const audioOk = await canEncodeAudio(profile.audio, {
      numberOfChannels: channelCount,
      sampleRate,
      bitrate: request.audioBitrate,
    }).catch(() => false);
    if (!audioOk) {
      scope.postMessage({ type: "error", code: "audio-codec-unavailable" });
      return;
    }
  }

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) {
    scope.postMessage({ type: "error", code: "canvas-unavailable" });
    return;
  }
  const renderer = createPlayfieldRenderer({
    ...request.spec, fast: request.fast, info: request.info, accent: request.accent, startMs: request.startMs,
    width,
    height,
    background: request.bodyBackground,
  });
  const timeline = buildVideoTimeline({
    fps,
    bodyMs: request.bodyMs,
    introMs: request.introMs,
    outroMs: request.outroMs,
  });

  const card = timeline.introMs || timeline.outroMs
    ? createCardRenderer(ctx, width, height, request.cardBackground, request.info, request.accent, request.spec.keyCount)
    : null;
  let bytes = 0;
  // The MP4 header is patched out of order. Keep the stream seekable and
  // acknowledge each write before the next block crosses the worker boundary.
  const target = new StreamTarget(new WritableStream({
    write({ data, position }) {
      bytes = Math.max(bytes, position + data.length);
      // Partial writes may share a buffer with a pending header patch.
      const chunk = data.byteLength === data.buffer.byteLength ? data : data.slice();
      return new Promise<void>((resolve) => {
        ack = resolve;
        scope.postMessage({ type: "chunk", position, data: chunk }, [chunk.buffer]);
      });
    },
  }), { chunked: true, chunkSize: 1024 * 1024 });
  const output = new Output({ format: profile.extension === "webm" ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: false }), target });
  const videoSource = new CanvasSource(canvas, {
    codec,
    bitrate: request.videoBitrate,
    keyFrameInterval: 2,
    latencyMode: "quality",
    hardwareAcceleration: hardware ? "prefer-hardware" : request.software ? "prefer-software" : "no-preference",
  });
  output.addVideoTrack(videoSource, { frameRate: fps });
  let audioSource: AudioSampleSource | null = null;
  if (request.audio) {
    audioSource = new AudioSampleSource({ codec: profile.audio, bitrate: request.audioBitrate });
    output.addAudioTrack(audioSource);
  }
  await output.start();

  try {
    const inflight: Promise<void>[] = [];
    const channels = request.audio?.channels;
    const { first, end, offset, samples } = audioWindow(timeline, request.startMs, sampleRate, channels?.[0].length ?? 0);
    let cursor = 0;
    // Keep AAC near the video timestamp instead of buffering an entire track.
    const addAudio = async () => {
      if (!audioSource || !channels) return;
      const frames = Math.min(12288, samples - cursor);
      const data = new Float32Array(channelCount * frames);
      const from = Math.max(cursor, first);
      const to = Math.min(cursor + frames, end);
      if (from < to) {
        for (let c = 0; c < channelCount; c++) {
          data.set(channels[c].subarray(from + offset, to + offset), c * frames + from - cursor);
        }
      }
      fadeAudioBlock(data, frames, cursor, first, end, sampleRate);
      const sample = new AudioSample({ format: "f32-planar", data: data.buffer,
        numberOfChannels: channelCount, sampleRate, timestamp: cursor / sampleRate });
      try { await audioSource.add(sample); } finally { sample.close(); }
      cursor += frames;
    };
    const preview = request.fast ? null : new OffscreenCanvas(384, 216);
    const small = preview?.getContext("2d");
    let lastPreview = -Infinity;
    // 视频：同一画布、同一编码器、同一帧时间轴。
    const frameSeconds = 1 / fps;
    let lastReport = -Infinity;

    // 流水线：CanvasSource.add 在调用时就同步把画布捕获成 VideoFrame，因此不必等它完成才画下一帧；
    // 同时最多保留 2 帧在途，await 最早的那个来尊重背压并把编码错误传出来。
    const MAX_INFLIGHT = 2;
    for (let i = 0; i < timeline.frameCount; i++) {

      if (channels && cursor < samples && cursor <= i * sampleRate / fps) await addAudio();
      const step = frameAt(timeline, i);
      if (step.kind === "body") {
        // A fractional frame boundary must not skip notes exactly on the first beat.
        renderer.draw(ctx, request.startMs + (step.localMs < 1000 / fps - 1e-7 ? 0 : step.localMs));
      } else {
        const outro = step.kind === "outro";
        const duration = outro ? timeline.outroMs : timeline.introMs;
        const chartMs = request.startMs + (outro ? timeline.bodyMs : step.localMs - duration);
        card?.(outro, step.localMs, duration, () => renderer.draw(ctx, chartMs));
      }
      const frame = videoSource.add(i * frameSeconds, frameSeconds);
      // Observe a failure immediately, even if an earlier frame fails first.
      // Await the original promise below so the encoder still reports the error.
      void frame.catch(() => {});
      inflight.push(frame);
      if (inflight.length >= MAX_INFLIGHT) await inflight.shift();
      const now = performance.now();
      if (now - lastReport >= 200 || i === timeline.frameCount - 1) {
        lastReport = now;
        let image: ImageBitmap | undefined;
        if (preview && small && now - lastPreview >= 1000) {
          lastPreview = now;
          small.drawImage(canvas, 0, 0, 384, 216);
          image = preview.transferToImageBitmap();
        }
        scope.postMessage({ type: "progress", frame: i + 1, total: timeline.frameCount,
          hardware, preview: image }, image ? [image] : []);
      }
    }
    while (inflight.length > 0) await inflight.shift();
    await output.finalize();
  } catch (error) {
    await output.cancel().catch(() => undefined);
    throw error;
  }
  scope.postMessage({ type: "done", bytes });
}
