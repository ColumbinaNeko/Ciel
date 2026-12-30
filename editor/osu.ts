/**
 * Ciel 编辑器的 .osu 解析（只读预览用）：把 /api/chart 返回的文本解析成自己的 OsuChart，
 * 再由 EditorShell 转成画布与时间轴需要的 ManiaNote / TimingPoint 数据。
 * 仅读取 [TimingPoints] 与 [HitObjects]。
 */

import { t } from "./i18n/core";
import { columnFromX } from "./lib/keyMapping";

export type OsuNote = {
  index: number;
  x: number;
  y: number;
  time: number;
  type: number;
  hitsound: number;
  /** 逐音符采样段（HitObjects 第 6 列 `normalSet:additionSet:sampleIndex:sampleVolume:fileName`）。 */
  sampleSet: number;
  additionSet: number;
  sampleIndex: number;
  sampleVolume: number;
  sampleFile: string;
  /** 长条的尾时间；rice 为 null。来源是 hold 行末字段的 endTime 部分。 */
  endTime: number | null;
  isHold: boolean;
  /** clamp(floor(x * keys / 512), 0, keys - 1) */
  column: number;
};

export type OsuTimingPoint = {
  time: number;
  beatLength: number;
  meter: number;
  uninherited: boolean;
  kiai: boolean;
  /** 红线：60000 / beatLength；绿线为 null。 */
  bpm: number | null;
  /** 绿线的 SV 倍率（-100 / beatLength）；红线为 null。 */
  sv: number | null;
  sampleSet?: number;
  sampleIndex?: number;
  volume?: number;
  /** 原始 effects 位。 */
  effects?: number;
  /** 原始时序行的列 token。 */
  rawTokens?: string[];
};

export type OsuChart = {
  formatVersion: number;
  mode: number;
  title: string;
  titleUnicode: string;
  artist: string;
  artistUnicode: string;
  creator: string;
  version: string;
  source: string;
  tags: string;
  beatmapId: string;
  beatmapSetId: string;
  audioFilename: string;
  previewTimeMs: number;
  backgroundFilename: string;
  keys: number;
  od: number;
  hp: number;
  notes: OsuNote[];
  timingPoints: OsuTimingPoint[];
  /** 首个红线；网格与匀速近似都以它为锚点。 */
  anchor: OsuTimingPoint | null;
  baseBpm: number | null;
  bpmMin: number | null;
  bpmMax: number | null;
};

type Kv = Record<string, string>;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function num(value: string | undefined, fallback = 0): number {
  const n = Number((value ?? "").trim());
  return Number.isFinite(n) ? n : fallback;
}

/**
 * 解析 osu!mania 文本。只读取需要的段；坏行跳过，不抛出。
 */
