import { useEffect, useRef, useState } from "react";
import { decodeWaveform, releaseWaveform, type WaveformConsumer } from "../../media/waveform";

/** Timeline waveform: peaks are normalized RMS in 0..1, one bucket per bucketMs. */
export type Waveform = { peaks: Float32Array; bucketMs: number; buffer?: AudioBuffer };

export function useWaveform(url: string | null | undefined, options?: { buckets?: number }): Waveform | null {
  const buckets = options?.buckets ?? 1024;
  const [waveform, setWaveform] = useState<Waveform | null>(null);
  /** 本 hook 的消费者归属：卸载/切歌只释放自己的引用，别的消费者共享的波形不被中断（F6）。 */
  const ownerRef = useRef<WaveformConsumer | null>(null);
  if (ownerRef.current === null) ownerRef.current = Symbol("useWaveform");
  useEffect(() => {
    let alive = true;
    setWaveform(null);
    if (!url) return;
    const owner = ownerRef.current as WaveformConsumer;
    void decodeWaveform(url, buckets, owner).then((result) => {
      if (!alive || !result) return;
      setWaveform({ peaks: result.peaks, bucketMs: result.bucketMs, buffer: result.buffer });
    });
    return () => {
      alive = false;
      releaseWaveform(owner);
    };
  }, [url, buckets]);
  return waveform;
}
