import { useSyncExternalStore } from "react";
let enabled = false;
const listeners = new Set<() => void>();
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
export function reduceMotion(): boolean { return enabled || prefersReducedMotion(); }
/** 渲染分辨率倍数：性能模式下固定 1，否则按设备像素比（可封顶）。 */
export function renderScale(cap = Number.POSITIVE_INFINITY): number {
  if (enabled || typeof window === "undefined") return 1;
  return Math.min(cap, window.devicePixelRatio || 1);
}
function subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function usePerformanceMode(): boolean {
  return useSyncExternalStore(subscribe, () => enabled, () => false);
}
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, reduceMotion, () => false);
}
