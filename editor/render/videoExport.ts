/** 谱面视频导出的主线程编排：资源准备（图片/音频/取色）、调用编码 worker、分块写入视频。 */
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { drawCover } from "../features/canvasDraw";
import { t } from "../i18n/core";
import { profiles, type EncodingOptions } from "./protocol";
import type { CardInfo } from "./cards";
import type { EncodeMessage, EncodeRequest } from "./protocol";
import type { ManiaNote, TimingPoint } from "../types/index";

export type VideoExportSource = {
  notes: ManiaNote[];
  keyCount: number;
  timingPoints: TimingPoint[];
  /** First note and body duration including hold tails and release time. */
  startMs: number;
  bodyMs: number;
  /** Rate 难度倍率；首版只支持 1（其余由调用方禁用入口，这里再防御一次）。 */
  rate: number;
  upscroll: boolean;
  hitPosition: number;
  scrollSpeed: number;
  svPreview: boolean;
  /** osu! 皮肤列宽单位（480 高基准，ColumnWidth）；缺省 64。 */
  columnWidth?: number;
  noteHeightScale: number;
  longNoteBodyScale: number;
  dimBackground: number;
  backgroundBlur: number;
  snapColours: boolean;
  laneColourScheme: "default" | "colourblind";
  backgroundUrl: string | null;
  audioUrl: string;
  info: CardInfo;
  defaultFileName: string;
};

export type VideoExportOptions = EncodingOptions & {
  width: number;
  height: number;
  fps: number;
  /** 0 表示不画片头 / 片尾。 */
  introMs: number;
  outroMs: number;
};

export type VideoExportProgress =
  | { stage: "prepare"; retry?: boolean }
  | { stage: "encode"; frame: number; total: number; hardware: boolean; speed: number; software: boolean; written: number }
  | { stage: "save" };

export type VideoExportControls = { cancel(): void; preview?(image: ImageBitmap): void };

/** 码率随分辨率/帧率分档：1080p60 10Mbps，1440p 按面积上调，帧率越高越高。 */
export function videoBitrateFor(height: number, fps: number): number {
  const base = height >= 1440 ? 18_000_000 : height >= 1080 ? 10_000_000 : 6_000_000;
  return Math.round(base * (fps >= 120 ? 1.8 : fps >= 90 ? 1.4 : fps >= 60 ? 1 : 0.65));
}

const AUDIO_SAMPLE_RATE = 48000;
const AUDIO_BITRATE = 192_000;
const DEFAULT_ACCENT = "124,147,232";
/** 从封面取主色（算法同 editor/hooks/useCoverTheme.ts 的 sampleAccent，返回 r,g,b）。 */
export function pickAccent(source: ImageBitmap | null): string {
  if (!source) return DEFAULT_ACCENT;
  try {
    const probe = document.createElement("canvas");
    probe.width = 24;
    probe.height = 24;
    const ctx = probe.getContext("2d", { willReadFrequently: true });
    if (!ctx) return DEFAULT_ACCENT;
    ctx.drawImage(source, 0, 0, 24, 24);
    const { data } = ctx.getImageData(0, 0, 24, 24);
    const sum = [0, 0, 0];
    let weight = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const high = Math.max(r, g, b), low = Math.min(r, g, b);
      if (data[i + 3] < 160 || high < 48 || low > 220 || high - low < 22) continue;
      weight += high - low;
      for (let c = 0; c < 3; c++) sum[c] += data[i + c] - low;
    }
    const min = Math.min(...sum), range = Math.max(...sum) - min;
    if (weight < 1200 || range < weight * 0.18) return DEFAULT_ACCENT;
    return sum.map((v) => Math.round(132 + 94 * ((v - min) / range))).join(",");
  } catch {
    return DEFAULT_ACCENT;
  }
}

function canvas2d(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  return ctx ? { canvas, ctx } : null;
}

