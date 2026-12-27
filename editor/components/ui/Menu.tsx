import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDownIcon } from "./Icons";
export type MenuItem = { label?: string; onClick?: () => void; title?: string; disabled?: boolean; danger?: boolean; separator?: boolean };
/** 下拉菜单：触发按钮 + 实底浮层，点外部或按 Esc 收起。 */
export function Menu({ label, items, className = "", title }: { label: ReactNode; items: MenuItem[]; className?: string; title?: string; "aria-label"?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !e.isComposing) { e.preventDefault(); setOpen(false); } };
    document.addEventListener("pointerdown", onDown); document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  return (
    <div ref={ref} className="relative inline-flex">
      <button type="button" title={title} aria-expanded={open} onClick={() => setOpen((v) => !v)} className={"ui-btn ui-btn-sm ui-btn-ghost h-7 gap-1 px-2 text-xs " + className}>{label}<ChevronDownIcon className="h-3 w-3" /></button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-1 min-w-44 rounded-xl border border-white/[0.08] bg-ink-700 p-1 text-xs text-slate-200 shadow-[var(--ce-shadow-float)]">
          {items.map((it, i) => it.separator ? <div key={i} className="my-1 h-px bg-white/[0.07]" /> : (
            <button key={i} type="button" role="menuitem" disabled={it.disabled} title={it.title} onClick={() => { setOpen(false); it.onClick?.(); }} className={"flex w-full items-center rounded-md px-2 py-1.5 text-left hover:bg-white/[0.06] disabled:opacity-40 " + (it.danger ? "text-rose-300" : "")}>{it.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
