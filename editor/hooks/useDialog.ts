/** 供编辑器键盘判断是否有打开的模态对话框。 */
export function dialogIsOpen(): boolean {
  if (typeof document === "undefined") return false;
  return !!document.querySelector('[role="dialog"][aria-modal="true"]');
}

/** 编辑器全局热键的浮层屏障：打开模态框/菜单/浮层下拉时不抢键（常驻难度列表不算）。 */
export function shortcutOverlayIsOpen(): boolean {
  if (typeof document === "undefined") return false;
  if (dialogIsOpen() || document.querySelector(".timeline-context-menu, #ce-editor-status-details")) return true;
  return !!document.querySelector('[role="menu"], [role="listbox"][style*="position: fixed"]');
}