/** 正片背景：按输出尺寸 cover 曲绘；backgroundBlur 按宽度比例换算成像素（与编辑器同义的视觉模糊）。 */
export async function buildBodyBackground(source: ImageBitmap | null, width: number, height: number, blurSetting: number, dim: number): Promise<ImageBitmap | null> {
  if (!source || dim >= 100) return null;
  const made = canvas2d(width, height);
  if (!made) return null;
  const { canvas, ctx } = made;
  ctx.fillStyle = "#07080b";
  ctx.fillRect(0, 0, width, height);
  const blurPx = Math.round(Math.max(0, blurSetting || 0) * (width / 1280));
  if (blurPx > 0) {
    const bleed = Math.ceil(blurPx * 2 + 2);
    ctx.filter = "blur(" + blurPx + "px)";
    drawCover(ctx, source, -bleed, -bleed, width + bleed * 2, height + bleed * 2);
    ctx.filter = "none";
  } else {
    drawCover(ctx, source, 0, 0, width, height);
  }
  ctx.fillStyle = "rgba(0,0,0," + Math.max(0, dim / 100) + ")";
  ctx.fillRect(0, 0, width, height);
  const shade = ctx.createRadialGradient(width/2, height/2, height*.26, width/2, height/2, Math.hypot(width,height)/2);
  shade.addColorStop(0, "rgba(5,8,18,0)");
  shade.addColorStop(1, "rgba(5,8,18,.58)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
  return canvasToBitmap(canvas);
}

/** Static contrast gradient keeps text readable without obscuring the cover on the right. */
export async function buildCardBackground(source: ImageBitmap | null, width: number, height: number, accent: string): Promise<ImageBitmap | null> {
  const made = canvas2d(width, height);
  if (!made) return null;
  const { canvas, ctx } = made;
  ctx.fillStyle = "#080a12";
  ctx.fillRect(0, 0, width, height);
  if (source) {
    drawCover(ctx, source, 0, 0, width, height);
  } else {
    const glow = ctx.createRadialGradient(width * 0.5, height * 0.42, 0, width * 0.5, height * 0.42, Math.max(width, height) * 0.7);
    glow.addColorStop(0, "rgba(" + accent + ",0.30)");
    glow.addColorStop(0.55, "rgba(" + accent + ",0.08)");
    glow.addColorStop(1, "rgba(" + accent + ",0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  }
  const shade = ctx.createLinearGradient(0, height * 0.68, width, height * 0.32);
  shade.addColorStop(0, "rgba(5,8,18,.92)");
  shade.addColorStop(0.45, "rgba(7,10,21,.76)");
  shade.addColorStop(0.78, "rgba(8,11,22,.40)");
  shade.addColorStop(1, "rgba(8,11,22,.16)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
  return canvasToBitmap(canvas);
}

async function canvasToBitmap(canvas: HTMLCanvasElement): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(canvas);
  } catch {
    return null;
  } finally {
    canvas.width = canvas.height = 0;
  }
}

export async function loadBitmap(url: string, signal?: AbortSignal): Promise<ImageBitmap | null> {
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (signal?.aborted) return null;
    const bitmap = await createImageBitmap(blob);
    if (signal?.aborted) { bitmap.close(); return null; }
    return bitmap;
  } catch {
    return null;
  }
}

type PreparedAudio = { channels: Float32Array[]; sampleRate: number };

// Decode at the target rate. Transfer PCM once; worker inserts silence per block.
async function prepareAudio(url: string, signal: AbortSignal): Promise<PreparedAudio> {
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error();
    const bytes = await res.arrayBuffer();
    signal.throwIfAborted();
    const context = new OfflineAudioContext(2, 1, AUDIO_SAMPLE_RATE);
    const decoded = await context.decodeAudioData(bytes);
    signal.throwIfAborted();
    let pcm = decoded;
    if (decoded.numberOfChannels > 2) {
      const mix = new OfflineAudioContext(2, decoded.length, AUDIO_SAMPLE_RATE);
      const input = mix.createBufferSource();
      input.buffer = decoded;
      input.connect(mix.destination);
      input.start();
      try { pcm = await mix.startRendering(); }
      finally { input.disconnect(); input.buffer = null; }
      signal.throwIfAborted();
    }
    return { sampleRate: pcm.sampleRate, channels: Array.from(
      { length: pcm.numberOfChannels }, (_, c) => pcm.getChannelData(c)) };
  } catch {
    throw new Error(t("video.errorAudioDecode"));
  }
}

