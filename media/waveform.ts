import { resourceStats as stats } from "../shared/resourceStats";

export type WaveformData = { peaks: Float32Array; bucketMs: number; durationMs: number; /** 解码后的原始音频，供轨道上的波形叠层读取采样。 */ buffer: AudioBuffer };

/** 解码后的 AudioBuffer 是完整 PCM（一首 4 分钟立体声音乐约 80MB），所以只保留最近用到的这一首；
 *  以前这里无上限缓存，切过几首歌后旧的 PCM 会一直占着渲染进程内存。peaks 很小但跟着同一条记录。 */
const MAX_CACHE_ENTRIES = 1;
const cache = new Map<string, Promise<WaveformData | null>>();
let active: AbortController | undefined;
let decoding: Promise<void> = Promise.resolve();

export function releaseWaveform() {
  active?.abort();
  active = undefined;
  cache.clear();
  stats.waveformBytes = 0;
}

function remember(key: string, job: Promise<WaveformData | null>): void {
  cache.delete(key);
  cache.set(key, job);
  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

/** Decode audio once and reduce it to normalized RMS peaks for timeline drawing. */
export async function decodeWaveform(url: string | null | undefined, buckets = 1024): Promise<WaveformData | null> {
  const source = url?.trim();
  if (!source) return null;
  const key = buckets + "|" + source;
  const existing = cache.get(key);
  if (existing) {
    remember(key, existing);
    return existing;
  }
  releaseWaveform();
  active = new AbortController();
  const { signal } = active;
  const job = (async (): Promise<WaveformData | null> => {
    try {
      await decoding;
      if (signal.aborted) return null;
      const response = await fetch(source, { signal });
      if (!response.ok || signal.aborted) return null;
      const bytes = await response.arrayBuffer();
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx || signal.aborted) return null;
      // decodeAudioData cannot be cancelled. Wait for the previous decoder to close.
      const task = decoding.then(async () => {
        if (signal.aborted) return null;
        const ctx = new Ctx();
        stats.waveformDecodes++;
        try { return await ctx.decodeAudioData(bytes); }
        finally { await ctx.close().catch(() => undefined); stats.waveformDecodes--; }
      });
      decoding = task.then(() => {}, () => {});
      const buffer = await task;
      if (!buffer || signal.aborted) return null;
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
      stats.waveformBytes = buffer.length * channels * 4 + peaks.byteLength;
      return { peaks, bucketMs: (buffer.duration * 1000) / count, durationMs: buffer.duration * 1000, buffer };
    } catch { return null; }
  })();
  remember(key, job);
  void job.then(result => { if (!result && cache.get(key) === job) cache.delete(key); });
  return job;
}
