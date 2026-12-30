/** 编辑器写回：只重写 .osu 的 [HitObjects]（以及可选的新难度名/变速时间轴），其余内容原样保留。
 * 纯浏览器实现：导出用 Blob + <a download>，不依赖任何桌面/服务端写盘接口。 */
import type { ManiaNote } from "./types";
import { parseOsu } from "./osu";
import { t } from "./i18n/core";

function clampInt(value: number, min: number, max: number, fallback: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

/** 一条 mania 音符对应的 .osu 行（x 按列中心映射到 0..512，长条带尾时间）。 */
export function maniaHitObjectLine(note: ManiaNote, keyCount: number): string {
  const keys = Math.max(1, Math.round(Number.isFinite(keyCount) ? keyCount : 1));
  const column = clampInt(note.column, 0, keys - 1, 0);
  const x = Math.min(511, Math.max(0, Math.floor(((column + 0.5) * 512) / keys)));
  const start = Math.round(Number.isFinite(note.startTime) ? note.startTime : 0);
  const end = note.endTime !== undefined && Number.isFinite(note.endTime) ? Math.round(note.endTime) : null;
  const isHold = end !== null && end > start;
  const hitsound = clampInt(note.hitSound ?? 0, 0, 2 ** 31 - 1, 0);
  const normalSet = clampInt(note.sampleSet ?? 0, 0, 3, 0);
  const additionSet = clampInt(note.additionSet ?? 0, 0, 3, 0);
  const sampleIndex = clampInt(note.sampleIndex ?? 0, 0, 2 ** 31 - 1, 0);
  const sampleVolume = clampInt(note.sampleVolume ?? 0, 0, 100, 0);
  const sampleFile = (note.sampleFile ?? "").replace(/[\r\n,]/g, "");
  const sample = [normalSet, additionSet, sampleIndex, sampleVolume, sampleFile].join(":");
  if (isHold) return [x, 192, start, 128, hitsound, end + ":" + sample].join(",");
  return [x, 192, start, 1, hitsound, sample].join(",");
}

type SectionRange = { header: number; bodyStart: number; bodyEnd: number };

function findSection(lines: string[], name: string): SectionRange | null {
  const want = name.toLowerCase();
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i].match(/^\s*\[([^\]]+)\]\s*$/);
    if (!head || head[1].trim().toLowerCase() !== want) continue;
    let end = lines.length;
    for (let j = i + 1; j < lines.length; j++) {
      if (/^\s*\[[^\]]+\]\s*$/.test(lines[j])) { end = j; break; }
    }
    return { header: i, bodyStart: i + 1, bodyEnd: end };
  }
  return null;
}