function safeFileName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").trim().replace(/[. ]+$/g, "");
  return (clean || "ciel-video").slice(0, 80);
}

function encodeErrorMessage(code: string): string {
  if (code === "webcodecs-unavailable") return t("video.errorNoWebCodecs");
  if (code === "video-codec-unavailable") return t("video.errorNoVideoCodec");
  if (code === "audio-codec-unavailable") return t("video.errorNoAudioCodec");
  if (code === "canvas-unavailable") return t("video.errorCanvas");
  return t("video.errorEncode");
}

export function checkProfile(width: number, height: number, fps: number, codec: EncodingOptions["codec"],
  done: (reason: string | null) => void) {
  const worker = new Worker(new URL("./videoEncode.worker.ts", import.meta.url), { type: "module" });
  let stopped = false;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    worker.onmessage = worker.onerror = worker.onmessageerror = null;
    worker.terminate();
  };
  const finish = (reason: string | null) => {
    if (stopped) return;
    stop();
    done(reason);
  };
  const timer = setTimeout(() => finish(t("video.errorEncode")), 10000);
  worker.onerror = worker.onmessageerror = () => finish(t("video.errorEncode"));
  worker.onmessage = ({ data }: MessageEvent<EncodeMessage>) =>
    finish(data.type === "error" ? encodeErrorMessage(data.code) : null);
  worker.postMessage({ type: "start", request: { probe: true, width, height, fps, codec,
    videoBitrate: videoBitrateFor(height, fps), audioBitrate: AUDIO_BITRATE } });
  return stop;
}

class HardwareFailure extends Error {}

function encode(request: EncodeRequest, id: number, signal: AbortSignal,
  controls: VideoExportControls, report: (p: VideoExportProgress) => void): Promise<number> {
  const worker = new Worker(new URL("./videoEncode.worker.ts", import.meta.url), { type: "module" });
  const started = performance.now();
  const software = request.software;
  let written = 0;
  let abort: () => void;
  return new Promise<number>((resolve, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    worker.onmessage = ({ data: m }: MessageEvent<EncodeMessage>) => {
      if (signal.aborted) { if (m.type === "progress") m.preview?.close(); return; }
      if (m.type === "chunk") {
        invoke("ciel_video_file_chunk", m.data, { headers: {
          "x-ciel-job": String(id), "x-ciel-position": String(m.position),
        } }).then(() => {
          // MP4 headers may be rewritten. Count confirmed file extent, not transfers.
          written = Math.max(written, m.position + m.data.byteLength);
          if (!signal.aborted) worker.postMessage({ type: "ack" });
        }).catch(reject);
      } else if (m.type === "progress") {
        if (m.preview) {
          try { controls.preview?.(m.preview); } finally { m.preview.close(); }
        }
        report({ stage: "encode", frame: m.frame, total: m.total, hardware: m.hardware,
          software, written, speed: 1000 * m.frame / Math.max(1, performance.now() - started) });
      } else if (m.type === "done") resolve(m.bytes);
      else if (m.type === "error") {
        const reason = encodeErrorMessage(m.code) + (m.detail ? " " + m.detail : "");
        reject(m.retry ? new HardwareFailure(reason) : new Error(reason));
      }
    };
    worker.onmessageerror = () => reject(new Error(t("video.errorEncode")));
    worker.onerror = (e) => reject(new Error(e.message || t("video.errorEncode")));
    worker.postMessage({ type: "start", request }, [
      ...[request.bodyBackground, request.cardBackground].filter((b): b is ImageBitmap => !!b),
      ...(request.audio?.channels.map(c => c.buffer) ?? []),
    ]);
  }).finally(() => {
    signal.removeEventListener("abort", abort);
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
  });
}