export function parseOsu(text: string): OsuChart {
  const general: Kv = {};
  const metadata: Kv = {};
  const difficulty: Kv = {};
  const timingPoints: OsuTimingPoint[] = [];
  const notes: OsuNote[] = [];
  let section = "";
  let formatVersion = 0;
  let backgroundFilename = "";

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const head = line.match(/^\[([^\]]+)\]$/);
    if (head) {
      section = head[1].toLowerCase();
      continue;
    }
    if (line.startsWith("//")) continue;
    if (section === "") {
      const v = line.match(/^osu file format v(\d+)/i);
      if (v) formatVersion = num(v[1]);
      continue;
    }
    if (section === "general" || section === "metadata" || section === "difficulty") {
      const colon = line.indexOf(":");
      if (colon <= 0) continue;
      const key = line.slice(0, colon).trim();
      const value = line.slice(colon + 1).trim();
      if (section === "general") general[key] = value;
      else if (section === "metadata") metadata[key] = value;
      else difficulty[key] = value;
      continue;
    }
    if (section === "events") {
      // 0,0,"bg.jpg",0,0  |  0,Background,0,0,"bg.jpg"
      const m = line.match(/^0\s*,\s*0\s*,\s*"([^"]+)"/) ?? line.match(/^0\s*,\s*Background\s*,\s*0\s*,\s*(?:-?\d+\s*,\s*)?"([^"]+)"/i);
      if (m && !backgroundFilename) backgroundFilename = m[1];
      continue;
    }
    if (section === "timingpoints") {
      const c = line.split(",");
      if (c.length < 2) continue;
      const time = num(c[0], NaN);
      const beatLength = num(c[1], NaN);
      if (!Number.isFinite(time) || !Number.isFinite(beatLength)) continue;
      // 与 osu!lazer LegacyBeatmapDecoder 对齐：缺第 7 列按红线；有值时只有首字符为 '1' 才是红线（"0.0"/"2" 都是绿线）。
      const uninherited = c.length > 6 ? c[6].trim().charAt(0) === "1" : true;
      const effects = num(c[7], 0);
      timingPoints.push({
        time,
        beatLength,
        meter: Math.max(1, Math.round(num(c[2], 4))),
        uninherited,
        kiai: (Math.floor(effects) & 1) !== 0,
        effects: Math.round(effects),
        rawTokens: c.map((x) => x.trim()),
        bpm: uninherited && beatLength > 0 ? 60000 / beatLength : null,
        sv: !uninherited && beatLength < 0 ? -100 / beatLength : null,
        sampleSet: Math.round(num(c[3], 1)),
        sampleIndex: Math.round(num(c[4], 0)),
        volume: Math.round(num(c[5], 100)),
      });
      continue;
    }
    if (section === "hitobjects") {
      const c = line.split(",");
      if (c.length < 4) continue;
      const x = num(c[0], NaN);
      const y = num(c[1], NaN);
      const time = num(c[2], NaN);
      const type = num(c[3], NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(time) || !Number.isFinite(type)) continue;
      const isHold = (type & 128) !== 0;
      let endTime: number | null = null;
      if (isHold) {
        const tail = (c[5] ?? "").split(":")[0];
        const parsed = num(tail, NaN);
        endTime = Number.isFinite(parsed) ? parsed : null;
      }
      // The 6th column carries per-note samples: holds pack endTime in front of the five sample fields.
      const sampleParts = (c[5] ?? "").split(":");
      const sample = isHold ? sampleParts.slice(1) : sampleParts;
      notes.push({
        index: notes.length,
        x,
        y,
        time,
        type,
        hitsound: num(c[4], 0),
        sampleSet: Math.round(num(sample[0], 0)),
        additionSet: Math.round(num(sample[1], 0)),
        sampleIndex: Math.round(num(sample[2], 0)),
        sampleVolume: Math.round(num(sample[3], 0)),
        sampleFile: (sample.length > 4 ? sample.slice(4).join(":") : "").trim(),
        endTime,
        isHold,
        column: 0,
      });
    }
  }

  const keysRaw = Math.round(num(difficulty.CircleSize, 4));
  const keys = clamp(Number.isFinite(keysRaw) ? keysRaw : 4, 1, 18);
  for (const note of notes) note.column = columnFromX(note.x, keys);
  notes.sort((a, b) => a.time - b.time || a.column - b.column || a.index - b.index);
  timingPoints.sort((a, b) => a.time - b.time);
  const anchor = timingPoints.find((p) => p.uninherited && p.bpm !== null) ?? null;
  const reds = timingPoints.filter((p) => p.bpm !== null && p.bpm > 0);
  const bpms = reds.map((p) => p.bpm as number);

  return {
    formatVersion,
    mode: Math.round(num(general.Mode, 0)),
    title: metadata.Title ?? "",
    titleUnicode: metadata.TitleUnicode ?? "",
    artist: metadata.Artist ?? "",
    artistUnicode: metadata.ArtistUnicode ?? "",
    creator: metadata.Creator ?? "",
    version: metadata.Version ?? "",
    source: metadata.Source ?? "",
    tags: metadata.Tags ?? "",
    beatmapId: metadata.BeatmapID ?? "",
    beatmapSetId: metadata.BeatmapSetID ?? "",
    audioFilename: general.AudioFilename ?? "",
    previewTimeMs: (() => { const raw = (general as Record<string, string | undefined>).PreviewTime; if (raw === undefined) return -1; const n = Number(raw); return Number.isFinite(n) ? n : -1; })(),
    backgroundFilename,
    keys,
    od: num(difficulty.OverallDifficulty, 0),
    hp: num(difficulty.HPDrainRate, 0),
    notes,
    timingPoints,
    anchor,
    baseBpm: anchor?.bpm ?? null,
    bpmMin: bpms.length ? Math.min(...bpms) : null,
    bpmMax: bpms.length ? Math.max(...bpms) : null,
  };
}

