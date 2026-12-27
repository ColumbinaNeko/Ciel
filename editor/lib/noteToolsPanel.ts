/** 音频工具面板及其切换按钮属于独立的键盘作用域，编辑器快捷键遇到它们要让路。 */
export const NOTE_TOOLS_SCOPE_SELECTOR = '[data-note-tools-host], [aria-controls="note-tools-panel"], .editor-tool-column';
export function isNoteToolsTarget(target: unknown): boolean {
  if (typeof target !== "object" || target === null) return false;
  if (!("closest" in target) || typeof (target as { closest?: unknown }).closest !== "function") return false;
  return Boolean((target as { closest: (s: string) => unknown }).closest(NOTE_TOOLS_SCOPE_SELECTOR));
}
