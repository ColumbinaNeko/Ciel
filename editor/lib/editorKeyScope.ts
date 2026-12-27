export const EDITOR_KEY_OWNER_SELECTOR = "[data-editor-keys]";
/** 时间轴、技能分布条等自管方向键的控件聚焦时，画布键盘处理让路。 */
export function ownsEditorKeys(target: unknown): boolean {
  if (typeof target !== "object" || target === null) return false;
  if (!("closest" in target) || typeof (target as { closest?: unknown }).closest !== "function") return false;
  return Boolean((target as { closest: (s: string) => unknown }).closest(EDITOR_KEY_OWNER_SELECTOR));
}
