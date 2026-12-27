/** 画布上的小标签用：最多两位小数，去掉多余的零。 */
export function formatUiNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return String(Math.round(value * 100) / 100);
}
