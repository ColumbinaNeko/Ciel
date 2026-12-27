export type WaveformOverlayPeaks = { peaks: Float32Array; bucketMs: number };

function bucketRms(samples: Float32Array, start: number, end: number, cap: number): number {
  const span = end - start;
  if (span <= 0) return 0;
  const taps = Math.max(1, Math.min(span, Math.floor(cap)));
  const step = span / taps;
  let acc = 0;
  for (let i = 0; i < taps; i++) {
    const at = Math.min(end - 1, Math.floor(start + (i + 0.5) * step));
    const sample = samples[at] ?? 0;
    acc += sample * sample;
  }
  return Math.sqrt(acc / taps);
}

/** Compress audio samples into a coverage strip: RMS per bucket, smoothed over five buckets, normalised at the 95th percentile. */
export async function computeWaveformOverlay(
  samples: Float32Array,
  sampleRate: number,
  options: { targetBucketMs?: number; maxSamplesPerBucket?: number; yieldEveryBuckets?: number; shouldCancel?: () => boolean; yieldControl?: () => Promise<void> } = {},
): Promise<WaveformOverlayPeaks | null> {
  const targetMs = options.targetBucketMs ?? 2;
  const samplesPerBucket = Math.max(1, Math.round((sampleRate * targetMs) / 1000));
  const bucketMs = (samplesPerBucket / Math.max(1, sampleRate)) * 1000;
  const total = samples.length;
  const bucketCount = Math.max(1, Math.ceil(total / samplesPerBucket));
  const cap = options.maxSamplesPerBucket ?? 48;
  const raw = new Float32Array(bucketCount);
  for (let b = 0; b < bucketCount; b++) {
    raw[b] = bucketRms(samples, b * samplesPerBucket, Math.min(total, (b + 1) * samplesPerBucket), cap);
  }
  if (options.shouldCancel?.()) return null;

  const peaks = new Float32Array(bucketCount);
  for (let b = 0; b < bucketCount; b++) {
    const first = Math.max(0, b - 2);
    const last = Math.min(bucketCount - 1, b + 2);
    let acc = 0;
    for (let k = first; k <= last; k++) acc += raw[k];
    peaks[b] = acc / (last - first + 1);
  }

  const sorted = Float32Array.from(peaks);
  sorted.sort();
  const reference = sorted[Math.floor(sorted.length * 0.95)] || 1;
  for (let b = 0; b < bucketCount; b++) {
    peaks[b] = Math.min(1, peaks[b] / reference);
  }
  return options.shouldCancel?.() ? null : { peaks, bucketMs };
}
