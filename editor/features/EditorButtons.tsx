/** 选区浮动工具条与音效附加按钮。 */
export function SelectionActionButton({ label, title, onClick, danger = false, disabled = false }: { label: string; title: string; onClick: () => void; danger?: boolean; disabled?: boolean }) {
  return <button type="button" title={title} disabled={disabled} onClick={onClick} className={"rounded-md px-2 py-1 text-[11px] font-medium transition hover:bg-white/[0.08] disabled:opacity-40 " + (danger ? "text-rose-300" : "text-slate-200")}>{label}</button>;
}
export function HitsoundAddBtn({ label, title, active, onClick }: { label: string; title: string; active: boolean; onClick: () => void }) {
  return <button type="button" title={title} aria-pressed={active} onClick={onClick} className={"grid h-6 min-w-6 place-items-center rounded px-1.5 text-[11px] font-medium transition " + (active ? "bg-white/15 text-slate-50" : "text-slate-400 hover:bg-white/[0.06] hover:text-slate-100")}>{label}</button>;
}
