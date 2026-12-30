/** 编辑器试听倍率的单一派生源（F7）。
 *  慢放键（按住期间）优先于 Rate 面板试听，两者都只在面板/按键生效期间覆盖基准倍率；
 *  松开慢放键后会回到面板正在试听的倍率，不会恢复成旧值覆盖面板显示。 */
export const SLOW_MO_RATE = 0.25;

export type PlaybackRateState = {
  /** 底部速度 / PpCounter 的基准倍率（Rate 面板与慢放之外的正常速率）。 */
  baseRate: number;
  /** Rate 面板正在试听的倍率；null 表示未在试听。 */
  previewRate: number | null;
  /** 慢放键是否按住。 */
  slowMo: boolean;
};

export function derivePlaybackRate({ baseRate, previewRate, slowMo }: PlaybackRateState): number {
  const base = Number.isFinite(baseRate) && baseRate > 0 ? baseRate : 1;
  if (slowMo) return SLOW_MO_RATE;
  if (typeof previewRate === "number" && Number.isFinite(previewRate) && previewRate > 0) return previewRate;
  return base;
}
