import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "./Icons";
import { t } from "../../i18n/core";
/** 对话框层：实底深色面板配细描边。`inline` 时不渲染遮罩，直接嵌进父容器。 */
export function Modal({ open, inline = false, inlineFooter = false, bodyScroll = true, title, onClose, children, footer, width = "max-w-md", height = "", bodyClassName = "p-4" }: {
  open: boolean;
  /** Renders the same panel inline inside its parent instead of as a dialog. */
  inline?: boolean;
  inlineFooter?: boolean;
  /** inline 模式下是否让整块 body 滚动；false 时由内部各列自己控制。 */
  bodyScroll?: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
  height?: string;
  bodyClassName?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || inline) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.repeat) return;
      if (document.querySelector('[role="menu"],[role="listbox"][style*="position: fixed"]')) return;
      const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
      if (dialogs[dialogs.length - 1] !== panel.current) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, inline, onClose]);
  if (!open) return null;
  if (inline) {
    // inline 形态没有标题栏，内容自己在剩余高度里滚动。
    return (
      <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
        <div className={`${bodyClassName} min-h-0 flex-1 ${bodyScroll ? "overflow-y-auto" : "overflow-hidden"}`}>{children}</div>
        {inlineFooter && footer && <div className="shrink-0 border-t border-white/[0.06] px-4 py-3">{footer}</div>}
      </div>
    );
  }
  if (typeof document === "undefined") return null;
  const body = (
    <div className="ce-portal-root fixed inset-0 z-[80] grid place-items-center bg-black/55 p-4">
      <div ref={panel} role="dialog" aria-modal="true" aria-label={title} className={`ui-modal w-full ${width} ${height} overflow-hidden rounded-[16px] border border-white/[0.08] bg-ink-800 text-slate-100 shadow-[var(--ce-shadow-float)]`}>
        <header className="ui-modal-header flex h-[38px] items-center justify-between border-b border-white/[0.06] pl-4 pr-2">
          <h2 className="font-display text-[0.9375rem] font-semibold text-slate-50">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 transition hover:bg-white/[0.06] hover:text-slate-100"><CloseIcon className="h-4 w-4" /></button>
        </header>
        <div className="modal-body max-h-[70vh] overflow-y-auto">
          <div className={bodyClassName}>{children}</div>
        </div>
        {footer && <footer className="ui-modal-footer flex shrink-0 items-center justify-end gap-2 border-t border-white/[0.06] px-4 py-2.5">{footer}</footer>}
      </div>
    </div>
  );
  return createPortal(body, document.getElementById("ce-portal-host") ?? document.body);
}