export type ChartStats = {
  count: number;
  lnCount: number;
  lnPercent: number;
  firstMs: number;
  lastMs: number;
  /** max(最后音符头时间, 最长 LN 的 endTime) */
  lastEndMs: number;
  /** lastEndMs - firstMs：状态条 NPS 使用的真实 notes 时长 */
  spanMs: number;
  avgNps: number;
  /** 任意 1000ms 滑动窗口里的音符头数量峰值 */
  peakNps: number;
};

export function chartStats(chart: OsuChart): ChartStats {
  const notes = chart.notes;
  const count = notes.length;
  const lnCount = notes.reduce((acc, n) => acc + (n.isHold ? 1 : 0), 0);
  if (count === 0) {
    return { count: 0, lnCount: 0, lnPercent: 0, firstMs: 0, lastMs: 0, lastEndMs: 0, spanMs: 0, avgNps: 0, peakNps: 0 };
  }
  let firstMs = Infinity;
  let lastMs = -Infinity;
  let lastEndMs = -Infinity;
  for (const n of notes) {
    if (n.time < firstMs) firstMs = n.time;
    if (n.time > lastMs) lastMs = n.time;
    const end = n.isHold && n.endTime !== null && n.endTime > n.time ? n.endTime : n.time;
    if (end > lastEndMs) lastEndMs = end;
  }
  const spanMs = Math.max(0, lastEndMs - firstMs);
  const avgNps = spanMs > 0 ? count / (spanMs / 1000) : 0;
  let peakNps = 0;
  let left = 0;
  for (let right = 0; right < count; right++) {
    while (notes[right].time - notes[left].time > 1000) left++;
    if (right - left + 1 > peakNps) peakNps = right - left + 1;
  }
  return {
    count,
    lnCount,
    lnPercent: count > 0 ? (lnCount / count) * 100 : 0,
    firstMs,
    lastMs,
    lastEndMs,
    spanMs,
    avgNps,
    peakNps,
  };
}

/** 按时间把音符头分到 count 个等宽桶里；空桶为 0。 */
export function buildBuckets(notes: readonly OsuNote[], totalMs: number, count: number): number[] {
  const buckets = new Array<number>(Math.max(1, count)).fill(0);
  if (!(totalMs > 0)) return buckets;
  for (const n of notes) {
    if (!Number.isFinite(n.time) || n.time < 0 || n.time > totalMs) continue;
    const idx = clamp(Math.floor((n.time / totalMs) * buckets.length), 0, buckets.length - 1);
    buckets[idx]++;
  }
  return buckets;
}

export type ChartIssueKind = "empty" | "ghost" | "lnOverlap" | "badLn" | "badX";

export type ChartIssue = {
  kind: ChartIssueKind;
  title: string;
  detail: string;
  count: number;
  /** 首个问题的时间，点一下可以跳过去。 */
  timeMs: number;
};

