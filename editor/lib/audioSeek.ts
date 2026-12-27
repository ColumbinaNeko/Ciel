export type AudioSeekTransition = "instant" | "smooth" | "scrub";
export type AudioSeekRequest = { time: number; transition: AudioSeekTransition };
export type AudioSeekSignal = { revision: number; transition: AudioSeekTransition; targetTime: number };
/** 判断 seek 信号是否对应本画布刚刚发出的请求；是则消耗对应请求并返回剩下的。 */
export function consumeLocalSeekSignal(requests: readonly AudioSeekRequest[], signal: AudioSeekSignal): AudioSeekRequest[] | null {
  const hit = requests.findIndex((r) => r.transition === signal.transition && Math.abs(r.time - signal.targetTime) < 0.5);
  return hit < 0 ? null : requests.slice(hit + 1);
}
