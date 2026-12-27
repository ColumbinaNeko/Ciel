import type { ManiaNote } from "../types/index";
import { useT } from "../state/index";
import { formatTime } from "../lib/timing";
/** 选区信息卡：单个音符展示起止时间、时长和列；多选展示跨度与列集合。只读。 */
export function NoteInspector({ selected }: { selected: ManiaNote[]; notes: ManiaNote[]; readOnly: boolean; onRetime: (note: ManiaNote) => boolean }) {
  const t = useT();
  if (!selected.length) return null;
  const start = Math.min(...selected.map((n) => n.startTime));
  const end = Math.max(...selected.map((n) => n.endTime ?? n.startTime));
  const single = selected.length === 1 ? selected[0] : null;
  return (
    <div className="pointer-events-auto absolute right-3 top-24 z-20 w-56 rounded-xl border border-white/[0.08] bg-ink-800/95 p-3 text-[11px] text-slate-300 shadow-[var(--ce-shadow-float)]">
      <div className="mb-2 text-[11px] font-medium text-slate-100">{single ? (single.endTime !== undefined && single.endTime > single.startTime ? t("inspector.hold") : t("inspector.note")) : t("inspector.selection")}</div>
      <dl className="flex flex-col gap-1">
        <div className="flex justify-between gap-3"><dt className="text-slate-500">{single ? t("inspector.column") : t("inspector.notes")}</dt><dd className="tabular-nums text-slate-200">{single ? single.column + 1 : selected.length}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-slate-500">{t("inspector.start")}</dt><dd className="tabular-nums text-slate-200">{formatTime(start)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-slate-500">{t("inspector.end")}</dt><dd className="tabular-nums text-slate-200">{formatTime(end)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-slate-500">{t("inspector.duration")}</dt><dd className="tabular-nums text-slate-200">{Math.round(end - start)} ms</dd></div>
      </dl>
    </div>
  );
}
