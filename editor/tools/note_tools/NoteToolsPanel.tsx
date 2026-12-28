/** Note Tools 面板：全谱 / 选区的 LN 与单点互相转换、批量移动 LN 尾部与清理过短 LN，加上按列选择。 */
import { useEffect, useState, type ReactNode } from "react";
import type { ToolPanelProps } from "../base";
import type { NoteTool } from "../../editStore";
import { Button, NumberInput } from "../../components/ui/Controls";
import { t } from "../../i18n/core";

export type NoteToolsPanelProps = ToolPanelProps & {
  tool?: NoteTool;
  keyCount?: number;
  selectionCount?: number;
  totalCount?: number;
  columnCounts?: readonly number[];
  onToolChange?: (tool: NoteTool) => void;
  /** 旧的镜像/反转应用入口（保留兼容）。 */
  onApply?: () => string | null;
  onSelectColumn?: (column: number) => void;
  onSelectAll?: () => void;
  onClearSelection?: () => void;
  snapDivisor?: number;
  selectionHolds?: number;
  holdCount?: number;
  onFullLong?: (ticksGap: number) => string | null;
  onFullRice?: () => string | null;
  onSelectionLong?: (ticksGap: number) => string | null;
  onSelectionRice?: () => string | null;
  onShiftLnEnds?: (deltaMs: number) => string | null;
  onDropShortLn?: (minMs: number) => string | null;
};

const inputClass =
  "h-7 w-full rounded-md ce-tool-field px-1.5 text-center text-xs tabular-nums text-slate-100 ring-1 ring-inset ring-white/[0.08] outline-none";

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 border-t border-white/[0.06] pt-2.5">
      <span className="text-[10.5px] font-medium uppercase tracking-wide text-slate-500">{title}</span>
      {children}
    </div>
  );
}

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

export function NoteToolsPanel({
  open,
  keyCount = 4,
  selectionCount = 0,
  totalCount = 0,
  columnCounts = [],
  onSelectColumn,
  onSelectAll,
  onClearSelection,
  snapDivisor = 4,
  selectionHolds = 0,
  holdCount = 0,
  onFullLong,
  onFullRice,
  onSelectionLong,
  onSelectionRice,
  onShiftLnEnds,
  onDropShortLn,
}: NoteToolsPanelProps) {
  const [feedback, setFeedback] = useState<string | null>(null);
  // 默认值与源项目一致：间隔 1 个吸附刻度、尾部移动 10ms、最短 LN 30ms。
  const [ticksGap, setTicksGap] = useState(1);
  const [endShift, setEndShift] = useState(10);
  const [minLn, setMinLn] = useState(30);
  useEffect(() => { setFeedback(null); }, [open]);
  if (!open) return null;
  const run = (action?: () => string | null) => { if (action) setFeedback(action()); };
  const columns = Array.from({ length: Math.max(0, keyCount) }, (_, index) => index);

  return (
    <div data-note-tools-host="sidebar" className="mx-1.5 mb-2 flex flex-col gap-2.5 rounded-lg bg-white/[0.04] p-3 text-[11px] leading-relaxed text-slate-300 ring-1 ring-inset ring-white/[0.08]">
      <div className="flex items-center justify-between gap-2">
        <span className="shrink-0 tabular-nums text-slate-500">{t("noteTools.selected", { selected: selectionCount, total: totalCount })}</span>
        <span className="flex items-center gap-1.5">
          <button type="button" disabled={!onSelectAll || totalCount === 0} onClick={() => { setFeedback(null); onSelectAll?.(); }} className="text-[10.5px] text-slate-400 transition hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-40">{t("noteTools.selectAll")}</button>
          <button type="button" disabled={!onClearSelection || selectionCount === 0} onClick={() => { setFeedback(null); onClearSelection?.(); }} className="text-[10.5px] text-slate-400 transition hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-40">{t("noteTools.clear")}</button>
        </span>
      </div>

      <Group title={t("noteTools.groupAll")}>
        <div className="flex items-end gap-1.5">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-[10px] text-slate-500">
            {t("noteTools.gap", { divisor: snapDivisor })}
            <NumberInput min={0} max={64} step={1} value={ticksGap} onChange={(e) => setTicksGap(clampInt(e.target.value, 0, 64, ticksGap))} className={inputClass} />
          </label>
          <Button size="sm" variant="primary" disabled={!onFullLong || totalCount === 0} onClick={() => run(() => onFullLong?.(ticksGap) ?? null)}>{t("noteTools.fullLn")}</Button>
        </div>
        <Button size="sm" variant="primary" disabled={!onFullRice || holdCount === 0} onClick={() => run(() => onFullRice?.() ?? null)}>{t("noteTools.fullRice")}</Button>
      </Group>

      <Group title={t("noteTools.groupSelection")}>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="primary" disabled={!onSelectionLong || selectionCount === 0} onClick={() => run(() => onSelectionLong?.(ticksGap) ?? null)}>{t("noteTools.toLn")}</Button>
          <Button size="sm" variant="primary" disabled={!onSelectionRice || selectionHolds === 0} onClick={() => run(() => onSelectionRice?.() ?? null)}>{t("noteTools.toRice")}</Button>
        </div>
      </Group>

      <Group title={t("noteTools.groupLn")}>
        <div className="flex items-end gap-1.5">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-[10px] text-slate-500">
            {t("noteTools.moveEnds")}
            <NumberInput min={-2000} max={2000} step={1} value={endShift} onChange={(e) => setEndShift(clampInt(e.target.value, -2000, 2000, endShift))} className={inputClass} />
          </label>
          <Button size="sm" variant="primary" disabled={!onShiftLnEnds || selectionHolds === 0} onClick={() => run(() => onShiftLnEnds?.(endShift) ?? null)}>{t("common.apply")}</Button>
        </div>
        <div className="flex items-end gap-1.5">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-[10px] text-slate-500">
            {t("noteTools.minLn")}
            <NumberInput min={1} max={2000} step={1} value={minLn} onChange={(e) => setMinLn(clampInt(e.target.value, 1, 2000, minLn))} className={inputClass} />
          </label>
          <Button size="sm" variant="primary" disabled={!onDropShortLn || selectionHolds === 0} onClick={() => run(() => onDropShortLn?.(minLn) ?? null)}>{t("common.apply")}</Button>
        </div>
      </Group>

      <Group title={t("noteTools.byColumn")}>
        <div className="grid gap-1" style={{ gridTemplateColumns: "repeat(" + Math.min(Math.max(1, keyCount), 8) + ", minmax(0, 1fr))" }}>
          {columns.map((column) => {
            const count = columnCounts[column] ?? 0;
            return (
              <button
                key={column}
                type="button"
                disabled={!onSelectColumn || count === 0}
                onClick={() => { setFeedback(null); onSelectColumn?.(column); }}
                title={t("noteTools.columnTitle", { column: column + 1, count })}
                className="rounded px-1 py-0.5 text-center text-[10.5px] tabular-nums text-slate-300 ring-1 ring-inset ring-white/[0.08] transition hover:bg-white/[0.07] disabled:cursor-not-allowed disabled:text-slate-600"
              >
                {column + 1}
              </button>
            );
          })}
        </div>
      </Group>
      {feedback && <p role="status" className="break-words text-[10.5px] leading-relaxed text-emerald-300">{feedback}</p>}
    </div>
  );
}
