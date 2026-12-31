import { chartSortMetrics } from "../../shared/chartSortMetrics";
import type { SongDiff, SongSet } from "./model";
import { translateApp, type AppMessageKey } from "../../app/i18n";
import { getAppLanguage } from "../../shared/language";

const tr = (key: AppMessageKey, params?: Record<string, string | number>): string => translateApp(getAppLanguage(), key, params);

/** 待解析的 .osu 文本；name 可带相对目录（用于展示与取文件名）。 */
export type OsuImportFile = { name: string; text: string; lastModified?: number };

export type ImportSkipReason = "not-osu" | "empty" | "unreadable" | "not-mania" | "unrecognized" | "too-large";
export type ImportSkipped = { file: string; reason: ImportSkipReason; detail: string };

/** 单份 .osu 文件解析出的难度信息与曲目级元数据。 */
export type ParsedOsu = {
  diff: SongDiff;
  title: string;
  artist: string;
  creator: string;
  /** 谱面里声明的音频文件名（仅作提示；纯 Web 导入不会加载它）。 */
  audioName: string | null;
  /** 谱面里声明的背景文件名（仅作提示；纯 Web 导入不会加载它）。 */
  backgroundName: string | null;
};

export type OsuParseResult =
  | { ok: true; data: ParsedOsu }
  | { ok: false; reason: "empty" | "not-mania" | "unrecognized"; detail: string };

/** 单个 .osu 文件的大小上限：超过它在浏览器里读取/解析已经没有意义（防误拖大文件）。 */
export const MAX_OSU_BYTES = 8 * 1024 * 1024;

/** 取路径最后一段（同时兼容 / 与 \\）。 */
export function baseName(path: string): string {
  const parts = String(path ?? "").split(/[\\/]+/).filter((p) => p.length > 0);
  return parts.length ? parts[parts.length - 1] : "";
}

function firstNumber(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * 解析一份带 BOM 的 osu!mania 谱面文本。
 * - 只接受 Mode=3（osu!mania）的谱面，其余返回 not-mania；
 * - audio / bg 固定为 null：纯 Web 只拿到 .osu 文本，无法读取同目录的音频与图片，
 *   不伪造 api/assets 之类可能 404 的地址（解析出的声明文件名放在 audioName/backgroundName 里仅供提示）；
 * - 键数取 Difficulty.CircleSize，缺失按 4；OD/HP 缺失按 0；BPM 取首个非继承 TimingPoint 的 60000/beatLength。
 */
export function parseOsuFile(fileName: string, rawText: string, lastModified?: number): OsuParseResult {
  const text = String(rawText ?? "").replace(/^\uFEFF/, "");
  if (text.trim().length === 0) return { ok: false, reason: "empty", detail: tr("importDetail.empty") };

  const values: Record<string, string> = {};
  let section = "";
  let hasGeneral = false;
  let hasMetadata = false;
  let bgName: string | null = null;
  let firstBeatLength: number | null = null;
  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.length === 0 || line.startsWith("//")) continue;
    const sec = /^\[([^\]]+)\]$/.exec(line);
    if (sec) {
      section = sec[1].trim().toLowerCase();
      if (section === "general") hasGeneral = true;
      if (section === "metadata") hasMetadata = true;
      continue;
    }
    if (section === "general" || section === "metadata" || section === "difficulty") {
      const idx = line.indexOf(":");
      if (idx <= 0) continue;
      const k = section + "." + line.slice(0, idx).trim().toLowerCase();
      if (!(k in values)) values[k] = line.slice(idx + 1).trim();
    } else if (section === "events") {
      if (bgName !== null) continue;
      // 0,0,"bg.jpg",0,0（旧写法）/ 0,Background,0,0,"bg.jpg"（新写法）
      const m = /^0\s*,\s*0\s*,\s*"([^"]+)"/.exec(line) || /^0\s*,\s*Background\s*,\s*0\s*,\s*(?:-?\d+\s*,\s*)?"([^"]+)"/i.exec(line);
      if (m) bgName = m[1];
    } else if (section === "timingpoints") {
      if (firstBeatLength !== null) continue;
      const cols = line.split(",");
      const beat = Number(cols[1]);
      const typeToken = cols.length > 6 ? cols[6].trim() : "";
      const uninherited = typeToken ? typeToken.charAt(0) === "1" : true;
      if (Number.isFinite(beat) && beat > 0 && uninherited) firstBeatLength = beat;
    }
  }
  if (!hasGeneral || !hasMetadata) return { ok: false, reason: "unrecognized", detail: tr("importDetail.unrecognized") };

  const mode = firstNumber(values["general.mode"] ?? "0") ?? 0;
  if (mode !== 3) return { ok: false, reason: "not-mania", detail: ("general.mode" in values) ? tr("importDetail.notManiaMode", { mode: values["general.mode"] }) : tr("importDetail.notManiaUndeclared") };

  const base = baseName(fileName);
  const fallbackName = base.replace(/\.osu$/i, "") || tr("importDetail.untitled");
  const title = values["metadata.title"]?.trim() || fallbackName;
  const artist = values["metadata.artist"]?.trim() || tr("importDetail.unknownArtist");
  const creator = values["metadata.creator"]?.trim() || tr("importDetail.unknownCreator");
  const version = values["metadata.version"]?.trim() || fallbackName;

  const cs = firstNumber(values["difficulty.circlesize"]);
  const keys = cs !== null && cs >= 1 && cs <= 18 ? Math.round(cs) : 4;
  const od = firstNumber(values["difficulty.overalldifficulty"]) ?? 0;
  const hp = firstNumber(values["difficulty.hpdrainrate"]) ?? 0;
  const previewRaw = firstNumber(values["general.previewtime"]);
  const previewTimeMs = previewRaw !== null && previewRaw > 0 ? Math.round(previewRaw) : 0;
  const bpm = firstBeatLength !== null ? Math.round((60000 / firstBeatLength) * 100) / 100 : null;

  const diff: SongDiff = {
    ...chartSortMetrics(text),
    file: base,
    name: version,
    keys,
    od,
    hp,
    bpm,
    previewTimeMs,
    audio: null,
    bg: null,
  };
  return {
    ok: true,
    data: {
      diff,
      title,
      artist,
      creator,
      audioName: values["general.audiofilename"]?.trim() || null,
      backgroundName: bgName,
    },
  };
}