/** 只做不需要工程上下文的几项基础检查；不是完整 AiMod。 */
export function checkChart(chart: OsuChart): ChartIssue[] {
  const issues: ChartIssue[] = [];
  const notes = chart.notes;
  if (notes.length === 0) {
    issues.push({ kind: "empty", title: t("chartCheck.empty.title"), detail: t("chartCheck.empty.detail"), count: 0, timeMs: 0 });
    return issues;
  }
  const seen = new Map<string, number>();
  for (const n of notes) {
    const key = n.time + "|" + n.column;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  let ghostCount = 0;
  let ghostTime = 0;
  for (const n of notes) {
    const c = seen.get(n.time + "|" + n.column) ?? 0;
    if (c > 1) {
      if (ghostTime === 0) ghostTime = n.time;
      ghostCount++;
    }
  }
  if (ghostCount > 0) {
    issues.push({ kind: "ghost", title: t("chartCheck.ghost.title"), detail: t("chartCheck.ghost.detail"), count: ghostCount, timeMs: ghostTime });
  }

  let overlapCount = 0;
  let overlapTime = 0;
  let badLnCount = 0;
  let badLnTime = 0;
  let badXCount = 0;
  let badXTime = 0;
  const activeEndByColumn = new Array<number>(chart.keys).fill(-Infinity);
  const sortedByColumn = [...notes].sort((a, b) => a.column - b.column || a.time - b.time);
  for (const n of sortedByColumn) {
    if (n.x < 0 || n.x > 512) {
      badXCount++;
      if (badXTime === 0) badXTime = n.time;
    }
    const prevEnd = activeEndByColumn[n.column];
    if (n.time < prevEnd) {
      overlapCount++;
      if (overlapTime === 0) overlapTime = n.time;
    }
    let end = n.time;
    if (n.isHold) {
      if (n.endTime === null || !(n.endTime > n.time)) {
        badLnCount++;
        if (badLnTime === 0) badLnTime = n.time;
      } else {
        end = n.endTime;
      }
    }
    if (end > activeEndByColumn[n.column]) activeEndByColumn[n.column] = end;
  }
  if (overlapCount > 0) {
    issues.push({ kind: "lnOverlap", title: t("chartCheck.lnOverlap.title"), detail: t("chartCheck.lnOverlap.detail"), count: overlapCount, timeMs: overlapTime });
  }
  if (badLnCount > 0) {
    issues.push({ kind: "badLn", title: t("chartCheck.badLn.title"), detail: t("chartCheck.badLn.detail"), count: badLnCount, timeMs: badLnTime });
  }
  if (badXCount > 0) {
    issues.push({ kind: "badX", title: t("chartCheck.badX.title"), detail: t("chartCheck.badX.detail"), count: badXCount, timeMs: badXTime });
  }
  return issues;
}

/** 00:00.000 或 1:02:03.000；未加载/负数给 --:--。 */
export function formatClock(ms: number | null | undefined, withMs = true): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return withMs ? "--:--.---" : "--:--";
  const totalMs = Math.round(ms);
  const totalSeconds = Math.floor(totalMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const base = String(minutes).padStart(2, "0") + ":" + String(seconds).padStart(2, "0");
  return withMs ? base + "." + String(totalMs % 1000).padStart(3, "0") : base;
}

/** 接受 mm:ss.mmm、mm:ss、纯毫秒数字。解析失败返回 null。 */
export function parseClock(input: string): number | null {
  const text = input.trim();
  if (text === "") return null;
  if (/^\d+(\.\d+)?$/.test(text)) {
    const n = Number(text);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  }
  const m = text.match(/^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/) ?? text.match(/^(\d+):(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  const parts = m.length === 4 ? [m[1] ?? "0", m[2], m[3]] : ["0", m[1], m[2]];
  const h = Number(parts[0]);
  const min = Number(parts[1]);
  const sec = Number(parts[2]);
  if (![h, min, sec].every((v) => Number.isFinite(v)) || min >= 60 || sec >= 60) return null;
  return Math.round((h * 3600 + min * 60 + sec) * 1000);
}
