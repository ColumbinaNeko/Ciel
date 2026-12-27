/** 悬浮提示：锚点 hover/focus 后在浮层里显示说明，Esc 或移出即收起。 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "../../i18n/core";

const GAP = 10;

export function Tooltip({ content, children, delayMs = 350, className = "", underline = true }: { content: ReactNode; children: ReactNode; delayMs?: number; className?: string; underline?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0, below: true });
  const anchorRef = useRef<HTMLSpanElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef(0);
  const id = useId();

  const cancel = useCallback(() => { window.clearTimeout(timerRef.current); timerRef.current = 0; }, []);
  const show = useCallback((immediate: boolean) => {
    cancel();
    if (immediate) setOpen(true);
    else timerRef.current = window.setTimeout(() => setOpen(true), delayMs);
  }, [cancel, delayMs]);
  const hide = useCallback(() => { cancel(); setOpen(false); }, [cancel]);
  useEffect(() => cancel, [cancel]);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchorRef.current?.getBoundingClientRect();
      const b = bubbleRef.current?.getBoundingClientRect();
      if (!a || !b) return;
      const fitsBelow = a.bottom + 12 + b.height + GAP <= window.innerHeight;
      const below = fitsBelow || a.top - b.height - 12 < GAP;
      const left = Math.max(GAP, Math.min(a.left + a.width / 2 - b.width / 2, window.innerWidth - b.width - GAP));
      setPos({ left, top: below ? a.bottom + 12 : a.top - b.height - 12, below });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, content]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") hide(); };
    const outside = (e: PointerEvent) => { if (!anchorRef.current?.contains(e.target as Node)) hide(); };
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", outside);
    return () => { window.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", outside); };
  }, [open, hide]);

  return (
    <>
      <span
        ref={anchorRef}
        tabIndex={0}
        aria-describedby={open ? id : undefined}
        onMouseEnter={() => { if (!window.matchMedia("(pointer: coarse)").matches) show(false); }}
        onMouseLeave={hide}
        onFocus={() => show(true)}
        onBlur={hide}
        className={"cursor-help outline-none " + (underline ? "underline decoration-dotted underline-offset-4 hover:decoration-slate-400 " : "") + className}
      >
        {children}
      </span>
      {open && typeof document !== "undefined" && createPortal(
        <div
          id={id}
          role="tooltip"
          ref={bubbleRef}
          style={{ position: "fixed", left: pos.left, top: pos.top }}
          className="pointer-events-none z-[400] w-max max-w-[19rem] rounded-lg border border-white/[0.09] bg-ink-700 px-2.5 py-2 text-xs leading-relaxed text-slate-200 shadow-[var(--ce-shadow-float)]"
        >
          {content}
        </div>,
        document.getElementById("ce-portal-host") ?? document.body,
      )}
    </>
  );
}

/** 表单标签旁的小圆圈 i 图标。 */
export function InfoTip({ content, className = "" }: { content: ReactNode; className?: string }) {
  return (
    <Tooltip content={content} underline={false} className={"align-middle " + className}>
      <span role="img" aria-label={t("tooltip.moreInfo")} className="inline-flex h-3.5 w-3.5 select-none items-center justify-center rounded-full text-[9px] font-semibold leading-none text-slate-500 ring-1 ring-inset ring-white/20 transition-colors hover:text-slate-200 hover:ring-white/40">i</span>
    </Tooltip>
  );
}