/** 把任意文本变成可放进 folder 的短 slug（保留中文与字母数字，其余压成连字符）。 */
function slug(input: string): string {
  const s = input.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-").replace(/^-+|-+$/g, "");
  return s.slice(0, 48).replace(/-+$/g, "") || "song";
}

export type ImportContentWrite = { folder: string; file: string; text: string };
export type ImportSummary = {
  /** 本次导入（按 artist+title 聚合后）的曲目；folder 以 import- 开头。 */
  sets: SongSet[];
  /** 每个被接受的难度对应的 .osu 原文（folder + 最终文件名）。 */
  writes: ImportContentWrite[];
  /** 未纳入导入的文件及原因（非 .osu 文件不在其中，由调用方另行统计）。 */
  skipped: ImportSkipped[];
  /** 成功解析的难度文件数。 */
  diffCount: number;
};

/**
 * 把若干 .osu 文本聚合为 SongSet：相同 Artist+Title 的 .osu 合并为同一曲目的多个难度。
 * - 纯函数，不修改 existing；
 * - folder = "import-" + slug(artist) + "-" + slug(title)；若 existing 里已有同 folder 且
 *   艺术家/曲名完全相同（之前导入过）则复用并交给 mergeImportedSets 去重合并；
 *   否则追加 -2、-3… 直到不冲突；
 * - 同一曲目内出现同名 .osu 时，后者改名为 "原名 (2).osu"；
 * - 音频/封面/背景一律为 null（纯 Web 没有本地路径）；updated 取文件 lastModified 的最大值，缺失用 now。
 */
