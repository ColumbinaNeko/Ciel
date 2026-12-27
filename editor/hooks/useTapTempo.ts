/** 敲击测速：记录最近 32 次点击时间，用最小二乘直线拟合出周期与首个拍点。 */
import { useCallback, useMemo, useState } from "react";

export function useTapTempo(getTime: () => number) {
  const [taps, setTaps] = useState<number[]>([]);

  const tap = useCallback(() => {
    const now = getTime();
    setTaps((prev) => {
      if (prev.length > 0 && now - prev[prev.length - 1] > 2000) return [now];
      const next = [...prev, now];
      return next.length > 32 ? next.slice(-32) : next;
    });
  }, [getTime]);
  const reset = useCallback(() => setTaps([]), []);

  const result = useMemo(() => {
    const n = taps.length;
    if (n < 2) return { bpm: null as number | null, offset: taps[0] ?? null, count: n };
    const sumI = (n * (n - 1)) / 2;
    const sumII = ((n - 1) * n * (2 * n - 1)) / 6;
    let sumT = 0;
    let sumIT = 0;
    for (let i = 0; i < n; i++) {
      sumT += taps[i];
      sumIT += i * taps[i];
    }
    const denom = n * sumII - sumI * sumI;
    const slope = denom !== 0 ? (n * sumIT - sumI * sumT) / denom : 0;
    const intercept = (sumT - slope * sumI) / n;
    const bpm = slope > 0 ? Math.round((60000 / slope) * 100) / 100 : null;
    return { bpm, offset: Math.round(intercept), count: n };
  }, [taps]);

  return { tap, reset, bpm: result.bpm, offset: result.offset, count: result.count };
}
