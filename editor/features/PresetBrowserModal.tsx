/** 预设浏览器：保存/搜索/复制/删除本机的音符图案预设（localStorage）。 */
import { useEffect, useMemo, useState } from "react";
import { Modal } from "../components/ui/Modal";
import { Button, TextInput } from "../components/ui/Controls";
import { patternSnap, type PatternNote } from "../lib/patterns";
import { deleteLocalPreset, listLocalPresets, saveLocalPreset, type LocalPreset } from "../lib/localPresets";
import { t } from "../i18n/core";

export type PresetBrowserModalProps = {
  open: boolean;
  onClose: () => void;
  activeKeyCount: number;
  /** 当前选中的音符（相对首个音符的图案表示）。 */
  selection: PatternNote[];
  onCopy: (pattern: PatternNote[]) => void;
};

/** 小预览：横向列、纵向时间。 */
function PatternPreview({ pattern, keyCount }: { pattern: PatternNote[]; keyCount: number }) {
  const W = 44, H = 44;
  let span = 1;
  for (const n of pattern) span = Math.max(span, (n.endTime ?? n.startTime) + 1);
  const stats = pattern.map((n) => {
    const end = n.endTime ?? n.startTime;
    return { x: n.column, y0: n.startTime / span, y1: end / span };
  });
  return (
    <svg viewBox={"0 0 " + W + " " + H} width={W} height={H} aria-hidden="true" className="shrink-0 rounded-md bg-black/30 ring-1 ring-inset ring-white/[0.06]">
      {Array.from({ length: keyCount }, (_, c) => (
        <line key={c} x1={(c + 0.5) * (W / keyCount)} y1={0} x2={(c + 0.5) * (W / keyCount)} y2={H} stroke="rgba(255,255,255,0.06)" strokeWidth={0.5} />
      ))}
      {stats.map((s, i) => (
        <line
          key={i}
          x1={(s.x + 0.5) * (W / keyCount)}
          x2={(s.x + 0.5) * (W / keyCount)}
          y1={s.y0 * H}
          y2={Math.max(s.y1 * H, s.y0 * H + 2)}
          stroke="rgb(var(--ce-accent-rgb))"
          strokeWidth={Math.max(2, W / keyCount - 2)}
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}

export function PresetBrowserModal({ open, onClose, activeKeyCount, selection, onCopy }: PresetBrowserModalProps) {
  const [presets, setPresets] = useState<LocalPreset[]>(() => listLocalPresets());
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPresets(listLocalPresets());
    setQuery(""); setName(""); setError(null); setNotice(null); setPendingDelete(null);
  }, [open]);

  const filtered = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return presets;
    return presets.filter((p) => {
      const hay = [p.name, p.description, ...p.tags, p.keyCount + "k"].join(" ").toLowerCase();
      return terms.every((term) => hay.includes(term));
    });
  }, [presets, query]);

  const save = () => {
    setError(null); setNotice(null);
    try {
      saveLocalPreset({ name, keyCount: activeKeyCount, pattern: selection });
      setName("");
      setNotice(t("presets.saved"));
      setPresets(listLocalPresets());
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg.startsWith("presets.") ? t(msg) : msg);
    }
  };

  const remove = (id: string) => {
    deleteLocalPreset(id);
    setPendingDelete(null);
    setPresets(listLocalPresets());
  };

  const snap = (pattern: PatternNote[]) => {
    const divisor = patternSnap(pattern);
    return divisor ? "1/" + divisor : "";
  };

  return (
    <Modal open={open} title={t("presets.title")} onClose={onClose} width="max-w-2xl">
      <div className="mb-3 flex items-start gap-2">
        <TextInput
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={selection.length ? t("presets.saveName") : t("presets.selectFirst")}
          aria-label={t("presets.saveName")}
          disabled={!selection.length}
          className="flex-1"
        />
        <Button variant="accent" onClick={save} disabled={!selection.length || !name.trim()}>{t("presets.saveSelection")}</Button>
      </div>
      <div className="mb-3">
        <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("presets.search")} className="w-full" />
      </div>
      {notice && <p role="status" className="mb-3 text-xs text-emerald-300">{notice}</p>}
      {error && <p className="mb-3 text-xs text-rose-300">{error}</p>}
      {filtered.length === 0 && (
        <p className="rounded-lg bg-white/[0.03] px-4 py-6 text-center text-xs text-slate-400">{t("presets.empty")}</p>
      )}
      {filtered.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {filtered.map((preset) => (
            <div key={preset.id} className="flex gap-3 rounded-lg bg-white/[0.03] p-3">
              <PatternPreview pattern={preset.pattern} keyCount={preset.keyCount} />
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="truncate text-sm font-semibold text-slate-100">{preset.name}</div>
                <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                  <span>{preset.keyCount}K · {t("diffModal.notes", { count: preset.pattern.length })}</span>
                  {snap(preset.pattern) && <span>· {snap(preset.pattern)}</span>}
                </div>
                {preset.keyCount > activeKeyCount && (
                  <p className="mt-1 text-[10px] text-amber-400/80">{t("presets.madeFor", { keys: preset.keyCount, active: activeKeyCount })}</p>
                )}
                <div className="mt-auto flex items-center gap-2 pt-2">
                  <Button variant="accent" size="sm" onClick={() => onCopy(preset.pattern)}>{t("presets.copy")}</Button>
                  <Button variant={pendingDelete === preset.id ? "danger" : "ghost"} size="sm" onClick={() => pendingDelete === preset.id ? remove(preset.id) : setPendingDelete(preset.id)}>
                    {pendingDelete === preset.id ? t("presets.deleteConfirm") : t("presets.delete")}
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
