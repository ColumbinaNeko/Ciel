/** 项目工作流动作：新建 / 合谱 / 格式转换 / 马拉松 / 格式导入导出。
 * 由 app 壳注入 setState 回调，自己只负责曲目数据的读写与本机持久化。 */
import { useCallback } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { Diff, SongSet } from "../../app/contracts/model";
import { media } from "../../media";
import { translateApp, useAppLanguage, type AppMessageKey } from "../../app/i18n";
import { assetUrl } from "../../app/capabilities";
import { parseOsuFile } from "../library/import";
import { setKey } from "../../app/setIdentity";
import { concatAudio, type AudioPart } from "./audioConcat";
import { parseOsuChart, parseSmCharts, parseQuaChart, parseMalodyChart, concatCharts, chartToOsuText } from "../../shared/convert";
import type { SimpleChart } from "../../shared/convert";
import type { MergedPackInput } from "./MergePackPanel";
import type { MarathonEntry, MarathonMeta } from "./MarathonPanel";
import { commitLocalProjects } from "./localProjects";

export type Notice = { kind: "ok" | "error" | "info"; text: string };

export type ProjectActionsDeps = {
  setLocalSets: Dispatch<SetStateAction<SongSet[]>>;
  /** 与 App 共享的最新本地项目列表；写入存储须在 React updater 之外完成。 */
  localSetsRef: { current: SongSet[] };
  setSelected: (value: { folder: string; diff?: Diff; key?: string } | null) => void;
  setMappingOpen: (value: boolean) => void;
  setScene: (value: "library" | "editor") => void;
  setNotice: (value: Notice | null) => void;
};

