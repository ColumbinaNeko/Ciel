/** Map check panel: note, timing, metadata and resource checks (a lightweight AiMod, not the full engine). */
import type { ToolPanelProps } from "../base";
import type { ManiaNote } from "../../types";
import { t } from "../../i18n/core";
import { formatMs, runMapChecks, type MapCheckSeverity, type MapCheckTiming } from "./checks";

export type MapCheckPanelProps = ToolPanelProps & {
  notes?: readonly ManiaNote[];
  timingPoints?: readonly MapCheckTiming[];
  keyCount?: number;
  metadata?: { title?: string; artist?: string; creator?: string; version?: string };
  /** Declared audio file name in the .osu [General] section. */
  audioFile?: string;
  /** Whether the editor has a playable audio resource for this difficulty. */
  audioAvailable?: boolean;
  backgroundFile?: string;
  backgroundAvailable?: boolean;
  previewTimeMs?: number;
  audioDurationMs?: number | null;
  /** 点问题时跳过去并选中涉及的音符。 */
  onJump?: (timeMs: number, ids: string[]) => void;
};

const SEVERITY_DOT: Record<MapCheckSeverity, string> = {
  error: "bg-rose-400/80",
  warning: "bg-amber-300/85",
  info: "bg-slate-400/70",
};

const SEVERITY_TEXT: Record<MapCheckSeverity, string> = {
  error: "text-rose-300",
  warning: "text-amber-200",
  info: "text-slate-400",
};

export function MapCheckPanel({ open, notes = [], keyCount = 4, timingPoints = [], metadata, audioFile, audioAvailable, backgroundFile, backgroundAvailable, previewTimeMs, audioDurationMs, onJump }: MapCheckPanelProps) {
  if (!open) return null;
  const issues = runMapChecks({ notes, keyCount, timingPoints, metadata, audioFile, audioAvailable, backgroundFile, backgroundAvailable, previewTimeMs, audioDurationMs });
  const total = issues.reduce((sum, issue) => sum + issue.count, 0);
  const errCount = issues.filter((i) => i.severity === "error").reduce((sum, i) => sum + i.count, 0);
  const warnCount = issues.filter((i) => i.severity === "warning").reduce((sum, i) => sum + i.count, 0);

  const detailOf = (issue: (typeof issues)[number]): string => {
    if (issue.kind === "metaMissing") {
      const fields = (issue.fields ?? []).map((f) => t("mapCheck.field." + f)).join(t("mapCheck.listSep"));
      return t("mapCheck.metaMissing.detail", { fields });
    }
    return t("mapCheck." + issue.kind + ".detail", issue.params ?? {});
  };

  return (
    <div className="flex flex-col gap-2 text-[11.5px] leading-relaxed text-slate-300" data-map-check-panel="">
      <div className="flex items-center justify-between gap-2">
        <span className="text-slate-400">{t("mapCheck.scope", { keys: keyCount, count: notes.length })}</span>
        <span className={total > 0 ? "shrink-0 font-semibold text-amber-300" : "shrink-0 font-semibold text-emerald-300"}>
          {total === 0 ? t("mapCheck.countOk") : t("mapCheck.badge", { errors: errCount, warnings: warnCount, total })}
        </span>
      </div>
      {issues.length === 0 && (
        <p className="rounded-md bg-emerald-400/[0.06] px-2.5 py-2 text-emerald-200 ring-1 ring-inset ring-emerald-300/20">{t("mapCheck.allClear")}</p>
      )}
      {issues.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {issues.map((issue) => (
            <div key={issue.kind} className="rounded-md bg-white/[0.04] px-2.5 py-2 ring-1 ring-inset ring-white/[0.06]">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className={"h-1.5 w-1.5 shrink-0 rounded-full " + SEVERITY_DOT[issue.severity]} />
                  <span className="truncate font-medium text-slate-100">{t("mapCheck." + issue.kind + ".title")}</span>
                  <span className={"shrink-0 text-[10px] " + SEVERITY_TEXT[issue.severity]}>{t("mapCheck.severity." + issue.severity)}</span>
                </span>
                <span className="shrink-0 tabular-nums text-amber-200">{issue.count}</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">{detailOf(issue)}</p>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span className="tabular-nums text-[10.5px] text-slate-500">{t("mapCheck.first", { time: formatMs(issue.timeMs) })}</span>
                {onJump && (issue.ids.length > 0 || issue.timeMs > 0) && (
                  <button
                    type="button"
                    onClick={() => onJump(issue.timeMs, issue.ids)}
                    className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] text-sky-300 ring-1 ring-inset ring-sky-300/25 transition hover:bg-sky-300/10 hover:text-sky-200"
                  >
                    {t("mapCheck.jump")}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
