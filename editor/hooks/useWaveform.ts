import { useEffect, useState } from "react";
import { decodeWaveform, releaseWaveform } from "../../media/waveform";

/** Timeline waveform: peaks are normalized RMS in 0..1, one bucket per bucketMs. */
export type Waveform = { peaks: Float32Array; bucketMs: number; buffer?: AudioBuffer };

export function useWaveform(url: string | null | undefined, options?: { buckets?: number }): Waveform | null {
  const buckets = options?.buckets ?? 1024;
  const [waveform, setWaveform] = useState<Waveform | null>(null);
  useEffect(() => {
    let alive = true;
    setWaveform(null);
    if (!url) return;
    void decodeWaveform(url, buckets).then((result) => {
      if (!alive || !result) return;
      setWaveform({ peaks: result.peaks, bucketMs: result.bucketMs, buffer: result.buffer });
    });
    return () => { alive = false; releaseWaveform(); };
  }, [url, buckets]);
  return waveform;
}
