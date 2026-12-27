/** 表单下拉：按钮样式与输入框一致，选项面板渲染到 ce-portal-host 上避免被滚动容器裁切。 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CheckIcon, ChevronDownIcon } from "./Icons";
import { INPUT_CLASS } from "./Controls";

export type DropdownOption<T extends string | number> = { value: T; label: ReactNode; disabled?: boolean };

export function Dropdown<T extends string | number>({ value, options, onChange, className = "", disabled = false, "aria-label": ariaLabel }: {
  value: T;
  options: DropdownOption<T>[];
  onChange: (value: T) => void;
  size?: "sm" | "md";
  className?: string;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const rect = triggerRef.current?.getBoundingClientRect();
    const h = menuRef.current?.offsetHeight ?? 0;
    if (rect) {
      const below = window.innerHeight - rect.bottom;
      const top = below < h + 8 && rect.top > below ? rect.top - h - 4 : rect.bottom + 4;
      setPos({ top: Math.max(8, Math.min(window.innerHeight - h - 8, top)), left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)), width: rect.width });
    }
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.isComposing && !e.defaultPrevented) { e.preventDefault(); setOpen(false); triggerRef.current?.focus(); } };
    const close = () => setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("mousedown", onDown); window.removeEventListener("keydown", onKey); window.removeEventListener("resize", close); };
  }, [open]);

  return (
    <span className={"relative inline-flex min-w-0 " + className}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={INPUT_CLASS + " flex w-full min-w-0 items-center justify-between gap-2 pr-7 text-left text-sm"}
      >
        <span className="min-w-0 truncate">{selected?.label ?? ""}</span>
      </button>
      <ChevronDownIcon className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={menuRef}
          role="listbox"
          aria-label={ariaLabel}
          style={{ position: "fixed", top: pos.top, left: pos.left, minWidth: Math.max(pos.width, 120) }}
          className="z-[300] max-h-[min(18rem,60vh)] overflow-y-auto rounded-xl border border-white/[0.08] bg-ink-700 p-1 text-xs text-slate-200 shadow-[var(--ce-shadow-float)]"
        >
          {options.map((o) => {
            const active = o.value === value;
            return (
              <button
                key={String(o.value)}
                type="button"
                role="option"
                aria-selected={active}
                disabled={o.disabled}
                onClick={() => { if (o.disabled) return; onChange(o.value); setOpen(false); triggerRef.current?.focus(); }}
                className={"flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left disabled:cursor-not-allowed disabled:opacity-40 " + (active ? "bg-white/[0.06] text-slate-50" : "text-slate-200")}
              >
                <span className="min-w-0 truncate">{o.label}</span>
                {active && <CheckIcon className="h-3.5 w-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>,
        document.getElementById("ce-portal-host") ?? document.body,
      )}
    </span>
  );
}
