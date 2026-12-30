/** 马拉松：选择 .osu（可多选，一次一个也行），音频/封面自动从曲库按内容匹配；左侧只列曲目，不改难度名。 */
import { useRef, useState } from "react";
import type { SongSet } from "../../app/contracts/model";
import { loadChartFor } from "../../app/capabilities";
import { useAppLanguage, translateApp, type AppMessageKey } from "../../app/i18n";
import "./mergePack.css";

export type MarathonEntry = { name: string; text: string; audioUrl?: string; coverUrl?: string };
export type MarathonMeta = { title: string; artist: string; creator: string; tags: string; beatmapSetId: string; diffName: string };
const field = (text: string, key: string) => (text.match(new RegExp("^" + key + "\\s*:\\s*(.*)$", "m"))?.[1] ?? "").trim();
const normalize = (s: string) => s.replace(/\r\n/g, "\n").trim();

export function MarathonPanel({ sets = [], onCreate }: { sets?: readonly SongSet[]; onCreate?: (entries: MarathonEntry[], gapMs: number, meta: MarathonMeta, signal?: AbortSignal) => void | Promise<void> }) {
  const lang = useAppLanguage();
  const tr = (key: AppMessageKey, params?: Record<string, string | number>) => translateApp(lang, key, params);
  const [items, setItems] = useState<MarathonEntry[]>([]);
  const [gapSec, setGapSec] = useState(1.5);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("Various Artists");
  const [creator, setCreator] = useState("");
  const [tags, setTags] = useState("");
  const [beatmapSetId, setBeatmapSetId] = useState("-1");
  const [diffName, setDiffName] = useState("Marathon");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const findResources = async (text: string): Promise<{ audioUrl?: string; coverUrl?: string }> => {
    const target = normalize(text);
    for (const s of sets) {
      for (const d of s.diffs) {
        try {
        if (normalize(await loadChartFor(s.source, s.folder, d.file)) !== target) continue;
          return { audioUrl: d.audio ?? s.audio ?? undefined, coverUrl: d.bg ?? s.cover ?? undefined };
        } catch { /* continue */ }
      }
    }
    return {};
  };

  const pick = async (list: FileList | null) => {
    if (!list || !list.length) return;
    setError(null);
    const added: MarathonEntry[] = [];
    for (const f of Array.from(list)) {
      if (!f.name.toLowerCase().endsWith(".osu")) continue;
      let text: string;
      try { text = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error); r.readAsText(f); }); } catch { continue; }
      const t = field(text, "Title"), a = field(text, "Artist"), c = field(text, "Creator"), v = field(text, "Version") || f.name.replace(/\.osu$/i, "");
      const res = await findResources(text);
      added.push({ name: (a + " - " + t + " [" + v + "]").trim(), text, ...res });
      if (!c) { /* creator unused in list */ }
    }
    if (!added.length) { setError(tr("merge.noOsu")); return; }
    setItems((prev) => [...prev, ...added]);
  };

  const submit = async () => {
    if (items.length < 2 || busy) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    try { await onCreate?.(items, Math.max(0, Math.min(30, gapSec)) * 1000, { title: title.trim(), artist: artist.trim() || "Various Artists", creator: creator.trim(), tags: tags.trim(), beatmapSetId: beatmapSetId.trim() || "-1", diffName: diffName.trim() || "Marathon" }, controller.signal); }
    finally { if (abortRef.current === controller) abortRef.current = null; setBusy(false); }
  };
  const cancel = () => { abortRef.current?.abort(); };

  return (
    <div className="cmp-grid">
      <section className="cmp-panel">
        <h3 className="cmp-title">{tr("merge.listTitle")}</h3>
        <label className="cmp-file-btn">
          <span>{tr("merge.addChart")}</span>
          <input type="file" multiple accept=".osu" className="cmp-file-input" onChange={(e) => { void pick(e.target.files); e.target.value = ""; }} />
        </label>
        {items.length === 0 ? (
          <p className="cmp-empty">{tr("marathon.empty")}</p>
        ) : (
          <ul className="cmp-list">
            {items.map((it, i) => (
              <li key={i} className="cmp-item">
                <div className="cmp-item-row">
                  <span className="cmp-item-title">{i + 1}. {it.name}</span>
                  <button type="button" className="cmp-btn" onClick={() => setItems((prev) => prev.filter((_, xi) => xi !== i))}>{tr("merge.remove")}</button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {error && <span role="alert" className="cmp-error">{error}</span>}
      </section>
      <section className="cmp-panel">
        <h3 className="cmp-title">{tr("marathon.settings")}</h3>
        <div className="cmp-form">
          <label className="cmp-label"><span>{tr("merge.packArtist")}</span><input className="cmp-input" value={artist} onChange={(e) => setArtist(e.target.value)} /></label>
          <label className="cmp-label"><span>{tr("merge.packTitle")}</span><input className="cmp-input" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <div className="cmp-form-row">
            <label className="cmp-label"><span>mapper</span><input className="cmp-input" value={creator} onChange={(e) => setCreator(e.target.value)} /></label>
            <label className="cmp-label"><span>tag</span><input className="cmp-input" value={tags} onChange={(e) => setTags(e.target.value)} /></label>
            <label className="cmp-label"><span>beatmapsetid</span><input className="cmp-input" inputMode="numeric" value={beatmapSetId} onChange={(e) => setBeatmapSetId(e.target.value.replace(/[^\d-]/g, ""))} /></label>
            <label className="cmp-label"><span>beatmapid</span><input className="cmp-input" value="0" disabled readOnly /></label>
          </div>
          <label className="cmp-label"><span>{tr("marathon.diffName")}</span><input className="cmp-input" value={diffName} onChange={(e) => setDiffName(e.target.value)} /></label>
          <label className="cmp-label"><span>{tr("mapping.gapLabel")}（{tr("mapping.gapUnit")}）</span><input className="cmp-input" type="number" min={0} max={30} step={0.5} value={gapSec} onChange={(e) => setGapSec(Number(e.target.value))} /></label>
          <button type="button" className="cmp-submit" disabled={busy || items.length < 2} onClick={() => { void submit(); }}>{busy ? tr("merge.working") : tr("mapping.createMarathon")}</button>
          {busy && <button type="button" className="cmp-btn" onClick={cancel}>{tr("common.cancel")}</button>}
        </div>
      </section>
    </div>
  );
}