export async function exportChartVideo(source: VideoExportSource, options: VideoExportOptions,
  onProgress: (p: VideoExportProgress) => void, controls: VideoExportControls): Promise<"saved" | "cancelled"> {
  if (Math.abs(source.rate - 1) > 1e-6) throw new Error(t("video.rateUnsupported"));
  if (!source.audioUrl) throw new Error(t("video.errorNoAudio"));
  if (!source.notes.length) throw new Error(t("video.errorEmptyChart"));
  const controller = new AbortController();
  const { signal } = controller;
  controls.cancel = () => controller.abort();
  const { width, height, fps, introMs, outroMs } = options;
  const startMs = source.startMs;
  const bodyMs = Math.max(1000 / fps, source.bodyMs);
  const { extension } = profiles[options.codec];
  const suffix = "." + extension;
  const picked = await save({ defaultPath: safeFileName(source.defaultFileName) + suffix,
    filters: [{ name: extension.toUpperCase(), extensions: [extension] }] });
  if (!picked || signal.aborted) return "cancelled";
  const path = picked.toLowerCase().endsWith(suffix) ? picked : picked + suffix;
  for (const software of [false, true]) {
    let id: number | undefined;
    let cover: ImageBitmap | null = null, bodyBackground: ImageBitmap | null = null, cardBackground: ImageBitmap | null = null;
    try {
      signal.throwIfAborted();
      onProgress({ stage: "prepare", retry: software });
      id = await invoke<number>("ciel_video_file_begin", { path });
      signal.throwIfAborted();
      cover = source.backgroundUrl ? await loadBitmap(source.backgroundUrl, signal) : null;
      signal.throwIfAborted();
      const accent = pickAccent(cover);
      bodyBackground = await buildBodyBackground(cover, width, height, source.backgroundBlur, source.dimBackground);
      signal.throwIfAborted();
      if (introMs || outroMs) cardBackground = await buildCardBackground(cover, width, height, accent);
      cover?.close();
      cover = null;
      signal.throwIfAborted();
      const audio = await prepareAudio(source.audioUrl, signal);
      signal.throwIfAborted();
      const bytes = await encode({
        width, height, fps, startMs, bodyMs, introMs, outroMs, software, codec: options.codec, fast: options.fast,
        spec: {
          notes: source.notes,
          keyCount: source.keyCount,
          timingPoints: source.timingPoints,
          endMs: startMs + bodyMs,
          upscroll: source.upscroll,
          hitPosition: source.hitPosition,
          columnWidth: source.columnWidth,
          noteHeightScale: source.noteHeightScale,
          longNoteBodyScale: source.longNoteBodyScale,
          scrollSpeed: source.scrollSpeed,
          svPreview: source.svPreview,
          snapColours: source.snapColours,
          laneColourScheme: source.laneColourScheme,
          dimBackground: source.dimBackground,
          showKeys: true,
        },
        bodyBackground, cardBackground, info: source.info, accent, audio,
        videoBitrate: videoBitrateFor(height, fps), audioBitrate: AUDIO_BITRATE,
      }, id, signal, controls, onProgress);
      signal.throwIfAborted();
      controls.cancel = () => {};
      onProgress({ stage: "save" });
      await invoke("ciel_video_file_finish", { id, bytes });
      id = undefined;
      return "saved";
    } catch (e) {
      if (signal.aborted) return "cancelled";
      if (!(e instanceof HardwareFailure) || software) throw e;
    } finally {
      cover?.close();
      bodyBackground?.close();
      cardBackground?.close();
      if (id !== undefined) await invoke("ciel_video_file_finish", { id, bytes: null }).catch(() => {});
    }
  }
  return "cancelled";
}