export function useProjectActions({ setLocalSets, localSetsRef, setSelected, setMappingOpen, setScene, setNotice }: ProjectActionsDeps) {
  const appLang = useAppLanguage();
  const tr = useCallback((key: AppMessageKey, params?: Record<string, string | number>) => translateApp(appLang, key, params), [appLang]);
  const addSet = async (set: SongSet, texts: string[]) => {
    // 新建/导入/合谱都是本地项目，来源固定为 local（不随曲库扫描结果写回原曲库）。
    const localSet: SongSet = { ...set, source: { kind: "local" } };
    const next = [localSet, ...localSetsRef.current];
    const writes = localSet.diffs.map(({file}, i) => ({folder:localSet.folder, file, text:texts[i]}));
    if (!await commitLocalProjects(next, writes)) {
      setNotice({kind:"error", text:tr("notice.importIndexFailed")});
      return false;
    }
    localSetsRef.current = next;
    setLocalSets(next);
    return true;
  };

  const handleNewProject = async (): Promise<void> => {
    // 新建项目从头开始，但必须先选一段音频；取消选择就什么都不创建。
    const audioFile = await new Promise<File | null>((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav,.flac,.m4a";
      input.addEventListener("change", () => resolve(input.files?.[0] ?? null));
      input.addEventListener("cancel", () => resolve(null));
      input.click();
    });
    if (!audioFile) return;
    let audioUrl: string;
    try {
      audioUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(audioFile);
      });
    } catch {
      setNotice({ kind: "error", text: tr("notice.audioReadFailed") });
      return;
    }
    const stamp = Date.now();
    const folder = "new-" + stamp;
    const file = "new.osu";
    const untitled = tr("project.untitled");
    const audioName = audioFile.name || "audio.mp3";
    const text = ["osu file format v14", "", "[General]", "AudioFilename: " + audioName, "PreviewTime: -1", "Mode: 3", "", "[Metadata]", "Title:" + untitled, "Artist:", "Creator:", "Version:Normal", "", "[Difficulty]", "HPDrainRate:8", "CircleSize:4", "OverallDifficulty:8", "", "[TimingPoints]", "0,500,4,1,0,100,1,0", "", "[HitObjects]", ""].join("\n");
    const blank: SongSet = { folder, title: untitled, artist: "", creator: "", cover: null, audio: audioUrl, updated: stamp, bpm: 120, diffs: [{ file, name: "Normal", keys: 4, od: 8, hp: 8, bpm: 120, previewTimeMs: -1, audio: audioUrl, bg: null }] };
    if (!await addSet(blank, [text])) return;
    setSelected({ folder, diff: blank.diffs[0], key: setKey(blank) });
    setMappingOpen(false);
    media.enterEditor();
    setScene("editor");
  };

  /** 合谱：把用户多选的 .osu 与同名音频/图片，按新的难度名复制进一套新的谱面集（谱包）。 */
  const handleCreateMergedPack = async (pack: MergedPackInput): Promise<boolean> => {
    if (!pack.entries.length) return false;
    const folder = "merge-" + Date.now();
    const diffs: Diff[] = [];
    const field = (text: string, key: string) => (text.match(new RegExp("^" + key + "\\s*:\\s*(.*)$", "m"))?.[1] ?? "").trim();
    for (const e of pack.entries) {
      const file = e.name + ".osu";
      const tp = e.text.match(/^\\[TimingPoints\\]\\s*\\n([^\\n]+)/m);
      const beat = tp ? Number(tp[1].split(",")[1]) : NaN;
      const bpm = beat > 0 ? Math.round((60000 / beat) * 100) / 100 : null;
      diffs.push({ file, name: e.name, keys: Math.round(Number(field(e.text, "CircleSize") || 4)), od: Number(field(e.text, "OverallDifficulty") || 0), hp: Number(field(e.text, "HPDrainRate") || 0), bpm, previewTimeMs: null, audio: e.audio?.dataUrl ?? null, bg: e.background?.dataUrl ?? null });
    }
    const first = pack.entries[0];
    const set: SongSet = { folder, title: pack.title, artist: pack.artist, creator: pack.creator, cover: first.background?.dataUrl ?? null, audio: first.audio?.dataUrl ?? null, updated: Date.now(), bpm: diffs[0]?.bpm ?? null, diffs };
    if (!await addSet(set, pack.entries.map(e => e.text))) return false;
    setSelected({ folder, diff: diffs[0], key: setKey(set) });
    setMappingOpen(false);
    setScene("library");
    return true;
  };

  const handleConcatMarathon = async (entries: MarathonEntry[], gapMs: number, meta: MarathonMeta): Promise<void> => {
    try {
      const parts: SimpleChart[] = [];
      const durations: number[] = [];
      const audioParts: AudioPart[] = [];
      let cover: string | null = null;
      for (const source of entries) {
        const chart = parseOsuChart(source.text);
        let durationMs = 0;
        for (const n of chart.notes) durationMs = Math.max(durationMs, n.end ?? n.start);
        const url = source.audioUrl ? assetUrl(source.audioUrl) : null;
        if (url) {
          try {
            durationMs = await new Promise<number>((resolve) => {
              const probe = new Audio(); const timer = setTimeout(() => resolve(durationMs), 4000);
              probe.preload = "metadata";
              probe.onloadedmetadata = () => { clearTimeout(timer); resolve(Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration * 1000 : durationMs); };
              probe.onerror = () => { clearTimeout(timer); resolve(durationMs); };
              probe.src = url;
            });
          } catch { /* keep note-span duration */ }
        }
        if (!cover && source.coverUrl) cover = source.coverUrl;
        parts.push(chart); durations.push(durationMs); audioParts.push({ url, durationMs });
      }
      if (parts.length < 2) throw new Error(tr("error.marathonMinSets"));
      const merged = concatCharts(parts, Number.isFinite(gapMs) ? gapMs : 1500, durations);
      let mergedAudio: string | null = null;
      try { mergedAudio = await concatAudio(audioParts, Number.isFinite(gapMs) ? gapMs : 1500); } catch { mergedAudio = null; }
      const outName = meta.diffName.trim() || "Marathon";
      const outTitle = meta.title.trim() || merged.title;
      const outArtist = meta.artist.trim() || "Various Artists";
      const outCreator = meta.creator.trim();
      const outTags = meta.tags.trim();
      const setText = (text: string, key: string, value: string) => {
        const re = new RegExp("^" + key + "\\s*:.*$", "m");
        if (re.test(text)) return text.replace(re, key + ":" + value);
        const sec = text.match(/\[Metadata\][\s\S]*?(?=\n\[)/);
        if (sec) { const body = sec[0].replace(/\s+$/, ""); return text.replace(sec[0], body + "\n" + key + ":" + value); }
        return text;
      };
      let outText = chartToOsuText(merged);
      outText = setText(outText, "Version", outName);
      outText = setText(outText, "Title", outTitle);
      outText = setText(outText, "Artist", outArtist);
      outText = setText(outText, "Creator", outCreator);
      outText = setText(outText, "Tags", outTags);
      outText = setText(outText, "BeatmapSetID", meta.beatmapSetId.trim() || "-1");
      outText = setText(outText, "BeatmapID", "0");
      if (mergedAudio) outText = setText(outText, "AudioFilename", "audio.mp3");
      const folder = "marathon-" + Date.now(); const file = "marathon.osu";
      const set: SongSet = { folder, title: outTitle, artist: outArtist, creator: outCreator, cover, audio: mergedAudio, updated: Date.now(), bpm: merged.bpm, diffs: [{ file, name: outName, keys: merged.keys, od: 8, hp: 8, bpm: merged.bpm, previewTimeMs: -1, audio: mergedAudio, bg: cover }] };
      if (!await addSet(set, [outText])) return;
      setSelected({ folder, diff: set.diffs[0], key: setKey(set) }); setMappingOpen(false); media.enterEditor(); setScene("editor");
      setNotice({ kind: "ok", text: mergedAudio ? tr("notice.marathonOkAudio", { count: parts.length }) : tr("notice.marathonOkChartsOnly", { count: parts.length }) });
    } catch (e) { setNotice({ kind: "error", text: tr("notice.marathonFailed", { msg: e instanceof Error ? e.message : String(e) }) }); }
  };

  const handleImportFormat = async (file: File): Promise<void> => {
    try {
      const ext = file.name.toLowerCase().split(".").pop() ?? "";
      const field = (text: string, key: string) => (text.match(new RegExp("^" + key + "\\s*:\\s*(.*)$", "m"))?.[1] ?? "").trim();
      const baseNameOf = (name: string) => (name || "").split(/[\\/]/).pop()?.toLowerCase() ?? "";
      type ImportItem = { text: string; name: string; keys: number; od: number; hp: number; bpm: number | null; title: string; artist: string; creator: string; audioUrl: string | null; bgUrl: string | null };
      const openImport = (folder: string, items: ImportItem[], cover: string | null): SongSet => {
        const diffs: Diff[] = items.map((it, i) => ({
          file: "diff-" + i + ".osu", name: it.name, keys: it.keys, od: it.od, hp: it.hp, bpm: it.bpm,
          previewTimeMs: -1, audio: it.audioUrl, bg: it.bgUrl,
        }));
        const first = items[0];
        return { folder, title: first.title, artist: first.artist, creator: first.creator, cover: cover ?? diffs.find((d) => d.bg)?.bg ?? null, audio: diffs.find((d) => d.audio)?.audio ?? null, updated: Date.now(), bpm: first.bpm, diffs };
      };
      // 项目级 StepMania：一个 .sm 里多个 #NOTES 难度。
      if (ext === "sm") {
        const text = await file.text();
        const charts = parseSmCharts(text).filter((c) => c.notes.length > 0 || c.title);
        if (!charts.length) throw new Error(tr("error.noNotes"));
        const folder = "importsm-" + Date.now();
        const items: ImportItem[] = charts.map((c) => ({ text: chartToOsuText(c), name: c.version || "Imported", keys: c.keys, od: 8, hp: 8, bpm: c.bpm ?? null, title: c.title, artist: c.artist, creator: c.creator, audioUrl: null, bgUrl: null }));
        const set = openImport(folder, items, null);
        if (!await addSet(set, items.map((i) => i.text))) return;
        setSelected({ folder, diff: set.diffs[0], key: setKey(set) }); setMappingOpen(false); media.enterEditor(); setScene("editor");
        setNotice({ kind: "ok", text: tr("notice.importOszOk", { file: file.name, count: charts.length }) });
        return;
      }
      // 项目级压缩包：.osz（osu! 谱面集）、.mcz（Malody 谱包）、.qp（Quaver 谱包）、.zip（内含多难度谱面/其他格式）。
      if (!["osz", "mcz", "qp", "zip"].includes(ext)) throw new Error(tr("error.unsupportedFormat", { ext }));
      const { default: JSZip } = await import("jszip");
      const zip = await JSZip.loadAsync(await file.arrayBuffer());
      const allFiles = Object.values(zip.files).filter((f) => !f.dir && !f.name.startsWith("__MACOSX") && !(f.name.split("/").pop() ?? "").startsWith("."));
      const byPath = new Map<string, (typeof allFiles)[number]>();
      const byBaseCount = new Map<string, { entry: (typeof allFiles)[number]; count: number }>();
      for (const f of allFiles) {
        byPath.set(f.name.toLowerCase(), f);
        const b = baseNameOf(f.name);
        const prevBase = byBaseCount.get(b);
        byBaseCount.set(b, { entry: f, count: (prevBase?.count ?? 0) + 1 });
      }
      // 仅在全局唯一时才按基名回退，避免不同目录同名资源错配。
      const uniqueByBase = (base: string) => { const hit = byBaseCount.get(base); return hit && hit.count === 1 ? hit.entry : undefined; };
      const chartEntries = allFiles.filter((f) => /\.(osu|mc|qua|yaml|yml)$/i.test(f.name));
      if (!chartEntries.length) throw new Error(tr("error.oszNoOsu"));
      const folder = "import-" + Date.now();
      const dataUrlOf = async (f: (typeof allFiles)[number]): Promise<string | null> => {
        try {
          const e = (f.name.split(".").pop() ?? "").toLowerCase();
          const mime = /^(jpe?g|png|gif|webp|bmp)$/.test(e) ? "image/" + (e === "jpg" ? "jpeg" : e) : /^(mp3|ogg|wav|flac|m4a)$/.test(e) ? "audio/" + (e === "ogg" ? "ogg" : e === "wav" ? "wav" : e === "mp3" ? "mpeg" : e) : "application/octet-stream";
          return "data:" + mime + ";base64," + await f.async("base64");
        } catch { return null; }
      };
      const audioFiles = allFiles.filter((f) => /\.(mp3|ogg|wav|flac|m4a)$/i.test(f.name));
      const imageFiles = allFiles.filter((f) => /\.(jpe?g|png|gif|webp|bmp)$/i.test(f.name));
      const uniqueAudio = audioFiles.length === 1 ? audioFiles[0] : undefined;
      const uniqueImage = imageFiles.length === 1 ? imageFiles[0] : undefined;
      const assetCache = new Map<string, string | null>();
      const readAsset = async (name: string, chartEntryName: string, kind: "audio" | "image"): Promise<string | null> => {
        const clean = name.replace(/\\/g, "/").replace(/^\.\//, "").trim();
        const dir = chartEntryName.includes("/") ? chartEntryName.slice(0, chartEntryName.lastIndexOf("/") + 1) : "";
        let entry: (typeof allFiles)[number] | undefined;
        if (clean !== "") {
          const rel = clean.startsWith("/") ? clean.slice(1).toLowerCase() : (dir + clean).toLowerCase();
          entry = byPath.get(rel) ?? uniqueByBase(baseNameOf(clean));
        }
        if (!entry) entry = kind === "audio" ? uniqueAudio : uniqueImage;
        if (!entry) return null;
        const key = entry.name;
        if (assetCache.has(key)) return assetCache.get(key) ?? null;
        const url = await dataUrlOf(entry);
        assetCache.set(key, url);
        return url;
      };
      const items: ImportItem[] = [];
      for (const entry of chartEntries) {
        const lower = entry.name.toLowerCase();
        try {
          const rawText = await entry.async("string");
          if (lower.endsWith(".osu")) {
            // 原生 .osu 按 import.ts 的校验解析（仅接受 mania；非 mania/未声明模式跳过），谱面文本原样保留，不简化重建。
            const parsed = parseOsuFile(entry.name, rawText);
            if (!parsed.ok) continue;
            const d = parsed.data;
            const audioUrl = await readAsset(d.audioName ?? "", entry.name, "audio");
            const bgUrl = await readAsset(d.backgroundName ?? "", entry.name, "image");
            items.push({ text: rawText, name: d.diff.name, keys: d.diff.keys, od: d.diff.od, hp: d.diff.hp, bpm: d.diff.bpm ?? null, title: d.title, artist: d.artist, creator: d.creator, audioUrl, bgUrl });
            continue;
          }
          let chart: SimpleChart | null = null; let audioName = ""; let bgName = "";
          if (lower.endsWith(".mc")) {
            chart = parseMalodyChart(rawText);
            try { const doc = JSON.parse(rawText) as { meta?: { background?: string; song?: { audio?: string; background?: string } } }; bgName = doc.meta?.song?.background ?? doc.meta?.background ?? ""; audioName = doc.meta?.song?.audio ?? ""; } catch { /* ignore */ }
          } else if (lower.endsWith(".qua")) {
            chart = parseQuaChart(rawText);
            audioName = field(rawText, "AudioFile");
            bgName = rawText.match(/^BackgroundFile\s*:\s*(.+)$/m)?.[1]?.trim() ?? "";
          } else {
            chart = null;
          }
          if (!chart || !chart.notes.length) continue;
          const audioUrl = await readAsset(audioName, entry.name, "audio");
          const bgUrl = await readAsset(bgName, entry.name, "image");
          items.push({ text: chartToOsuText(chart), name: chart.version || "Imported", keys: chart.keys, od: 8, hp: 8, bpm: chart.bpm ?? null, title: chart.title, artist: chart.artist, creator: chart.creator, audioUrl, bgUrl });
        } catch { /* skip malformed chart */ }
      }
      if (!items.length) throw new Error(tr("error.oszNoMania"));
      const set = openImport(folder, items, items.map((it) => it.bgUrl).find(Boolean) ?? null);
      if (!await addSet(set, items.map((it) => it.text))) return;
      setSelected({ folder, diff: set.diffs[0], key: setKey(set) }); setMappingOpen(false); media.enterEditor(); setScene("editor");
      setNotice({ kind: "ok", text: tr("notice.importOszOk", { file: file.name, count: items.length }) });
    } catch (e) { setNotice({ kind: "error", text: tr("notice.importFailed", { msg: e instanceof Error ? e.message : String(e) }) }); }
  };
  return { handleNewProject, handleCreateMergedPack, handleConcatMarathon, handleImportFormat };
}
