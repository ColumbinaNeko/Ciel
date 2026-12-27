export type WaveformData = { peaks: Float32Array; bucketMs: number; durationMs: number; /** 解码后的原始音频，供轨道上的波形叠层读取采样。 */ buffer: AudioBuffer };

const cache = new Map<string, Promise<WaveformData | null>>();

/** Decode audio once and reduce it to normalized RMS peaks for timeline drawing. */
export async function decodeWaveform(url: string | null | undefined, buckets = 1024): Promise<WaveformData | null> {
  const source = url?.trim();
  if (!source) return null;
  const key = buckets + "|" + source;
  const existing = cache.get(key);
  if (existing) return existing;
  const job = (async (): Promise<WaveformData | null> => {
    try {
      const response = await fetch(source);
      if (!response.ok) return null;
      const bytes = await response.arrayBuffer();
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      const ctx = new Ctx();
      let buffer: AudioBuffer;
      try { buffer = await ctx.decodeAudioData(bytes); } finally { await ctx.close().catch(() => undefined); }
      const count = Math.max(1, Math.min(buckets, Math.floor(buffer.length / 2) || 1));
      const peaks = new Float32Array(count);
      const span = buffer.length / count;
      const channels = buffer.numberOfChannels;
      for (let b = 0; b < count; b++) {
        const start = Math.floor(b * span);
        const end = Math.min(buffer.length, Math.floor((b + 1) * span));
        let sum = 0; let n = 0;
        for (let c = 0; c < channels; c++) {
          const data = buffer.getChannelData(c);
          for (let i = start; i < end; i++) { const v = data[i]; sum += v * v; n++; }
        }
        peaks[b] = n > 0 ? Math.min(1, Math.sqrt(sum / n)) : 0;
      }
      let max = 0; for (let i = 0; i < count; i++) if (peaks[i] > max) max = peaks[i];
      if (max > 0.001) for (let i = 0; i < count; i++) peaks[i] = Math.min(1, peaks[i] / max);
      return { peaks, bucketMs: (buffer.duration * 1000) / count, durationMs: buffer.duration * 1000, buffer };
    } catch { return null; }
  })();
  cache.set(key, job);
  return job;
}
