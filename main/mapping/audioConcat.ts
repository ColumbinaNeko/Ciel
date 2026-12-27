/** Concatenate segment audios sequentially (with silence gaps) into one WAV object URL. */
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
function wavBlob(channels: Float32Array[], sampleRate: number): Blob {
  const n = channels[0]?.length ?? 0; const ch = Math.max(1, channels.length);
  const buffer = new ArrayBuffer(44 + n * ch * 2); const view = new DataView(buffer);
  const write = (off: number, text: string) => { for (let i = 0; i < text.length; i++) view.setUint8(off + i, text.charCodeAt(i)); };
  write(0, "RIFF"); view.setUint32(4, 36 + n * ch * 2, true); write(8, "WAVE"); write(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, ch, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * ch * 2, true); view.setUint16(32, ch * 2, true); view.setUint16(34, 16, true); write(36, "data"); view.setUint32(40, n * ch * 2, true);
  let off = 44; for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, channels[c][i] ?? 0)); view.setInt16(off, v < 0 ? v * 0x8000 : v * 0x7fff, true); off += 2; }
  return new Blob([buffer], { type: "audio/wav" });
}
export async function concatAudio(parts: AudioPart[], gapMs: number): Promise<string | null> {
  const decoded = await Promise.all(parts.map((p) => (p.url ? decode(p.url) : Promise.resolve(null))));
  if (!decoded.some(Boolean)) return null;
  const sampleRate = Math.max(44100, ...decoded.filter(Boolean).map((b) => b!.sampleRate));
  const offsets: number[] = []; let cursorMs = 0;
  for (const p of parts) { offsets.push(cursorMs); cursorMs += Math.max(0, p.durationMs) + gapMs; }
  const totalMs = cursorMs; const totalSamples = Math.ceil((totalMs / 1000) * 44100);
  const outCh = [new Float32Array(totalSamples), new Float32Array(totalSamples)];
  decoded.forEach((buf, i) => {
    if (!buf) return; const start = Math.round((offsets[i] / 1000) * 44100); const ratio = buf.sampleRate / 44100;
    const len = Math.floor(buf.length / ratio);
    for (let c = 0; c < 2; c++) {
      const src = buf.getChannelData(Math.min(c, buf.numberOfChannels - 1));
      for (let k = 0; k < len && start + k < totalSamples; k++) outCh[c][start + k] = src[Math.min(src.length - 1, Math.floor(k * ratio))];
    }
  });
  // 最终输出 MP3（约 192kbps），由谱面通过 AudioFilename 引用同一个文件。
  const mp3 = await encodeMp3(outCh, 44100, 192);
  // 持久化为 data URL：object URL 在新会话里失效，而马拉松音频要随谱面集存进本地项目并在重启后仍可解析。
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(mp3);
  });
}
export function audioUrl(segment: {audio?: string | null}): string | null { const raw = segment.audio?.trim(); return raw ? raw : null; }