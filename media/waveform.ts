import { resourceStats as stats } from "../shared/resourceStats";

/** 该模块实际操作的资源统计（测试/调试用引用）；与 DebugSection 读到的是同一个单例。 */
export { stats as waveformStats };

export type WaveformData = { peaks: Float32Array; bucketMs: number; durationMs: number; /** 解码后的原始音频，供轨道上的波形叠层读取采样。 */ buffer: AudioBuffer };

/** 时间轴上 x 像素对应的波形桶下标（按 bucketMs 对齐到时间轴总时长）；落在音频时长之外返回 -1，不画波形。
 *  底部时间轴用 graphDuration（可能长于音频）作为时间轴总时长，谱面尾长于音频时波形只铺到音频结束处。 */
export function waveformBucketAt(
  x: number,
  width: number,
  timelineDurationMs: number,
  waveform: { peaks: ArrayLike<number>; bucketMs: number; durationMs?: number },
): number {
  const { peaks, bucketMs } = waveform;
  if (!(width > 0) || !(timelineDurationMs > 0) || !(bucketMs > 0) || peaks.length === 0) return -1;
  const audioMs = waveform.durationMs !== undefined && waveform.durationMs > 0 ? waveform.durationMs : bucketMs * peaks.length;
  const timeMs = (x / width) * timelineDurationMs;
  if (timeMs < 0 || timeMs >= audioMs) return -1;
  return Math.min(peaks.length - 1, Math.floor(timeMs / bucketMs));
}

/** 波形的消费者归属：同一音频可以被多个消费者共享；释放一个消费者只撤销它自己的引用，
 *  最后一个消费者释放时才淘汰缓存并归还 waveformBytes（F6/G12）。 */
export type WaveformConsumer = string | symbol;
/** 不传 consumer 时共用这个默认归属，保留旧调用方的单消费者语义。 */
export const WAVEFORM_DEFAULT_CONSUMER: WaveformConsumer = "default";

type CacheEntry = {
  key: string;
  job: Promise<WaveformData | null>;
  controller: AbortController;
  consumers: Set<WaveformConsumer>;
  /** 解码完成后占用的字节数（AudioBuffer PCM + peaks）；未完成或已释放为 0。 */
  bytes: number;
};

/** 完整 PCM 一首约 80MB；条目按消费者归属存活，最后一个持有者释放/切歌时才淘汰，避免旧歌滞留。 */
const cache = new Map<string, CacheEntry>();
/** 每个消费者当前持有的缓存键；切换音源/释放时只动自己的归属，不打断别的消费者。 */
const consumerKeys = new Map<WaveformConsumer, string>();
let decoding: Promise<void> = Promise.resolve();

function dropEntry(entry: CacheEntry): void {
  if (cache.get(entry.key) !== entry) return;
  cache.delete(entry.key);
  entry.controller.abort();
  if (entry.bytes > 0) {
    stats.waveformBytes = Math.max(0, stats.waveformBytes - entry.bytes);
    entry.bytes = 0;
  }
  for (const consumer of entry.consumers) {
    if (consumerKeys.get(consumer) === entry.key) consumerKeys.delete(consumer);
  }
  entry.consumers.clear();
}

/** 让消费者放弃自己当前持有的波形：只在这一条目再无其它消费者时淘汰缓存并扣减占用。 */
function detach(consumer: WaveformConsumer): void {
  const previousKey = consumerKeys.get(consumer);
  if (previousKey === undefined) return;
  consumerKeys.delete(consumer);
  const entry = cache.get(previousKey);
  if (!entry) return;
  entry.consumers.delete(consumer);
  if (entry.consumers.size === 0) dropEntry(entry);
}

/** 释放指定消费者持有的波形；不传 consumer 时释放全部消费者并清零统计。 */
export function releaseWaveform(consumer?: WaveformConsumer): void {
  if (consumer === undefined) {
    for (const entry of [...cache.values()]) dropEntry(entry);
    consumerKeys.clear();
    stats.waveformBytes = 0;
    return;
  }
  detach(consumer);
}

/** Decode audio once and reduce it to normalized RMS peaks for timeline drawing.
 *  consumer 拥有这次解码结果：同一 key 的多个消费者共享同一个 job；切换/释放只影响自己的引用。 */
export async function decodeWaveform(
  url: string | null | undefined,
  buckets = 1024,
  consumer: WaveformConsumer = WAVEFORM_DEFAULT_CONSUMER,
): Promise<WaveformData | null> {
  const source = url?.trim();
  if (!source) { detach(consumer); return null; }
  const key = buckets + "|" + source;
  const existing = cache.get(key);
  if (existing) {
    if (consumerKeys.get(consumer) !== key) detach(consumer);
    existing.consumers.add(consumer);
    consumerKeys.set(consumer, key);
    return existing.job;
  }
  detach(consumer);
  const controller = new AbortController();
  const { signal } = controller;
  const entry: CacheEntry = { key, job: Promise.resolve(null), controller, consumers: new Set([consumer]), bytes: 0 };
  consumerKeys.set(consumer, key);
  cache.set(key, entry);
  const job = (async (): Promise<WaveformData | null> => {
    try {
      // Avoid retaining whole compressed tracks behind a non-cancellable decoder.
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
      // 解码期间可能被最后一个消费者释放/切换：此时不再把结果计入缓存占用。
      if (cache.get(key) !== entry || entry.consumers.size === 0) return null;
      entry.bytes = buffer.length * channels * 4 + peaks.byteLength;
      stats.waveformBytes += entry.bytes;
      return { peaks, bucketMs: (buffer.duration * 1000) / count, durationMs: buffer.duration * 1000, buffer };
    } catch { return null; }
  })();
  entry.job = job;
  void job.then((result) => { if (!result && cache.get(key) === entry) dropEntry(entry); });
  return job;
}
