/** 吸附/分度线状态辅助：slider、输入框、自由、网格与吸附各自解耦。 */
import { FREE_SNAP, SNAP_SLIDER_STOPS, type SnapDivisor, type ViewState } from "../types";

export type SnapView = Pick<ViewState, "snapDivisor" | "snapFree" | "snapGrid">;

/** 实际交给吸附/落点/粘贴逻辑的分度；自由时返回 FREE_SNAP（0）。 */
export function effectiveSnapDivisor(view: Pick<ViewState, "snapDivisor" | "snapFree">): SnapDivisor {
  return view.snapFree ? FREE_SNAP : view.snapDivisor;
}

/** slider 档位：0 = none，1.. = SNAP_SLIDER_STOPS 的下标+1，-1 = 自定义值（或网格隐藏时的自定义分度）。 */
export function sliderIndexForView(view: Pick<ViewState, "snapDivisor" | "snapGrid">): number {
  if (!view.snapGrid) return 0;
  const index = (SNAP_SLIDER_STOPS as readonly number[]).indexOf(view.snapDivisor);
  return index >= 0 ? index + 1 : -1;
}

export function isCustomSnap(view: Pick<ViewState, "snapDivisor" | "snapGrid">): boolean {
  return view.snapGrid && !(SNAP_SLIDER_STOPS as readonly number[]).includes(view.snapDivisor);
}

/** 自定义值不在档位时，滑块几何位置用最近档位；视觉上隐藏旋钮。 */
export function nearestSliderIndex(divisor: number): number {
  let best = 0; let bestGap = Infinity;
  for (let i = 0; i < SNAP_SLIDER_STOPS.length; i++) {
    const gap = Math.abs(Math.log2(SNAP_SLIDER_STOPS[i] / Math.max(1, divisor)));
    if (gap < bestGap) { best = i; bestGap = gap; }
  }
  return best + 1;
}

export function sliderStopAt(index: number): number | null {
  return index >= 1 && index <= SNAP_SLIDER_STOPS.length ? SNAP_SLIDER_STOPS[index - 1] : null;
}

/** 1/N 输入框的显示值：none（网格隐藏）记作 1/0，输入框只显示 0。 */
export function snapInputText(view: Pick<ViewState, "snapDivisor" | "snapGrid">): string {
  return view.snapGrid ? String(view.snapDivisor) : "0";
}

/** 解析 1/N 输入框：0 表示 none（隐藏网格），1..48 表示分度；空或越界返回 null。 */
export function parseSnapInput(raw: string): number | null {
  const n = Math.round(Number(raw));
  return raw.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 48 ? n : null;
}
