import { resourceStats as stats } from "../../shared/resourceStats";
import { encodeMp3 } from "./mp3Encode";
export type AudioPart = { url: string | null; durationMs: number; /** 段名（来源曲目/谱面），用于缺段/解码失败的可读错误（A12）。 */ name?: string };

const RATE = 44100;

function abortException(): Error {
  const error = new Error("aborted");
  error.name = "AbortError";
  return error;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortException();
}

async function decode(url: string, signal?: AbortSignal): Promise<AudioBuffer | null> {
  try {
    const res = await fetch(url, { signal }); if (!res.ok) return null;
    const data = await res.arrayBuffer();
    throwIfAborted(signal);
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    const ctx = new Ctx();
    try { const buffer = await ctx.decodeAudioData(data); throwIfAborted(signal); return buffer; } finally { await ctx.close().catch(() => undefined); }
  } catch (error) {
    // 取消必须立刻向上传播；普通的取流/解码失败返回 null，由调用方给出带段名的错误。
    if (signal?.aborted || (error as { name?: string } | null)?.name === "AbortError") throw error instanceof Error ? error : abortException();
    return null;
  }
}

/**
 * 抗混叠重采样一个声道的输出区间 [outStart, outStart+outCount)（ratio = 源采样率 / 44100）。
 * - ratio === 1：直接拷贝，不做插值；
 * - ratio > 1（降采样）：Hann 窗 sinc 低通，截止在目标奈奎斯特频率，避免高频折返成混叠；
 * - ratio < 1（升采样）：同一插值核补出中间采样。
 * 纯函数，可在 Node 中测试；越界区域输出 0。
 */
export function resampleChannel(src: Float32Array, ratio: number, outStart = 0, outCount = Math.floor(src.length / ratio)): Float32Array {
  const count = Math.max(0, Math.floor(outCount));
  const out = new Float32Array(count);
  if (count === 0 || src.length === 0 || !(ratio > 0) || !Number.isFinite(ratio)) return out;
  if (ratio === 1) {
    const from = Math.max(0, outStart);
    const to = Math.min(src.length, outStart + count);
    if (to > from) out.set(src.subarray(from, to), from - outStart);
    return out;
  }
  const cutoff = ratio > 1 ? 1 / ratio : 1; // 相对源 Nyquist 的截止比例
  const half = Math.ceil(8 / cutoff); // 每侧窗口宽度（源采样）：降采样时按 ratio 加宽以覆盖低通过渡带
  for (let n = 0; n < count; n++) {
    const p = (outStart + n) * ratio;
    if (p >= src.length) break;
    const lo = Math.max(0, Math.ceil(p - half));
    const hi = Math.min(src.length - 1, Math.floor(p + half));
    let sum = 0, weightSum = 0;
    for (let m = lo; m <= hi; m++) {
      const d = p - m;
      const w = d === 0 ? 1 : Math.sin(Math.PI * cutoff * d) / (Math.PI * cutoff * d);
      const x = d / (half + 0.5);
      const win = Math.abs(x) <= 1 ? 0.5 * (1 + Math.cos(Math.PI * x)) : 0;
      const weight = w * win;
      sum += src[m] * weight;
      weightSum += weight;
    }
    if (weightSum > 1e-9) out[n] = sum / weightSum;
  }
  return out;
}

export async function* marathonBlocks(parts: AudioPart[], gapMs: number, signal?: AbortSignal) {
  let cursor = 0;
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index];
    const label = part.name?.trim() || part.url || "part " + (index + 1);
    throwIfAborted(signal);
    if (!part.url) throw new Error("missing audio: " + label);
    stats.marathonDecodes++;
    let buffer: AudioBuffer | null;
    try { buffer = await decode(part.url, signal); }
    finally { stats.marathonDecodes--; }
    throwIfAborted(signal);
    if (!buffer) throw new Error("audio decode failed: " + label);
    // Use the same spans for the chart, including padding for notes beyond the audio.
    part.durationMs = Math.max(1000, part.durationMs, buffer.duration * 1000);
    const start = Math.round(cursor * RATE / 1000);
    cursor += part.durationMs + gapMs;
    const samples = Math.round(cursor * RATE / 1000) - start;
    const ratio = buffer.sampleRate / RATE;
    const sources: Float32Array[] = [];
    for (let c = 0; c < 2; c++) sources.push(buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)));
    for (let offset = 0; offset < samples; offset += RATE) {
      throwIfAborted(signal);
      const size = Math.min(RATE, samples - offset);
      const channels = [resampleChannel(sources[0], ratio, offset, size), resampleChannel(sources[1], ratio, offset, size)];
      yield channels;
    }
    buffer = null;
  }
}

export async function concatAudio(parts: AudioPart[], gapMs: number, signal?: AbortSignal): Promise<string | null> {
  throwIfAborted(signal);
  if (!parts.some(part => part.url)) return null;
  const mp3 = await encodeMp3(marathonBlocks(parts, gapMs, signal), RATE, 192);
  throwIfAborted(signal);
  // 持久化为 data URL：object URL 在新会话里失效，而马拉松音频要随谱面集存进本地项目并在重启后仍可解析。
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(mp3);
  });
}
export function audioUrl(segment: {audio?: string | null}): string | null { const raw = segment.audio?.trim(); return raw ? raw : null; }
