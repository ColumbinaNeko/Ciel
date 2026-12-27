/** 长曲库列表窗口化：只挂载可视区 ± overscan 的行；行高按 key 实测缓存，未实测的用估算。 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

export type UseVirtualRowsInput = {
  /** 当前列表总行数 */
  count: number;
  /** 第 index 行的稳定 key（用于缓存实测行高，排序/过滤后仍可复用） */
  getKey: (index: number) => string;
  /** 未实测过时的行高估算（px） */
  estimateHeight: (index: number) => number;
  /** 行高会整体变化的条件（布局 / 是否显示难度子行）：变了清空实测缓存 */
  clearKey: string;
  /** 列表内容或顺序变化的条件：变了重新计算偏移 */
  orderKey: string;
  /** 视口上下额外渲染的像素 */
  overscanPx?: number;
};

export type VirtualRows = {
  /** 挂到滚动容器（overflow:auto）上 */
  containerRef: (el: HTMLDivElement | null) => void;
  /** 要渲染的 [start, end) 行下标（行元素上写 data-vrow={index}，行高从 DOM 实测） */
  range: [number, number];
  padTop: number;
  padBottom: number;
  /** 把指定行滚入视口（auto=只滚到刚好可见；start=贴顶；center=居中）。 */
  scrollToIndex: (index: number, align?: "auto" | "start" | "center") => void;
};

/** 第一个 >= value 的下标（offsets 单调不减） */
function lowerBound(offsets: number[], value: number): number {
  let lo = 0; let hi = offsets.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (offsets[mid] < value) lo = mid + 1; else hi = mid; }
  return lo;
}

export function useVirtualRows(input: UseVirtualRowsInput): VirtualRows {
  const { count, getKey, estimateHeight, clearKey, orderKey, overscanPx = 320 } = input;
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const containerRef = useCallback((el: HTMLDivElement | null) => { setContainerEl(el); }, []);
  const [scroll, setScroll] = useState({ top: 0, height: 0, offset: 0 });
  const [tick, setTick] = useState(0);

  const latestRef = useRef({ getKey, estimateHeight, count });
  latestRef.current = { getKey, estimateHeight, count };

  // 行高按 key 缓存；布局或难度子行显示方式变化时整体作废。
  const cacheRef = useRef<{ clearKey: string; heights: Map<string, number> }>({ clearKey, heights: new Map() });
  if (cacheRef.current.clearKey !== clearKey) cacheRef.current = { clearKey, heights: new Map() };

  const offsets = useMemo(() => {
    const arr: number[] = new Array(count + 1);
    arr[0] = 0;
    const heights = cacheRef.current.heights;
    const { getKey: keyOf, estimateHeight: estimate } = latestRef.current;
    for (let i = 0; i < count; i++) {
      const measured = heights.get(keyOf(i));
      arr[i + 1] = arr[i] + (measured !== undefined ? measured : estimate(i));
    }
    return arr;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, orderKey, clearKey, tick]);

  // 每次提交后：实测当前已挂载行的高度并刷新滚动快照（兼带表头等行起点偏移）。
  useLayoutEffect(() => {
    const el = containerEl;
    if (!el) return;
    let changed = false;
    const heights = cacheRef.current.heights;
    const { getKey: keyOf, count: total } = latestRef.current;
    const rows = el.querySelectorAll<HTMLElement>("[data-vrow]");
    for (const row of rows) {
      const index = Number(row.getAttribute("data-vrow"));
      if (!Number.isFinite(index) || index < 0 || index >= total) continue;
      const h = row.getBoundingClientRect().height;
      if (h <= 0) continue;
      const key = keyOf(index);
      const prev = heights.get(key);
      if (prev === undefined || Math.abs(prev - h) > 0.5) { heights.set(key, h); changed = true; }
    }
    if (changed) setTick((t) => t + 1);
    const body = el.querySelector<HTMLElement>("[data-vlist-body]");
    const offset = body ? body.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop : 0;
    const top = el.scrollTop; const height = el.clientHeight;
    if (Math.abs(scroll.offset - offset) > 1 || Math.abs(scroll.top - top) > 1 || Math.abs(scroll.height - height) > 1) {
      setScroll({ top, height, offset });
    }
  });

  // 滚动 / 视口尺寸变化时更新（rAF 节流）。
  useEffect(() => {
    const el = containerEl;
    if (!el) return;
    let raf = 0;
    const read = () => {
      const body = el.querySelector<HTMLElement>("[data-vlist-body]");
      const offset = body ? body.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop : 0;
      setScroll((prev) => (
        prev.top === el.scrollTop && prev.height === el.clientHeight && Math.abs(prev.offset - offset) <= 1
          ? prev : { top: el.scrollTop, height: el.clientHeight, offset }
      ));
    };
    const onScroll = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; read(); }); };
    read();
    el.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => { el.removeEventListener("scroll", onScroll); if (raf) cancelAnimationFrame(raf); ro.disconnect(); };
  }, [containerEl]);

  const [start, end] = useMemo(() => {
    if (count === 0) return [0, 0];
    const total = offsets[count];
    const relTop = Math.max(0, scroll.top - scroll.offset);
    const topLimit = Math.max(0, relTop - overscanPx);
    const bottomLimit = Math.min(total, relTop + Math.max(scroll.height, 0) + overscanPx);
    let s = lowerBound(offsets, topLimit);
    if (s > 0) s -= 1;
    s = Math.min(Math.max(s, 0), count - 1);
    let e = lowerBound(offsets, bottomLimit);
    e = Math.min(count, Math.max(e, s + 1));
    return [s, e];
  }, [offsets, scroll, overscanPx, count]);

  const scrollToIndex = (index: number, align: "auto" | "start" | "center" = "auto"): void => {
    const el = containerEl;
    if (!el || index < 0 || index >= count) return;
    const rowTop = offsets[index];
    const rowBottom = offsets[index + 1] ?? rowTop;
    const body = el.querySelector<HTMLElement>("[data-vlist-body]");
    const base = body ? body.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop : 0;
    const top = base + rowTop;
    const bottom = base + rowBottom;
    let next = el.scrollTop;
    if (align === "start") next = top;
    else if (align === "center") next = top - Math.max(0, (el.clientHeight - (bottom - top)) / 2);
    else if (top < el.scrollTop) next = top;
    else if (bottom > el.scrollTop + el.clientHeight) next = bottom - el.clientHeight;
    else return;
    el.scrollTop = Math.max(0, next);
  };

  return {
    containerRef,
    range: [start, end],
    padTop: offsets[start] ?? 0,
    padBottom: offsets[count] !== undefined ? offsets[count] - (offsets[end] ?? offsets[count]) : 0,
    scrollToIndex,
  };
}
