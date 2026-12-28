/** 合谱（谱包）：只选 .osu，音频/背景从曲库里自动按内容匹配；两块画布 = 添加列表 + 谱包元信息。 */
import { useState } from "react";
import type { SongSet } from "../../app/contracts/model";
import { loadChartFor, assetUrl } from "../../app/capabilities";
import { useAppLanguage, translateApp, type AppMessageKey } from "../../app/i18n";
import "./mergePack.css";

export type MergedPackEntry = { name: string; text: string; audio?: { dataUrl: string; fileName: string }; background?: { dataUrl: string; fileName: string } };
export type MergedPackInput = { title: string; artist: string; creator: string; tags: string; beatmapSetId: string; entries: MergedPackEntry[] };

type Item = { id: number; text: string; placeholder: string; name: string; audioUrl?: string; bgUrl?: string; defaults: { title: string; artist: string; creator: string }; version: string };

const BAD = /[\\/:*?"<>|]+/g;
const safeName = (s: string) => s.trim().replace(BAD, "_") || "diff";
const field = (text: string, key: string) => (text.match(new RegExp("^" + key + "\\s*:\\s*(.*)$", "m"))?.[1] ?? "").trim();
const readText = (file: File) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error); r.readAsText(file); });
const extOf = (url: string) => { const clean = url.split(/[?#]/)[0]; const base = clean.split(/[\\/]/).pop() ?? ""; const i = base.lastIndexOf("."); return i > 0 ? base.slice(i + 1).toLowerCase() : ""; };
const normalize = (s: string) => s.replace(/\r\n/g, "\n").trim();
const urlToDataUrl = async (url: string): Promise<string> => {
  const res = await fetch(assetUrl(url));
  if (!res.ok) throw new Error("HTTP " + res.status);
  const blob = await res.blob();
  return await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
};
const setField = (text: string, key: string, value: string) => {
  const re = new RegExp("^" + key + "\\s*:.*$", "m");
  if (re.test(text)) return text.replace(re, key + ":" + value);
  const secMatch = text.match(/\[Metadata\][\s\S]*?(?=\n\[)/);
  if (secMatch) { const sec = secMatch[0].replace(/\s+$/, ""); return text.replace(sec, sec + "\n" + key + ":" + value); }
  return text.replace("[Difficulty]", "[Metadata]\n" + key + ":" + value + "\n\n[Difficulty]");
};

export function MergePackPanel({ sets = [], onCreate }: { sets?: readonly SongSet[]; onCreate?: (pack: MergedPackInput) => boolean | void | Promise<boolean | void> }) {
  const lang = useAppLanguage();
  const tr = (key: AppMessageKey, params?: Record<string, string | number>) => translateApp(lang, key, params);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("Various Artists");
  const [creator, setCreator] = useState("");
  const [tags, setTags] = useState("");
  const [beatmapSetId, setBeatmapSetId] = useState("-1");
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const findResources = async (text: string): Promise<{ audioUrl?: string; bgUrl?: string }> => {
    const target = normalize(text);
    for (const s of sets) {
      for (const d of s.diffs) {
        try {
        if (normalize(await loadChartFor(s.source, s.folder, d.file)) !== target) continue;
          return { audioUrl: d.audio ?? s.audio ?? undefined, bgUrl: d.bg ?? s.cover ?? undefined };
        } catch { /* 读不到就继续找 */ }
      }
    }
    return {};
  };

  const pickFiles = async (list: FileList | null) => {
    if (!list || !list.length) return;
    setError(null);
    const files = Array.from(list).filter((f) => f.name.toLowerCase().endsWith(".osu"));
    const next: Item[] = [];
    let index = Date.now();
    for (const f of files) {
      let text: string;
      try { text = await readText(f); } catch { continue; }
      const t = field(text, "Title"), a = field(text, "Artist"), c = field(text, "Creator"), v = field(text, "Version") || f.name.replace(/\.osu$/i, "");
      const placeholder = a + " - " + t + " (" + c + ") [" + v + "]";
      const res = await findResources(text);
      next.push({ id: index++, text, placeholder, name: placeholder, audioUrl: res.audioUrl, bgUrl: res.bgUrl, defaults: { title: t, artist: a, creator: c }, version: v });
    }
    if (!next.length) { setError(tr("merge.noOsu")); return; }
    setItems((prev) => [...prev, ...next]);
  };

  const submit = async () => {
    if (!items.length || busy) return;
    setBusy(true);
    setError(null);
    try {
      const packTitle = title.trim(), packArtist = artist.trim() || "Various Artists", packCreator = creator.trim(), packTags = tags.trim();
      const packSetId = beatmapSetId.trim() === "" ? "-1" : beatmapSetId.trim();
      const entries: MergedPackEntry[] = [];
      for (const it of items) {
        const name = safeName(it.name || it.placeholder);
        let text = it.text.replace(/^Version\s*:.*$/m, "Version:" + name);
        text = setField(text, "Title", packTitle);
        text = setField(text, "Artist", packArtist);
        text = setField(text, "Creator", packCreator);
        text = setField(text, "Tags", packTags);
        text = setField(text, "BeatmapSetID", packSetId);
        text = setField(text, "BeatmapID", "0");
        const entry: MergedPackEntry = { name, text };
        if (it.audioUrl) {
          const fileName = name + "." + (extOf(it.audioUrl) || "mp3");
          text = setField(text, "AudioFilename", fileName);
          entry.audio = { fileName, dataUrl: await urlToDataUrl(it.audioUrl) };
        }
        if (it.bgUrl) {
          const fileName = name + "." + (extOf(it.bgUrl) || "jpg");
          text = text.replace(/^(\s*)0,0,"[^"]+"/m, '$1' + '0,0,"' + fileName + '"');
          entry.background = { fileName, dataUrl: await urlToDataUrl(it.bgUrl) };
        }
        entry.text = text;
        entries.push(entry);
      }
      const ok = await onCreate?.({ title: packTitle, artist: packArtist, creator: packCreator, tags: packTags, beatmapSetId: packSetId, entries });
      if (ok === false) setError(tr("merge.failed"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cmp-grid">
      <section className="cmp-panel">
        <h3 className="cmp-title">{tr("merge.listTitle")}</h3>
        <label className="cmp-file-btn">
          <span>{tr("merge.addChart")}</span>
          <input type="file" multiple accept=".osu" className="cmp-file-input" onChange={(e) => { void pickFiles(e.target.files); e.target.value = ""; }} />
        </label>
        {items.length === 0 ? (
          <p className="cmp-empty">{tr("merge.listEmpty")}</p>
        ) : (
          <ul className="cmp-list">
            {items.map((it, i) => {
              const tpl1 = [it.defaults.artist, it.defaults.title].filter(Boolean).join(" - ");
              const tpl2 = (it.version + " (" + it.defaults.creator + ")").trim();
              const rename = (value: string) => setItems((prev) => prev.map((x, xi) => (xi === i ? { ...x, name: value } : x)));
              return (
                <li key={it.id} className="cmp-item">
                  <div className="cmp-item-row">
                    <input className="cmp-input" value={it.name} onChange={(e) => rename(e.target.value)} aria-label={tr("merge.diffName")} />
                    <button type="button" className="cmp-btn" onClick={() => setItems((prev) => prev.filter((_, xi) => xi !== i))}>{tr("merge.remove")}</button>
                  </div>
                  <div className="cmp-chips">
                    <button type="button" className="cmp-chip" title={tpl1} onClick={() => rename(tpl1)}>{tpl1}</button>
                    <button type="button" className="cmp-chip" title={tpl2} onClick={() => rename(tpl2)}>{tpl2}</button>
                  </div>
                  <div className="cmp-res">
                    <span>{it.audioUrl ? tr("merge.audioOk", { file: it.audioUrl.split(/[\\/]/).pop() ?? "" }) : tr("merge.audioNone")}</span>
                    <span>{it.bgUrl ? tr("merge.bgOk", { file: it.bgUrl.split(/[\\/]/).pop() ?? "" }) : tr("merge.bgNone")}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="cmp-panel">
        <h3 className="cmp-title">{tr("merge.metaTitle")}</h3>
        <div className="cmp-form">
          <label className="cmp-label"><span>{tr("merge.packArtist")}</span><input className="cmp-input" value={artist} onChange={(e) => setArtist(e.target.value)} /></label>
          <label className="cmp-label"><span>{tr("merge.packTitle")}</span><input className="cmp-input" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <div className="cmp-form-row">
            <label className="cmp-label"><span>mapper</span><input className="cmp-input" value={creator} onChange={(e) => setCreator(e.target.value)} /></label>
            <label className="cmp-label"><span>tag</span><input className="cmp-input" value={tags} onChange={(e) => setTags(e.target.value)} /></label>
            <label className="cmp-label"><span>beatmapsetid</span><input className="cmp-input" inputMode="numeric" value={beatmapSetId} onChange={(e) => setBeatmapSetId(e.target.value.replace(/[^\d-]/g, ""))} /></label>
            <label className="cmp-label"><span>beatmapid</span><input className="cmp-input" value="0" disabled readOnly /></label>
          </div>
          {error && <span role="alert" className="cmp-error">{error}</span>}
          <button type="button" className="cmp-submit" disabled={busy || items.length === 0} onClick={() => { void submit(); }}>{busy ? tr("merge.working") : tr("merge.finish")}</button>
        </div>
      </section>
    </div>
  );
}
