import { useSyncExternalStore } from "react";
import { media } from "../../media";
import type { MediaSnapshot } from "../../media";

/** 模块级稳定回调/快照读取器，避免每次渲染都重新订阅。 */
const subscribeMedia = (onStoreChange: () => void): (() => void) => media.subscribe(onStoreChange);
const getMediaSnapshot = (): MediaSnapshot => media.getSnapshot();

/**
 * 订阅全站共享 media 单例并返回不可变快照。
 * MediaSnapshot = { owner, track, playing, positionMs, durationMs, volume, error }；
 * 快照对象只在字段真的变化时才更换，可直接作为依赖比较。
 */
export function useMedia(): MediaSnapshot {
  return useSyncExternalStore(subscribeMedia, getMediaSnapshot);
}