export function buildImportedSongSets(files: readonly OsuImportFile[], existing: readonly SongSet[] = [], now: number = Date.now()): ImportSummary {
  type Group = { folder: string; title: string; artist: string; creator: string; updated: number; diffs: SongDiff[]; fileKeys: Set<string> };
  const existingByFolder = new Map<string, SongSet>();
  for (const s of existing) existingByFolder.set(s.folder, s);
  const groups = new Map<string, Group>();
  const skipped: ImportSkipped[] = [];
  const writes: ImportContentWrite[] = [];
  let diffCount = 0;

  for (const f of files) {
    const path = String(f.name ?? "");
    const base = baseName(path);
    if (!/\.osu$/i.test(base)) {
      skipped.push({ file: path, reason: "not-osu", detail: tr("importDetail.notOsu") });
      continue;
    }
    const parsed = parseOsuFile(path, f.text, f.lastModified);
    if (!parsed.ok) {
      skipped.push({ file: path, reason: parsed.reason, detail: parsed.detail });
      continue;
    }
    const d = parsed.data;
    const key = (d.artist + "\u0000" + d.title).toLowerCase();
    let group = groups.get(key);
    if (!group) {
      const baseFolder = "import-" + slug(d.artist) + "-" + slug(d.title);
      // 先找之前由导入产生、且艺术家+曲名一致的 folder（可能带 -2 后缀）直接复用；
      // 找不到才从 baseFolder 开始找第一个没被占用的名字。
      let folder: string | null = null;
      const wantArtist = d.artist.toLowerCase();
      const wantTitle = d.title.toLowerCase();
      for (const taken of existingByFolder.values()) {
        if (taken.folder.startsWith("import-") && taken.artist.toLowerCase() === wantArtist && taken.title.toLowerCase() === wantTitle) { folder = taken.folder; break; }
      }
      if (folder === null) {
        folder = baseFolder;
        let n = 2;
        while (existingByFolder.has(folder)) { folder = baseFolder + "-" + n; n += 1; }
      }
      group = { folder, title: d.title, artist: d.artist, creator: d.creator, updated: 0, diffs: [], fileKeys: new Set<string>() };
      groups.set(key, group);
      existingByFolder.set(folder, { folder, title: d.title, artist: d.artist, creator: d.creator, cover: null, audio: null, updated: 0, diffs: [] });
    }
    let file = base;
    let k = 2;
    while (group.fileKeys.has(file.toLowerCase())) {
      file = base.replace(/\.osu$/i, "") + " (" + k + ").osu";
      k += 1;
    }
    group.fileKeys.add(file.toLowerCase());
    const last = f.lastModified !== undefined && Number.isFinite(f.lastModified) && f.lastModified > 0 ? f.lastModified : now;
    group.updated = Math.max(group.updated, last);
    group.diffs.push({ ...d.diff, file });
    writes.push({ folder: group.folder, file, text: f.text });
    diffCount += 1;
  }

  const sets: SongSet[] = [];
  for (const g of groups.values()) {
    sets.push({ folder: g.folder, title: g.title, artist: g.artist, creator: g.creator, cover: null, audio: null, updated: g.updated || now, diffs: g.diffs });
  }
  return { sets, writes, skipped, diffCount };
}

export type MergeImportResult = {
  sets: SongSet[];
  addedSets: number;
  addedDiffs: number;
  duplicateDiffs: number;
  /** 只含真正新增难度（去重后）的原文写入清单。 */
  writes: ImportContentWrite[];
};

/**
 * 把一次导入结果合并进已有的本地导入曲目（不可变）：
 * - folder 相同则并入 diffs；同 folder 内 file 名已存在视为重复难度，跳过并计数；
 * - 返回新数组，不修改 previous 或 incoming。
 */
export function mergeImportedSets(previous: readonly SongSet[], incoming: readonly SongSet[], contents: readonly ImportContentWrite[] = []): MergeImportResult {
  const contentMap = new Map<string, string>();
  // A17：macOS/Windows 文件系统大小写不敏感；导入去重与内容查找统一用小写键，避免同曲不同大小写重复。
  const joinKey = (folder: string, file: string) => (folder + "\u0000" + file).toLowerCase();
  for (const c of contents) contentMap.set(joinKey(c.folder, c.file), c.text);
  const sets: SongSet[] = previous.map((s) => ({ ...s, diffs: s.diffs.slice() }));
  const writes: ImportContentWrite[] = [];
  const byFolder = new Map<string, SongSet>();
  for (const s of sets) byFolder.set(s.folder.toLowerCase(), s);
  let addedSets = 0;
  let addedDiffs = 0;
  let duplicateDiffs = 0;
  for (const inc of incoming) {
    const target = byFolder.get(inc.folder.toLowerCase());
    if (!target) {
      const copy: SongSet = { ...inc, diffs: inc.diffs.slice() };
      sets.push(copy);
      byFolder.set(copy.folder.toLowerCase(), copy);
      addedSets += 1;
      addedDiffs += copy.diffs.length;
      for (const d of copy.diffs) { const text = contentMap.get(joinKey(copy.folder, d.file)); if (text !== undefined) writes.push({ folder: copy.folder, file: d.file, text }); }
      continue;
    }
    for (const d of inc.diffs) {
      if (target.diffs.some((x) => x.file.toLowerCase() === d.file.toLowerCase())) { duplicateDiffs += 1; continue; }
      target.diffs.push(d);
      addedDiffs += 1;
      const text = contentMap.get(joinKey(target.folder, d.file));
      if (text !== undefined) writes.push({ folder: target.folder, file: d.file, text });
    }
    if (inc.updated > target.updated) target.updated = inc.updated;
  }
  return { sets, addedSets, addedDiffs, duplicateDiffs, writes };
}
