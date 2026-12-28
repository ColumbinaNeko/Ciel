import { useEffect, useState } from "react";
import { Button } from "../components/ui/Controls";
import { createProjectVersion, createVersion, listVersions, removeVersion, type VersionProjectSnapshot, type VersionSnapshot } from "../versionStore";
import { t, editorLanguage } from "../i18n/core";

function fmtTime(ms: number): string {
  const total = Math.max(0, ms) / 1000;
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, "0")}`;
}

/** Bookmark list inside the right rail: add at the playhead, rename, remove. */
export function BookmarkPanel({ bookmarks, labels, currentTime, onSeek, onChange }: {
  bookmarks: number[];
  labels: Record<string, string>;
  currentTime: () => number;
  onSeek: (ms: number) => void;
  onChange: (bookmarks: number[], labels: Record<string, string>) => void;
}) {
  const sorted = [...bookmarks].sort((a, b) => a - b);
  const add = () => {
    const at = Math.max(0, Math.round(currentTime()));
    if (bookmarks.some((b) => Math.abs(b - at) < 1)) return;
    onChange([...bookmarks, at], labels);
  };
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-[11px] text-slate-400">{t("bookmark.count", { count: bookmarks.length })}</span>
        <Button size="sm" variant="secondary" onClick={add}>{t("bookmark.addAtPlayhead")}</Button>
      </div>
      {sorted.length === 0 ? (
        <p className="rounded-xl border border-white/[0.06] bg-white/[0.04] px-3 py-4 text-center text-[11.5px] text-slate-500">{t("bookmark.empty")}</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {sorted.map((ms) => {
            const key = String(ms);
            return (
              <div key={key} className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.04] px-2.5 py-1.5">
                <button type="button" onClick={() => onSeek(ms)} className="w-16 shrink-0 font-mono text-[11px] tabular-nums text-accent hover:underline">{fmtTime(ms)}</button>
                <input
                  value={labels[key] ?? ""}
                  placeholder={t("bookmark.namePlaceholder")}
                  onChange={(e) => onChange(bookmarks, { ...labels, [key]: e.target.value })}
                  className="min-w-0 flex-1 rounded-md border border-white/[0.08] ce-tool-field px-2 py-1 text-xs text-slate-100 outline-none focus:border-white/25"
                />
                <button type="button" onClick={() => { const next = { ...labels }; delete next[key]; onChange(bookmarks.filter((b) => b !== ms), next); }} className="shrink-0 text-[11px] text-rose-300 hover:text-rose-200">{t("bookmark.delete")}</button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Version entries in the right rail: browser-local snapshots (localStorage). */
export type VersionDraft = { text?: string; project?: VersionProjectSnapshot; label?: string };
export type VersionControlPanelProps = {
  storageKey: string;
  /** 取当前编辑状态：项目级快照（全部难度）或旧式单难度文本；null 表示当前没有可保存的谱面。 */
  onCreate?: () => VersionDraft | null | Promise<VersionDraft | null>;
  onRestore: (stamp: string) => Promise<void>;
  /** 自动快照写入后由编辑器递增，打开着的面板据此刷新列表。 */
  refreshTick?: number;
};

function formatSavedAt(ms: number): string {
  try {
    return new Date(ms).toLocaleString(editorLanguage() === "en" ? "en-US" : "zh-CN", { hour12: false });
  } catch {
    return new Date(ms).toISOString();
  }
}

export function VersionControlPanel({ storageKey, onCreate, onRestore, refreshTick = 0 }: VersionControlPanelProps) {
  const [entries, setEntries] = useState<VersionSnapshot[] | null>(null);
  const [message, setMessage] = useState("");
  const [creating, setCreating] = useState(false);
  const refresh = () => {
    try { setEntries(listVersions(storageKey)); } catch { setEntries([]); }
  };
  useEffect(() => { setMessage(""); refresh(); }, [storageKey]);
  useEffect(() => { refresh(); }, [refreshTick]);
  const create = async () => {
    if (!onCreate || creating) return;
    setCreating(true);
    try {
      const input = await onCreate();
      if (!input) { setMessage(t("versions.noneToSave")); return; }
      const saved = input.project
        ? createProjectVersion(storageKey, input.project, input.label)
        : input.text !== undefined ? createVersion(storageKey, input.text, input.label) : null;
      if (!saved) { setMessage(t("versions.saveFailed")); return; }
      refresh();
      setMessage(t("versions.created", { name: saved.label ?? formatSavedAt(saved.savedAt) }));
    } catch (e) {
      setMessage(t("versions.saveFailed"));
    } finally {
      setCreating(false);
    }
  };
  const restore = async (stamp: string) => {
    try {
      await onRestore(stamp);
      setMessage(t("versions.restored"));
    } catch (e) {
      setMessage(t("versions.restoreFailed", { error: e instanceof Error ? e.message : String(e) }));
    }
  };
  const remove = (stamp: string) => {
    const next = removeVersion(storageKey, stamp);
    if (next === null) { setMessage(t("versions.deleteFailed")); return; }
    setEntries(next);
    setMessage(t("versions.deleted"));
  };
  return (
    <div className="flex flex-col gap-2.5">
      <p className="px-1 text-[11.5px] leading-relaxed text-slate-400">
        {t("versions.help")}
      </p>
      <div className="flex items-center gap-1.5">
        <Button size="sm" variant="accent" disabled={!onCreate || creating} onClick={() => void create()}>{t("versions.create")}</Button>
        <Button size="sm" variant="secondary" onClick={refresh}>{t("versions.refresh")}</Button>
      </div>
      {message && <p role="status" className="px-1 text-[11px] leading-relaxed text-slate-400">{message}</p>}
      {onCreate === undefined && <p className="px-1 text-[11px] leading-relaxed text-slate-500">{t("versions.notConnected")}</p>}
      {entries !== null && (
        entries.length === 0 ? <p className="px-1 text-[11.5px] text-slate-500">{t("versions.empty")}</p> :
        <div className="flex flex-col gap-1.5">
          {entries.map((e) => (
            <div key={e.stamp} className="flex items-center gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.04] px-2.5 py-1.5 text-[11px]">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-slate-300">{e.label ?? formatSavedAt(e.savedAt)}</span>
                <span className="text-[10px] tabular-nums text-slate-500">{formatSavedAt(e.savedAt)}</span>
              </span>
              <button type="button" onClick={() => void restore(e.stamp)} className="shrink-0 text-sky-300 hover:text-sky-200">{t("versions.restore")}</button>
              <button type="button" onClick={() => remove(e.stamp)} className="shrink-0 text-rose-300 hover:text-rose-200">{t("versions.delete")}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