/** 替换指定段的正文，保留段前的注释行与正文末尾的空行。 */
function replaceSectionBody(sourceText: string, eol: string, name: string, newBody: string[], options: { keepComments?: boolean } = {}): { text: string; lines: string[] } {
  const lines = sourceText.split(/\r?\n/);
  const range = findSection(lines, name);
  if (!range) {
    const head: string[] = [];
    if (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop();
    head.push(...lines);
    if (head.length > 0 && head[head.length - 1].trim() !== "") head.push("");
    head.push("[" + name + "]", ...newBody, "");
    return { lines: head, text: head.join(eol) };
  }
  const body = lines.slice(range.bodyStart, range.bodyEnd);
  const trailing: string[] = [];
  while (body.length > 0 && body[body.length - 1].trim() === "") trailing.push(body.pop() as string);
  const comments = options.keepComments
    ? body.filter((line) => /^\s*\/\//.test(line))
    : [];
  const next = [
    ...lines.slice(0, range.bodyStart),
    ...comments,
    ...newBody,
    ...trailing,
    ...lines.slice(range.bodyEnd),
  ];
  return { lines: next, text: next.join(eol) };
}

function sortForWrite(notes: readonly ManiaNote[]): ManiaNote[] {
  return [...notes].sort(
    (a, b) =>
      a.startTime - b.startTime ||
      a.column - b.column ||
      (a.endTime ?? a.startTime) - (b.endTime ?? b.startTime) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/**
 * 把编辑后的音符写回 .osu 文本：
 * - 除 [HitObjects] 的 mania 行（和显式传入的新 Version）外，头部/timing/events 原样保留；
 * - 换行符沿用原文件（CRLF/LF）；
 * - 输出按时间排序，时间为整数毫秒；无效长条退化成普通音符。
 */
export type SerializeMeta = {
  title?: string; titleUnicode?: string; artist?: string; artistUnicode?: string; creator?: string;
  source?: string; tags?: string; beatmapId?: string; beatmapSetId?: string;
  overallDifficulty?: number; hpDrainRate?: number; keyCount?: number;
};

function writeKeys(working: string, eol: string, sectionName: string, entries: readonly [string, string | undefined][]): string {
  const lines = working.split(/\r?\n/);
  const section = findSection(lines, sectionName);
  if (!section) return working;
  const missing: string[] = [];
  for (const [key, value] of entries) {
    if (value === undefined) continue;
    let done = false;
    for (let i = section.bodyStart; i < section.bodyEnd; i++) {
      if (new RegExp("^\\s*" + key + "\\s*:", "i").test(lines[i])) {
        const indent = lines[i].match(/^\s*/)?.[0] ?? "";
        lines[i] = indent + key + ":" + value; done = true; break;
      }
    }
    if (!done) missing.push(key + ":" + value);
  }
  if (missing.length) lines.splice(section.bodyEnd, 0, ...missing);
  return lines.join(eol);
}

export type SerializeTimingPoint = {
  time: number; uninherited: boolean; bpm: number; sv: number; meter: number;
  sampleSet?: number; sampleIndex?: number; volume?: number; kiai?: boolean;
  /** effects bit3（taiko/mania 省略第一小节线）。 */
  omitFirstBarline?: boolean;
  effects?: number; rawTokens?: string[];
};

function formatBeatLength(n: number): string {
  // 12 位小数够还原常见 6 位 BPM（例：226 → 265.486725663717）；旧的 8 位会把重算行截断成 265.48672566。
  return String(Number(n.toFixed(12)));
}

export function serializeOsuText(
  sourceText: string,
  notes: readonly ManiaNote[],
  keyCount: number,
  options: { version?: string; previewTimeMs?: number; timingPoints?: readonly SerializeTimingPoint[]; meta?: SerializeMeta } = {},
): string {
  const eol = sourceText.includes("\r\n") ? "\r\n" : "\n";
  let working = sourceText;
  if (working === "") {
    working = ["osu file format v14", "", "[General]", "Mode: 3", "", "[Metadata]", "Version:" + (options.version ?? "Ciel edit"), "", "[Difficulty]", "CircleSize:" + keyCount, "", "[HitObjects]", ""].join(eol);
  }
  if (options.version !== undefined) {
    const lines = working.split(/\r?\n/);
    const meta = findSection(lines, "Metadata");
    if (meta) {
      let done = false;
      for (let i = meta.bodyStart; i < meta.bodyEnd; i++) {
        if (/^\s*Version\s*:/i.test(lines[i])) {
          const lead = lines[i].match(/^\s*/)?.[0] ?? "";
          lines[i] = lead + "Version:" + options.version;
          done = true;
          break;
        }
      }
      if (!done) lines.splice(meta.bodyEnd, 0, "Version:" + options.version);
      working = lines.join(eol);
    }
  }
  if (options.previewTimeMs !== undefined) {
    const preview = Math.round(Math.max(-1, options.previewTimeMs));
    const lines = working.split(/\r?\n/);
    const section = findSection(lines, "General");
    if (section) {
      let replaced = false;
      for (let i = section.bodyStart; i < section.bodyEnd; i++) {
        if (/^\s*PreviewTime\s*:/i.test(lines[i])) { lines[i] = "PreviewTime:" + preview; replaced = true; break; }
      }
      if (!replaced) lines.splice(section.bodyEnd, 0, "PreviewTime:" + preview);
      working = lines.join(eol);
    }
  }
  if (options.meta) {
    const m = options.meta;
    const num = (v: number | undefined) => (v === undefined || !Number.isFinite(v) ? undefined : String(Math.round(v * 1000) / 1000));
    working = writeKeys(working, eol, "Metadata", [["Title", m.title], ["TitleUnicode", m.titleUnicode], ["Artist", m.artist], ["ArtistUnicode", m.artistUnicode], ["Creator", m.creator], ["Source", m.source], ["Tags", m.tags], ["BeatmapID", m.beatmapId], ["BeatmapSetID", m.beatmapSetId]]);
    working = writeKeys(working, eol, "Difficulty", [["OverallDifficulty", num(m.overallDifficulty)], ["HPDrainRate", num(m.hpDrainRate)], ["CircleSize", String(Math.round(keyCount))]]);
  }
  if (options.timingPoints !== undefined) {
    const sorted = [...options.timingPoints].sort((a, b) => a.time - b.time);
    const timingLines = sorted.filter((p) => Number.isFinite(p.time) && (p.uninherited ? p.bpm > 0 : p.sv > 0)).map((p) => {
      const beat = p.uninherited ? 60000 / p.bpm : -100 / p.sv;
      const timeToken = Number.isInteger(p.time) ? String(p.time) : String(Number(p.time.toFixed(6)));
      const raw = p.rawTokens;
      const meter = Math.max(1, Math.round(p.meter));
      const sampleSet = Math.round(p.sampleSet ?? 1);
      const sampleIndex = Math.round(p.sampleIndex ?? 0);
      const volume = Math.max(0, Math.round(p.volume ?? 100));
      const effectsRaw = typeof p.effects === "number" ? p.effects : 0;
      // effects bit0=Kiai，bit3=omit first barline；其余未知位保持。未提供 omitFirstBarline 时沿用 effects 原 bit3。
      const omitBit = p.omitFirstBarline === undefined ? (effectsRaw & 8) : (p.omitFirstBarline ? 8 : 0);
      const fx = ((effectsRaw & ~9) | (p.kiai ? 1 : 0) | omitBit) >>> 0;
      // 只有时间、beatLength、meter、采样、音量与 effects（含 Kiai/omit 位）全部未变才沿用原始行；
      // 任何一项被编辑都必须重拼该行，否则 rawTokens 会吞掉 volume/meter/sampleSet/sampleIndex/omit 修改。
      if (raw && raw.length >= 8) {
        const rawTime = Number(raw[0]);
        const rawBeat = Number(raw[1]);
        const rawMeter = Number(raw[2]);
        const rawSampleSet = String(raw[3] ?? "").trim() === "" ? 1 : Number(raw[3]);
        const rawSampleIndex = String(raw[4] ?? "").trim() === "" ? 0 : Number(raw[4]);
        const rawVolume = String(raw[5] ?? "").trim() === "" ? 100 : Number(raw[5]);
        const rawUninherited = String(raw[6] ?? "").trim().charAt(0) === "1";
        const rawFx = Math.round(Number(raw[7] ?? 0)) || 0;
        const same =
          rawTime === p.time &&
          Number.isFinite(rawBeat) && Math.abs(rawBeat - beat) <= Math.abs(beat) * 1e-9 &&
          Number.isFinite(rawMeter) && Math.max(1, Math.round(rawMeter)) === meter &&
          Number.isFinite(rawSampleSet) && Math.round(rawSampleSet) === sampleSet &&
          Number.isFinite(rawSampleIndex) && Math.round(rawSampleIndex) === sampleIndex &&
          Number.isFinite(rawVolume) && Math.max(0, Math.round(rawVolume)) === volume &&
          rawUninherited === p.uninherited &&
          rawFx === fx;
        if (same) return raw.join(",");
      }
      return [timeToken, formatBeatLength(beat), meter, sampleSet, sampleIndex, volume, p.uninherited ? 1 : 0, fx].join(",");
    });
    working = replaceSectionBody(working, eol, "TimingPoints", timingLines, { keepComments: true }).text;
  }

  const hitLines = sortForWrite(notes)
    .filter((note) => Number.isFinite(note.startTime))
    .map((note) => maniaHitObjectLine(note, keyCount));
  return replaceSectionBody(working, eol, "HitObjects", hitLines, { keepComments: true }).text.replace(/\r?\n/g, eol);
}

/** 把设计页选的背景视频写成 [Events] 的 Video 事件（替换旧 Video 行；没有 [Events] 就在 [TimingPoints] 前创建）。 */
export function writeVideoEvent(source: string, name: string, offsetMs: number): string {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const safeName = name.replace(/["\r\n]/g, "");
  // 视频偏移允许为负数（相对音频起点提前），不再归零。
  const event = "Video," + Math.round(offsetMs) + ',"' + safeName + '"';
  const lines = removeVideoEvents(source).split(eol);
  const range = findSection(lines, "Events");
  if (range) {
    lines.splice(range.bodyStart, 0, event);
    return lines.join(eol);
  }
  const timing = lines.findIndex((line) => /^\s*\[TimingPoints\]\s*$/i.test(line));
  if (timing >= 0) lines.splice(timing, 0, "[Events]", event, "");
  else lines.push("", "[Events]", event);
  return lines.join(eol);
}

/** 移除 [Events] 中所有 Video 事件（设计页点“移除”时使用，不留下指向已移除视频的悬空引用）。 */
export function removeVideoEvents(source: string): string {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(eol);
  const range = findSection(lines, "Events");
  if (!range) return source;
  return lines.filter((line, i) => i < range.bodyStart || i >= range.bodyEnd || !/^\s*(?:Video|1)\s*,/i.test(line)).join(eol);
}

/** 移除 [Events] 中所有背景图片事件（设计页点“移除”时使用；区别于“还原”回上一次保存/原谱资源）。 */
export function removeBackgroundEvents(source: string): string {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  return source.split(/\r?\n/).filter((line) =>
    !/^\s*0\s*,\s*0\s*,\s*"[^"]*"/.test(line) && !/^\s*0\s*,\s*Background\s*,\s*0\s*,/i.test(line)).join(eol);
}

/** 把 [TimingPoints] 按倍率重算成新难度的时间轴（红线改 BPM，绿线 SV 保持不变）。 */
function scaleTimingPoints(sourceText: string, eol: string, rate: number): string {
  const lines = sourceText.split(/\r?\n/);
  const range = findSection(lines, "TimingPoints");
  if (!range) return sourceText;
  for (let i = range.bodyStart; i < range.bodyEnd; i++) {
    const raw = lines[i];
    const line = raw.trim();
    if (line === "" || line.startsWith("//")) continue;
    const cols = raw.split(",");
    if (cols.length < 2) continue;
    const time = Number(cols[0]);
    const beatLength = Number(cols[1]);
    if (!Number.isFinite(time) || !Number.isFinite(beatLength)) continue;
    cols[0] = String(Math.round(time / rate));
    const uninherited = cols.length > 6 ? cols[6].trim() !== "0" : true;
    if (uninherited && beatLength > 0) {
      cols[1] = String(Number((beatLength / rate).toPrecision(15)));
    }
    lines[i] = cols.join(",");
  }
  return lines.join(eol);
}

/** 给内存里的新难度生成一个不冲突的名字后缀。 */
export function rateDifficultyName(baseName: string, rate: number, existing: readonly string[] = []): string {
  const trimmed = baseName.trim() || t("status.unnamed");
  const core = trimmed.replace(/\s+\d+(?:\.\d+)?x(?:\s*\(\d+\))?$/i, "");
  const base = core + " " + rate.toFixed(2) + "x";
  if (!existing.includes(base)) return base;
  let n = 2;
  while (existing.includes(base + " (" + n + ")")) n += 1;
  return base + " (" + n + ")";
}

/** Rate 难度：同步缩放 [Events] 里的休息段/视频/Sample 时间、动画帧延迟、Sprite 命令时间与 [Editor] 的 Bookmarks（毫秒时间戳）。
 *  4/5/6 数字别名（Sprite/Sample/Animation）与命名形式都处理；T 触发 / L 循环块内的命令时间是相对块起点的，不再缩放。 */
export function scaleRateEventsAndBookmarks(sourceText: string, eol: string, rate: number): string {
  const safe = Number.isFinite(rate) && rate > 0 ? rate : 1;
  const lines = sourceText.split(/\r?\n/);
  let section = "";
  let blockDepth = 0; // 当前 T 触发 / L 循环块所在的缩进宽度；更深缩进的命令时间为相对时间。
  const scaled = (raw: string): string => {
    const n = Number(raw);
    return raw.trim() !== "" && Number.isFinite(n) ? String(Math.round(n / safe)) : raw;
  };
  for (let i = 0; i < lines.length; i++) {
    const sec = lines[i].match(/^\s*\[([^\]]+)\]\s*$/);
    if (sec) { section = sec[1].trim().toLowerCase(); blockDepth = 0; continue; }
    if (section === "editor") {
      lines[i] = lines[i].replace(/^(\s*Bookmarks\s*:\s*)(.*)$/i, (_m, lead: string, list: string) => lead + list.split(",").map((v) => {
        const n = Number(v.trim());
        return Number.isFinite(n) && v.trim() !== "" ? String(Math.round(n / safe)) : v.trim();
      }).join(","));
      continue;
    }
    if (section !== "events") continue;
    const line = lines[i];
    const leadMatch = line.match(/^[\t _]*/);
    const lead = leadMatch ? leadMatch[0] : "";
    const body = line.slice(lead.length);
    if (body.trim() === "" || body.trim().startsWith("//")) continue;
    const cols = body.split(",");
    if (lead.length === 0) {
      blockDepth = 0;
      const type = (cols[0] ?? "").trim().toLowerCase();
      if (type === "2" && cols.length >= 3) {
        cols[1] = scaled(cols[1]);
        cols[2] = scaled(cols[2]);
        lines[i] = cols.join(",");
      } else if ((type === "1" || type === "video") && cols.length >= 2) {
        cols[1] = scaled(cols[1]);
        lines[i] = cols.join(",");
      } else if ((type === "5" || type === "sample") && cols.length >= 2) {
        // Sample / 5：Sample,time,layer,"file",volume
        cols[1] = scaled(cols[1]);
        lines[i] = cols.join(",");
      } else if ((type === "6" || type === "animation") && cols.length >= 8) {
        // Animation / 6：...,FrameCount,FrameDelay,LoopType —— 帧延迟是动画内部时间，同步压缩。
        cols[7] = scaled(cols[7]);
        lines[i] = cols.join(",");
      }
      continue;
    }
    // 缩进的命令时间：仅缩放绝对时间命令；块内更深的命令（触发/循环内）保持相对时间。
    if (lead.length <= blockDepth) blockDepth = 0;
    const cmd = (cols[0] ?? "").trim().toUpperCase();
    if (cmd === "T") {
      // T,easing,start（触发块起点）
      if (cols.length >= 3) cols[2] = scaled(cols[2]);
      blockDepth = lead.length;
      lines[i] = lead + cols.join(",");
      continue;
    }
    if (cmd === "L") {
      // L,easing,start,repeat（循环起点缩放，重复次数不变）
      if (cols.length >= 3) cols[2] = scaled(cols[2]);
      blockDepth = lead.length;
      lines[i] = lead + cols.join(",");
      continue;
    }
    if (blockDepth > 0 && lead.length > blockDepth) continue;
    if (cols.length >= 3) cols[2] = scaled(cols[2]);
    if (cols.length >= 4) cols[3] = scaled(cols[3]);
    lines[i] = lead + cols.join(",");
  }
  return lines.join(eol);
}

/**
 * Rate「创建新难度」的内存实现：
 * 音符开始/结束时间与红线时间除以倍率（BPM 乘倍率），绿线 SV 不变，Version 重命名、BeatmapID 归零。
 * 不生成新的音频文件；返回的是完整 .osu 文本，可直接解析/编辑/下载。
 */
export function createRateOsuText(
  sourceText: string,
  notes: readonly ManiaNote[],
  keyCount: number,
  rate: number,
  newVersion: string,
): string {
  const safeRate = Number.isFinite(rate) ? Math.min(2, Math.max(0.5, rate)) : 1;
  const eol = sourceText.includes("\r\n") ? "\r\n" : "\n";
  const scaled: ManiaNote[] = notes.map((note) => ({
    ...note,
    startTime: Math.round(note.startTime / safeRate),
    endTime: note.endTime === undefined ? undefined : Math.round(note.endTime / safeRate),
  }));
  let text = scaleTimingPoints(sourceText, eol, safeRate);
  text = scaleRateEventsAndBookmarks(text, eol, safeRate);
  // 新难度不复用被复制难度的在线 BeatmapID；BeatmapSetID 保留。
  const lines = text.split(/\r?\n/);
  const meta = findSection(lines, "Metadata");
  if (meta) {
    for (let i = meta.bodyStart; i < meta.bodyEnd; i++) {
      if (/^\s*BeatmapID\s*:/i.test(lines[i])) {
        lines[i] = lines[i].replace(/^(\s*BeatmapID\s*:\s*).*$/i, (_match, lead: string) => lead + "0");
      }
    }
    text = lines.join(eol);
  }
  // PreviewTime 是绝对毫秒时间戳：正数按同一倍率缩放；-1/0 保持原样。
  {
    const glines = text.split(/\r?\n/);
    const general = findSection(glines, "General");
    if (general) {
      for (let i = general.bodyStart; i < general.bodyEnd; i++) {
        glines[i] = glines[i].replace(/^(\s*PreviewTime\s*:\s*)(-?[\d.]+)/i, (_m, lead: string, val: string) => {
          const n = Number(val);
          return Number.isFinite(n) && n > 0 ? lead + Math.round(n / safeRate) : lead + val;
        });
      }
      text = glines.join(eol);
    }
  }
  return serializeOsuText(text, scaled, keyCount, { version: newVersion });
}

/** 去掉 Windows/Unix 文件名里的非法字符。 */
export function safeOsuFileName(name: string): string {
  const base = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/\s+/g, " ").trim().replace(/[. ]+$/g, "");
  const withExt = /\.osu$/i.test(base) ? base : base + ".osu";
  return withExt === ".osu" || withExt === "" ? "edited.osu" : withExt;
}

/** 为下载生成文件名：已载入的 .osu 沿用原名；新难度按 osu 命名习惯拼。 */
export function osuDownloadName(input: {
  file?: string | null;
  artist?: string;
  title?: string;
  creator?: string;
  version?: string;
}): string {
  if (input.file && /\.osu$/i.test(input.file)) return safeOsuFileName(input.file);
  const artist = (input.artist ?? "").trim() || "Unknown Artist";
  const title = (input.title ?? "").trim() || "Untitled";
  const creator = (input.creator ?? "").trim() || "Ciel";
  const version = (input.version ?? "").trim() || "Edited";
  return safeOsuFileName(artist + " - " + title + " (" + creator + ") [" + version + "]");
}

/** 浏览器端下载 .osu：Blob + 临时 <a download>，纯 Web 可用。 */
export function downloadOsuFile(filename: string, text: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeOsuFileName(filename);
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** 测试/调试辅助：统计文本里 [HitObjects] 的 mania 行数（注释与空行跳过）。 */
export function countHitObjectLines(text: string): number {
  const lines = text.split(/\r?\n/);
  const range = findSection(lines, "HitObjects");
  if (!range) return 0;
  let count = 0;
  for (let i = range.bodyStart; i < range.bodyEnd; i++) {
    const line = lines[i].trim();
    if (line === "" || line.startsWith("//")) continue;
    count += 1;
  }
  return count;
}

/** 解析后的文本若仍可读，返回音符数与键数，供下载前自检。 */
export function verifySerializedOsu(text: string): { notes: number; keys: number } {
  const chart = parseOsu(text);
  return { notes: chart.notes.length, keys: chart.keys };
}

export function writeAssetName(source: string, section: "General" | "Events", name: string): string {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const safe = name.replace(/["\r\n]/g, "");
  const range = findSection(lines, section);
  const audio = section === "General";
  const entry = audio ? "AudioFilename: " + safe : '0,0,"' + safe + '",0,0';
  if (!range) {
    const at = lines.findIndex(l => audio ? /^\s*\[/.test(l) : /^\s*\[(TimingPoints|HitObjects)\]/i.test(l));
    lines.splice(at < 0 ? lines.length : at, 0, "[" + section + "]", entry, "");
  } else if (audio) {
    for (let i = range.bodyStart; i < range.bodyEnd; i++) {
      if (/^\s*AudioFilename\s*:/i.test(lines[i])) {
        lines[i] = entry;
        return lines.join(eol);
      }
    }
    lines.splice(range.bodyStart, 0, entry);
  } else {
    // Background events have two spellings; keep one old-style line so remove/replace stays unambiguous.
    let first = -1;
    for (let i = range.bodyStart; i < range.bodyEnd; i++) {
      const isOld = /^\s*0\s*,\s*0\s*,\s*"[^"]*"/.test(lines[i]);
      const isModern = /^\s*0\s*,\s*Background\s*,\s*0\s*,/i.test(lines[i]);
      if (!isOld && !isModern) continue;
      if (first < 0) first = i;
      else { lines.splice(i, 1); i -= 1; range.bodyEnd -= 1; }
    }
    if (first >= 0) lines[first] = entry;
    else lines.splice(range.bodyStart, 0, entry);
  }
  return lines.join(eol);
}
