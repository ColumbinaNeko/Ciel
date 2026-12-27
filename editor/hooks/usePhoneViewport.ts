import { useLayoutEffect, useSyncExternalStore } from "react";
const QUERY = "(max-width: 780px), (pointer: coarse)";
function media(): MediaQueryList | null { return typeof window === "undefined" ? null : window.matchMedia(QUERY); }
const listeners = new Set<() => void>();
function notify() { for (const fn of listeners) fn(); }
function subscribe(fn: () => void) {
  listeners.add(fn);
  const m = media(); m?.addEventListener("change", fn);
  return () => { listeners.delete(fn); m?.removeEventListener("change", fn); };
}
/** 窄屏或粗指针设备下启用紧凑时间轴；把状态写到 html 的 data-ce-phone 上。 */
export function usePhoneViewport(): boolean {
  const phone = useSyncExternalStore(subscribe, () => media()?.matches === true, () => false);
  useLayoutEffect(() => { if (typeof document !== "undefined") document.documentElement.toggleAttribute("data-ce-phone", phone); }, [phone]);
  return phone;
}
