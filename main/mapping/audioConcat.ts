import { resourceStats as stats } from "../../shared/resourceStats";
import { encodeMp3 } from "./mp3Encode";
export type AudioPart = { url: string | null; durationMs: number };
async function decode(url: string): Promise<AudioBuffer | null> {
  try {
    const res = await fetch(url); if (!res.ok) return null;
    const data = await res.arrayBuffer();
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    const ctx = new Ctx(); try { return await ctx.decodeAudioData(data); } finally { await ctx.close().catch(() => undefined); }
  } catch { return null; }
}
const RATE = 44100;
export async function* marathonBlocks(parts: AudioPart[], gapMs: number) {
  let cursor = 0;
  for (const part of parts) {
    if (!part.url) throw new Error("missing audio");
    stats.marathonDecodes++;
    let buffer: AudioBuffer | null;
    try { buffer = await decode(part.url); }
    finally { stats.marathonDecodes--; }
    if (!buffer) throw new Error("audio decode failed");
    // Use the same spans for the chart, including padding for notes beyond the audio.
    part.durationMs = Math.max(1000, part.durationMs, buffer.duration * 1000);
    const start = Math.round(cursor * RATE / 1000);
    cursor += part.durationMs + gapMs;
    const samples = Math.round(cursor * RATE / 1000) - start;
    const ratio = buffer.sampleRate / RATE;
    for (let offset = 0; offset < samples; offset += RATE) {
      const size = Math.min(RATE, samples - offset);
      const channels = [new Float32Array(size), new Float32Array(size)];
      for (let c = 0; c < 2; c++) {
        const src = buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1));
        for (let k = 0; k < size; k++) channels[c][k] = src[Math.floor((offset + k) * ratio)] ?? 0;
      }
      yield channels;
    }
    buffer = null;
  }
}

export async function concatAudio(parts: AudioPart[], gapMs: number): Promise<string | null> {
  if (!parts.some(part => part.url)) return null;
  const mp3 = await encodeMp3(marathonBlocks(parts, gapMs), RATE, 192);
  // 持久化为 data URL：object URL 在新会话里失效，而马拉松音频要随谱面集存进本地项目并在重启后仍可解析。
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(mp3);
  });
}
export function audioUrl(segment: {audio?: string | null}): string | null { const raw = segment.audio?.trim(); return raw ? raw : null; }