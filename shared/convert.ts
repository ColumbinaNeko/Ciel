/** Lightweight mania chart parsing helpers for Ciel project conversion. */
import { load as loadYaml, dump as dumpYaml } from "js-yaml";

export type SimpleNote = { column: number; start: number; end?: number };
export type SimpleChart = { title: string; artist: string; creator: string; version: string; keys: number; bpm: number; offset: number; notes: SimpleNote[]; timings?: { time: number; bpm: number }[]; svs?: { time: number; sv: number }[] };

export function parseOsuChart(text: string): SimpleChart {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const map = new Map<string, string>();
  const notes: SimpleNote[] = []; const svs: { time: number; sv: number }[] = []; const reds: { time: number; bpm: number }[] = []; let section = ""; let firstBpm = 120;
  for (const raw of lines) {
    const line = raw.trim(); if (!line) continue;
    if (line.startsWith("[") && line.endsWith("]")) { section = line.slice(1, -1); continue; }
    if (section === "Metadata" || section === "Difficulty" || section === "General") {
      const i = line.indexOf(":"); if (i > 0) map.set(line.slice(0, i).trim(), line.slice(i + 1).trim()); continue;
    }
    if (section === "TimingPoints") {
      const c = line.split(","); const beat = Number(c[1]); const t = Number(c[0]);
      if (!Number.isFinite(t) || !Number.isFinite(beat)) continue;
      const typeToken = c.length > 6 ? c[6].trim() : "";
      const inherited = typeToken ? typeToken.charAt(0) !== "1" : beat < 0;
      if (!inherited && beat > 0) { const bpm = 60000 / beat; reds.push({ time: t, bpm }); if (reds.length === 1) firstBpm = bpm; }
      else if (inherited && c.length > 6 && beat < 0) svs.push({ time: t, sv: -100 / beat });
    }
    if (section === "HitObjects") {
      const c = line.split(","); if (c.length < 5) continue;
      const keys = Math.max(1, Math.round(Number(map.get("CircleSize") ?? 4)));
      const x = Number(c[0]); const start = Number(c[2]); const type = Number(c[3]);
      const column = Math.max(0, Math.min(keys - 1, Math.floor(x * keys / 512)));
      const note: SimpleNote = { column, start };
      if ((type & 128) !== 0 && c.length > 5) { const parts = c[5].split(":"); const end = Number(parts[0]); if (end > start) note.end = end; }
      notes.push(note);
    }
  }
  // SM 的 beat 0 是 #OFFSET 指定的时间：默认取第一条红线的时间，否则导出会丢掉首条红线之前的偏移。
  const firstRedTime = reds.length ? Math.min(...reds.map((r) => r.time)) : 0;
  return { title: map.get("Title") ?? "Untitled", artist: map.get("Artist") ?? "", creator: map.get("Creator") ?? "", version: map.get("Version") ?? "Normal", keys: Math.max(1, Math.round(Number(map.get("CircleSize") ?? 4))), bpm: firstBpm, offset: firstRedTime, notes: notes.sort((a, b) => a.start - b.start), timings: reds, svs };
}

const SM_CLASSES = ["Beginner", "Easy", "Medium", "Hard", "Challenge", "Edit"] as const;

/** StepMania difficulty slot for the n-th chart in a set. */
function smDifficultyClass(index: number, total: number): string {
  if (total === 1) return "Hard";
  if (total >= 6) return SM_CLASSES[Math.min(index, SM_CLASSES.length - 1)];
  const spread: Record<number, string[]> = {
    2: ["Easy", "Hard"],
    3: ["Easy", "Medium", "Hard"],
    4: ["Beginner", "Easy", "Medium", "Hard"],
    5: ["Beginner", "Easy", "Medium", "Hard", "Challenge"],
  };
  return ((spread[total] ?? [...SM_CLASSES])[index] ?? "Edit");
}

function smStyle(keys: number): string {
  if (keys === 4) return "dance-single";
  if (keys === 5) return "pump-single";
  if (keys === 6) return "dance-solo";
  if (keys === 7) return "kb7-single";
  if (keys === 8) return "dance-double";
  return "kb" + keys;
}

/** Timing from red lines: beat position of each BPM change and beatAt(time) integrating each BPM segment. */
function smTiming(chart: SimpleChart, fallbackBpm: number, anchorMs?: number) {
  const fallback = chart.bpm > 0 ? chart.bpm : (fallbackBpm > 0 ? fallbackBpm : 120);
  const reds = (chart.timings ?? []).filter((t) => Number.isFinite(t.time) && t.bpm > 0).slice().sort((x, y) => x.time - y.time);
  const segs = reds.length ? reds : [{ time: 0, bpm: fallback }];
  // beat 0 的时间锚点：比第一条红线更早时（负时间/前奏音符），用第一条红线的 BPM 向前延伸。
  const anchor = anchorMs === undefined ? segs[0].time : Math.min(anchorMs, segs[0].time);
  const leadBeat = (segs[0].time - anchor) * segs[0].bpm / 60000;
  const entries: { beat: number; bpm: number }[] = [];
  if (leadBeat > 1e-9) entries.push({ beat: 0, bpm: segs[0].bpm });
  let beat = 0;
  for (let i = 0; i < segs.length; i++) {
    if (i > 0) beat += (segs[i].time - segs[i - 1].time) * segs[i - 1].bpm / 60000;
    entries.push({ beat: beat + leadBeat, bpm: segs[i].bpm });
  }
  const rawBeatAt = (time: number): number => {
    if (time <= segs[0].time) return (time - segs[0].time) * segs[0].bpm / 60000;
    let curBeat = 0, prevTime = segs[0].time, prevBpm = segs[0].bpm;
    for (let i = 1; i < segs.length; i++) {
      const s = segs[i];
      if (time < s.time) return curBeat + (time - prevTime) * prevBpm / 60000;
      curBeat += (s.time - prevTime) * prevBpm / 60000;
      prevTime = s.time; prevBpm = s.bpm;
    }
    return curBeat + (time - prevTime) * prevBpm / 60000;
  };
  const beatAt = (time: number): number => rawBeatAt(time) + leadBeat;
  return { entries, beatAt };
}

/** 绿线 SV → StepMania 的 #SCROLLS（StepMania 5 / SSC 系字段；按同一套 BPM 积分换算到拍位置）。 */
function smScrolls(chart: SimpleChart, fallbackBpm: number, anchorMs: number): string {
  const svs = (chart.svs ?? []).filter((s) => Number.isFinite(s.time) && Number.isFinite(s.sv) && s.sv > 0).slice().sort((a, b) => a.time - b.time);
  if (!svs.length) return "";
  const { beatAt } = smTiming(chart, fallbackBpm, anchorMs);
  const byBeat = new Map<number, number>();
  for (const s of svs) byBeat.set(Number(Math.max(0, beatAt(s.time)).toFixed(3)), Number(s.sv.toFixed(4)));
  return [...byBeat.entries()].sort((a, b) => a[0] - b[0]).map(([b, v]) => b + "=" + v).join(",");
}

/** One #NOTES block. Rows are placed on a beat grid, so BPM changes from red lines stay aligned. */
function smNotesBlock(chart: SimpleChart, fallbackBpm: number, difficultyClass: string, meter: number, anchorMs: number): string {
  const keys = Math.max(1, Math.round(chart.keys)); const rowsPerBeat = 12;
  const beatsPerMeasure = 4; const rowsPerMeasure = beatsPerMeasure * rowsPerBeat;
  const { beatAt } = smTiming(chart, fallbackBpm, anchorMs);
  const maxBeat = Math.max(0, ...chart.notes.map((n) => Math.max(beatAt(n.start), n.end !== undefined ? beatAt(n.end) : beatAt(n.start))));
  const totalRows = Math.max(rowsPerMeasure, Math.ceil(Math.round(maxBeat * rowsPerBeat) / rowsPerMeasure) * rowsPerMeasure);
  const grid: string[][] = Array.from({ length: totalRows }, () => new Array(keys).fill("0"));
  for (const n of chart.notes) {
    if (n.column < 0 || n.column >= keys) continue;
    const head = Math.round(beatAt(n.start) * rowsPerBeat); if (head < 0 || head >= totalRows) continue;
    const tail = n.end !== undefined ? Math.min(totalRows - 1, Math.round(beatAt(n.end) * rowsPerBeat)) : undefined;
    grid[head][n.column] = tail !== undefined && tail > head ? "2" : "1";
    if (tail !== undefined && tail > head) grid[tail][n.column] = "3";
  }
  const measures: string[] = [];
  for (let r = 0; r < totalRows; r += rowsPerBeat) {
    const block = grid.slice(r, r + rowsPerBeat).map((row) => row.join(""));
    measures.push(block.join("\n"));
    if ((r / rowsPerBeat + 1) % beatsPerMeasure === 0) measures.push(",");
  }
  const body = measures.join("\n").replace(/,\n?\n/g, "\n,\n");
  const description = (chart.version || "Normal").replace(/[:;]/g, " ");
  return ["#NOTES:", "     " + smStyle(keys) + ":", "     " + description + ":", "     " + difficultyClass + ":", "     " + meter + ":", "     0,0,0,0,0:", body, ";", ""].join("\n");
}
/** Export one mania chart as StepMania .sm. */
export function chartToSm(chart: SimpleChart): string { return chartToSmSet([chart]); }

/** Export several mania charts of one song as one .sm with a #NOTES block per difficulty. */
export function chartToSmSet(charts: SimpleChart[]): string {
  if (!charts.length) throw new Error("no charts to export");
  const base = charts[0];
  const bpm = base.bpm > 0 ? base.bpm : 120;
  const chartOffsetMs = Number.isFinite(base.offset) ? base.offset : 0;
  // SM 的拍号不能是负的：如果音符/SV 早于 beat 0（负时间），把 #OFFSET 提前到最早事件，让拍号从 0 起。
  const eventTimes = [chartOffsetMs, ...(base.svs ?? []).map((s) => s.time), ...charts.flatMap((c) => c.notes.flatMap((n) => (n.end !== undefined ? [n.start, n.end] : [n.start])))].filter((t) => Number.isFinite(t));
  const anchorMs = eventTimes.length ? Math.min(...eventTimes) : chartOffsetMs;
  const blocks = charts.map((c, i) => smNotesBlock(c, bpm, smDifficultyClass(i, charts.length), 5 + i * 2, anchorMs));
  // #BPMS lists every red-line BPM change at its beat position (dedupe rounded beats, last wins).
  const byBeat = new Map<number, number>();
  for (const e of smTiming(base, bpm, anchorMs).entries) { const beatKey = Number(e.beat.toFixed(3)); byBeat.set(beatKey, Number(e.bpm.toFixed(3))); }
  const bpmList = [...byBeat.entries()].sort((x, y) => x[0] - y[0]).map(([beat, value]) => beat + "=" + value).join(",");
  const scrolls = smScrolls(base, bpm, anchorMs);
  return [
    "#TITLE:" + base.title + ";", "#ARTIST:" + base.artist + ";", "#CREDIT:" + base.creator + ";",
    "#MUSIC:audio.mp3;", "#OFFSET:" + (-anchorMs / 1000) + ";", "#BPMS:" + bpmList + ";",
    ...(scrolls ? ["#SCROLLS:" + scrolls + ";"] : []),
    ...blocks,
  ].join("\n");
}

/** Export a mania chart as a Quaver .qua document (JSON-compatible subset of the Quaver schema). */
export function chartToQua(chart: SimpleChart): string {
  const bpm = chart.bpm > 0 ? chart.bpm : 120;
  const timings = (chart.timings ?? []).filter((t) => Number.isFinite(t.time) && t.bpm > 0).slice().sort((a, b) => a.time - b.time);
  const points = timings.length ? timings : [{ time: chart.offset || 0, bpm }];
  const svs = (chart.svs ?? []).filter((s) => Number.isFinite(s.time) && Number.isFinite(s.sv) && s.sv > 0).slice().sort((a, b) => a.time - b.time);
  const doc = {
    AudioFile: "", SongPreviewTime: -1, BackgroundFile: "", BannerFile: "", MapId: -1, MapSetId: -1,
    Mode: "Keys" + chart.keys, Title: chart.title, Artist: chart.artist, Source: "", Tags: "", Creator: chart.creator,
    DifficultyName: chart.version, Description: "Converted with Ciel", Genre: "", LegacyLNRendering: false,
    BPMDoesNotAffectScrollVelocity: true, InitialScrollVelocity: 1, HasScratchKey: false, EditorLayers: [], Bookmarks: [],
    CustomAudioSamples: [], SoundEffects: [],
    TimingPoints: points.map((t) => ({ StartTime: Math.round(t.time), Bpm: t.bpm, Hidden: false })),
    SliderVelocities: svs.map((s) => ({ StartTime: Math.round(s.time), Multiplier: s.sv })),
    HitObjects: chart.notes.slice().sort((a, b) => a.start - b.start || a.column - b.column).map((n) => ({
      StartTime: Math.round(n.start), Lane: n.column + 1, ...(n.end !== undefined && n.end > n.start ? { EndTime: Math.round(n.end) } : {}),
    })),
  };
  return dumpYaml(doc, { lineWidth: -1, noRefs: true });
}

/** Serialize a simple mania chart as a minimal osu! .osu text. */
export function chartToOsuText(chart: SimpleChart): string {
  const keys = chart.keys;
  const reds = (chart.timings ?? []).filter((t) => Number.isFinite(t.time) && t.bpm > 0).slice().sort((a, b) => a.time - b.time);
  // A16：红线与绿线按时间合并排序写入（同刻红线在前，再按原顺序），解析端按文件顺序读回，不依赖“先红线后绿线”的分组。
  const redRows = reds.length
    ? reds.map((t, seq) => ({ time: t.time, kind: 0, seq, line: Math.round(t.time) + "," + (60000 / t.bpm) + ",4,1,0,100,1,0" }))
    : [{ time: Number.isFinite(chart.offset) ? chart.offset : 0, kind: 0, seq: 0, line: Math.round(chart.offset || 0) + "," + (60000 / (chart.bpm > 0 ? chart.bpm : 120)) + ",4,1,0,100,1,0" }];
  const greenRows = (chart.svs ?? [])
    .filter((g) => Number.isFinite(g.time))
    .slice()
    .sort((a, b) => a.time - b.time)
    .map((g, seq) => ({ time: g.time, kind: 1, seq, line: Math.round(g.time) + "," + (-100 / Math.max(0.01, g.sv)) + ",4,1,0,100,0,0" }));
  const timingLines = [...redRows, ...greenRows]
    .sort((a, b) => a.time - b.time || a.kind - b.kind || a.seq - b.seq)
    .map((row) => row.line);
  const lines = [
    "osu file format v14", "", "[General]", "AudioFilename: audio.mp3", "PreviewTime: -1", "Mode: 3", "",
    "[Metadata]", "Title:" + chart.title, "Artist:" + chart.artist, "Creator:" + chart.creator, "Version:" + chart.version, "",
    "[Difficulty]", "HPDrainRate:8", "CircleSize:" + keys, "OverallDifficulty:8", "",
    "[TimingPoints]", ...timingLines, "", "[HitObjects]",
  ];
  for (const n of chart.notes.slice().sort((a, b) => a.start - b.start || a.column - b.column)) {
    const x = Math.min(511, Math.max(0, Math.floor(((n.column + 0.5) * 512) / keys)));
    if (n.end !== undefined && n.end > n.start) lines.push(x + ",192," + Math.round(n.start) + ",128,0," + Math.round(n.end) + ":0:0:0:0:");
    else lines.push(x + ",192," + Math.round(n.start) + ",1,0,0:0:0:0:");
  }
  lines.push("");
  return lines.join("\n");
}

/**
 * Concatenate charts sequentially on one timeline, inserting a gap after each segment.
 * 与马拉松规则一致：所有红线（含段落内变速）搬到同一时间轴；每条红线后跟一条绿线把
 * 视觉速度归一到 K，K 取所有红线段落里 BPM 持续最久者。原谱自带的绿线（SV）不带入。
 */
export function concatCharts(charts: SimpleChart[], gapMs = 1500, segmentDurationsMs?: number[]): SimpleChart {
  const base = charts[0];
  // Different key counts in one marathon: map every column into the widest layout by lane centre.
  const outKeys = Math.max(1, ...charts.map((c) => Math.max(1, Math.round(c.keys) || 1)));
  const notes: SimpleNote[] = [];
  const starts: number[] = [];
  const spans: number[] = [];
  let offset = 0;
  charts.forEach((chart, i) => {
    starts.push(offset);
    const chartKeys = Math.max(1, Math.round(chart.keys) || 1);
    const remap = (column: number) => Math.max(0, Math.min(outKeys - 1, Math.floor(((column + 0.5) * outKeys) / chartKeys)));
    let end = 0;
    for (const n of chart.notes) {
      const start = offset + n.start;
      const note: SimpleNote = { column: remap(n.column), start };
      if (n.end !== undefined) note.end = offset + n.end;
      notes.push(note); end = Math.max(end, n.end ?? n.start);
    }
    const given = segmentDurationsMs?.[i];
    const span = Math.max(given !== undefined && given > 0 ? given : end, 1000);
    spans.push(span);
    offset += span + gapMs;
  });
  const redsOf = charts.map((c) => {
    const fallback = { time: 0, bpm: c.bpm > 0 ? c.bpm : 120 };
    const list = (c.timings && c.timings.length ? c.timings : [fallback]).filter((r) => r.bpm > 0 && Number.isFinite(r.time) && Number.isFinite(r.bpm)).slice().sort((a, b) => a.time - b.time);
    return list.length ? list : [fallback];
  });
  let baseBpm = base.bpm > 0 ? base.bpm : 120;
  let longestMs = -1;
  redsOf.forEach((reds, i) => {
    const start = starts[i];
    reds.forEach((r, ri) => {
      const a = start + r.time;
      const b = ri + 1 < reds.length ? start + reds[ri + 1].time : start + spans[i];
      const dur = Math.max(0, b - a);
      if (dur > longestMs) { longestMs = dur; baseBpm = r.bpm; }
    });
  });
  const timings: { time: number; bpm: number }[] = [];
  const svs: { time: number; sv: number }[] = [];
  redsOf.forEach((reds, i) => {
    for (const r of reds) {
      const time = Math.round(starts[i] + r.time);
      timings.push({ time, bpm: r.bpm });
      const mul = baseBpm / r.bpm;
      if (Number.isFinite(mul) && mul > 0) svs.push({ time, sv: mul });
    }
  });
  return { ...base, keys: outKeys, title: charts.map((x) => x.title).join(" + "), version: "Marathon", bpm: baseBpm, notes: notes.sort((a, b) => a.start - b.start), timings, svs: svs.sort((x, y) => x.time - y.time) };
}

/** Tempo segments for Malody: chronological ms starting at 0 (a leading first red is assumed active from 0 too). */
function tempoSegments(chart: SimpleChart): { time: number; bpm: number }[] {
  const fallback = chart.bpm > 0 ? chart.bpm : 120;
  const raw = (chart.timings ?? []).filter((t) => Number.isFinite(t.time) && t.bpm > 0).slice().sort((a, b) => a.time - b.time);
  if (!raw.length) return [{ time: 0, bpm: fallback }];
  const out = [{ time: 0, bpm: raw[0].bpm }];
  for (const t of raw) {
    const time = Math.max(0, t.time);
    if (time > out[out.length - 1].time + 0.5) out.push({ time, bpm: t.bpm });
    else out[out.length - 1] = { time: out[out.length - 1].time, bpm: t.bpm };
  }
  return out;
}

/** Measured beats (4 beats per measure) elapsed by an absolute millisecond time. */
function beatsAtMs(segs: { time: number; bpm: number }[], ms: number): number {
  let beats = 0;
  for (let i = 0; i < segs.length; i++) {
    const start = segs[i].time;
    if (ms <= start) break;
    const end = i + 1 < segs.length ? segs[i + 1].time : Infinity;
    beats += ((Math.min(ms, end) - start) * segs[i].bpm) / 60000;
  }
  return beats;
}

/** Export one chart as a Malody .mc JSON (current Key-mode schema). */
export function chartToMalody(chart: SimpleChart): string {
  const segs = tempoSegments(chart);
  const den = 768;
  const beatOf = (ms: number): [number, number, number] => {
    const beats = Math.max(0, beatsAtMs(segs, ms));
    let measure = Math.floor(beats / 4);
    let num = Math.round((beats / 4 - measure) * den);
    if (num >= den) { measure += 1; num -= den; }
    return [measure, num, den];
  };
  const note: unknown[] = [];
  for (const n of chart.notes.slice().sort((a, b) => a.start - b.start || a.column - b.column)) {
    const entry: Record<string, unknown> = { beat: beatOf(n.start), column: n.column };
    if (n.end !== undefined && n.end > n.start) entry.endbeat = beatOf(n.end);
    note.push(entry);
  }
  note.unshift({ beat: [0, 0, 4], type: 1 });
  const doc = { meta: { version: chart.version || "Normal", creator: chart.creator, background: "", id: 0, mode: 0, time: 0, mode_ext: { column: chart.keys }, song: { title: chart.title, artist: chart.artist, id: 0, titleU: "", artistU: "", creator: chart.creator, difficulty: 5, genre: "", preview: 0, length: 0 } }, time: segs.map((s) => ({ beat: beatOf(s.time), bpm: s.bpm })), note, id: 0 };
  return JSON.stringify(doc, null, 2);
}

/** Parse a Quaver .qua JSON-compatible document into the simple chart model. */
export function parseQuaChart(text: string): SimpleChart {
  const doc = (loadYaml(text) ?? {}) as { Mode?: string; Title?: string; Artist?: string; Creator?: string; DifficultyName?: string; TimingPoints?: { Bpm?: number; StartTime?: number }[]; SliderVelocities?: { StartTime?: number; Multiplier?: number }[]; HitObjects?: { StartTime?: number; Lane?: number; EndTime?: number }[] };
  const keys = Math.max(1, Number(String(doc.Mode ?? "Keys4").replace(/^Keys/i, "")) || 4);
  const notes: SimpleNote[] = [];
  for (const h of doc.HitObjects ?? []) {
    if (typeof h.StartTime !== "number" || typeof h.Lane !== "number") continue;
    const note: SimpleNote = { column: Math.max(0, Math.min(keys - 1, Math.round(h.Lane) - 1)), start: h.StartTime };
    if (typeof h.EndTime === "number" && h.EndTime > h.StartTime) note.end = h.EndTime;
    notes.push(note);
  }
  const timings = (doc.TimingPoints ?? []).filter((t) => typeof t.Bpm === "number" && t.Bpm > 0)
    .map((t) => ({ time: typeof t.StartTime === "number" && Number.isFinite(t.StartTime) ? t.StartTime : 0, bpm: t.Bpm as number }))
    .sort((a, b) => a.time - b.time);
  const svs = (doc.SliderVelocities ?? []).filter((s) => typeof s.Multiplier === "number" && s.Multiplier > 0)
    .map((s) => ({ time: typeof s.StartTime === "number" && Number.isFinite(s.StartTime) ? s.StartTime : 0, sv: s.Multiplier as number }))
    .sort((a, b) => a.time - b.time);
  return { title: doc.Title ?? "Untitled", artist: doc.Artist ?? "", creator: doc.Creator ?? "", version: doc.DifficultyName ?? "Normal", keys, bpm: timings[0]?.bpm ?? 120, offset: timings[0]?.time ?? 0, notes: notes.sort((a, b) => a.start - b.start), ...(timings.length ? { timings } : {}), ...(svs.length ? { svs } : {}) };
}

/** Parse a Malody .mc Key-mode JSON document (current schema: column scalar, endbeat for LN, time[] with BPM changes). */
export function parseMalodyChart(text: string): SimpleChart {
  const doc = JSON.parse(text) as { meta?: { mode?: number; version?: string; creator?: string; mode_ext?: { column?: number }; song?: { title?: string; artist?: string; creator?: string } }; time?: { beat?: number[]; bpm?: number }[]; note?: { beat?: number[]; endbeat?: number[]; column?: number | number[]; type?: number }[] };
  const song = doc.meta?.song ?? {};
  // A19：Malody 的 mode 0 才是 Key 模式（缺省沿用旧文件以支持无 mode 的旧导出）；其它模式不是 mania 谱面，拒绝解析。
  if (doc.meta?.mode !== undefined && doc.meta.mode !== 0) throw new Error("malody: unsupported mode " + String(doc.meta.mode));
  // 键数与 osu!mania 的取值范围一致，夹在 1..18；非数值列数回退到 4。
  const rawColumn = Number(doc.meta?.mode_ext?.column ?? 4);
  const keys = Number.isFinite(rawColumn) ? Math.max(1, Math.min(18, Math.round(rawColumn))) : 4;
  const rawTimes = (doc.time ?? []).filter((t) => Array.isArray(t.beat) && typeof t.bpm === "number" && (t.bpm as number) > 0)
    .map((t) => { const [measure = 0, num = 0, den = 4] = t.beat!; return { beat: (measure + (den > 0 ? num / den : 0)) * 4, bpm: t.bpm as number }; })
    .sort((a, b) => a.beat - b.beat);
  // One tempo covers beat 0 even when the first listed change sits on a later beat.
  const segs = rawTimes.map((r) => ({ ...r }));
  if (!segs.length) segs.push({ beat: 0, bpm: 120 });
  if (segs[0].beat > 0) segs.unshift({ beat: 0, bpm: segs[0].bpm });
  const timeAtBeat = (target: number): number => {
    let time = 0, curBeat = 0, curBpm = segs[0].bpm;
    for (const s of segs) {
      if (s.beat <= curBeat + 1e-9) { curBpm = s.bpm; continue; }
      if (target <= s.beat) break;
      time += (s.beat - curBeat) * 60000 / curBpm;
      curBeat = s.beat; curBpm = s.bpm;
    }
    return time + (target - curBeat) * 60000 / curBpm;
  };
  const toMs = (beat?: number[]): number => {
    if (!Array.isArray(beat)) return 0;
    const [measure = 0, num = 0, den = 4] = beat;
    return timeAtBeat((measure + (den > 0 ? num / den : 0)) * 4);
  };
  const bpm = segs[0].bpm;
  const notes: SimpleNote[] = [];
  for (const n of doc.note ?? []) {
    if (!Array.isArray(n.beat) || n.type === 1) continue; // type 1 entries are audio samples, not notes
    const columnRaw = n.column; const col = Array.isArray(columnRaw) ? columnRaw[0] ?? 0 : columnRaw ?? 0;
    const start = toMs(n.beat); const note: SimpleNote = { column: Math.max(0, Math.min(keys - 1, Math.round(col))), start };
    if (Array.isArray(n.endbeat)) { const end = toMs(n.endbeat); if (end > start) note.end = end; }
    notes.push(note);
  }
  const timings = segs.length > 1 ? segs.map((s) => ({ time: timeAtBeat(s.beat), bpm: s.bpm })) : undefined;
  return { title: song.title ?? "Untitled", artist: song.artist ?? "", creator: doc.meta?.creator ?? song.creator ?? "", version: doc.meta?.version ?? "Normal", keys, bpm, offset: 0, notes: notes.sort((a, b) => a.start - b.start), ...(timings ? { timings } : {}) };
}

/** Parse a single-difficulty StepMania .sm NOTES block into the simple chart model. */
export function parseSmChart(text: string): SimpleChart {
  const header = (key: string): string => { const m = text.match(new RegExp("#" + key + ":([^;]*);", "i")); return m ? m[1].trim() : ""; };
  const title = header("TITLE") || "Untitled"; const artist = header("ARTIST"); const creator = header("CREDIT");
  const parsePairs = (raw: string): { beat: number; value: number }[] =>
    raw.split(",").map((pair) => {
      const [b, v] = pair.split("=").map(Number);
      return { beat: b, value: v };
    }).filter((p) => Number.isFinite(p.beat) && Number.isFinite(p.value)).sort((x, y) => x.beat - y.beat);
  const bpmPairs = parsePairs(header("BPMS")).filter((p) => p.value > 0);
  if (!bpmPairs.length) bpmPairs.push({ beat: 0, value: 120 });
  // A single tempo runs from beat 0 even if the first listed change sits later.
  const tempo = bpmPairs[0].beat > 0 ? [{ beat: 0, value: bpmPairs[0].value }, ...bpmPairs] : bpmPairs;
  const stops = parsePairs(header("STOPS")).filter((p) => p.value > 0);
  const delays = parsePairs(header("DELAYS")).filter((p) => p.value > 0);
  const bpm = tempo[0].value;
  const offsetMatch = header("OFFSET").match(/-?[\d.]+/); const offsetMs = offsetMatch ? -Number(offsetMatch[0]) * 1000 : 0;
  // Start time of every tempo change, integrating beats with the previous segment's BPM.
  const segs: { beat: number; time: number; bpm: number }[] = [];
  for (const pair of tempo) {
    const last = segs[segs.length - 1];
    if (last && Math.abs(last.beat - pair.beat) < 1e-9) { last.bpm = pair.value; continue; }
    const time = last ? last.time + (pair.beat - last.beat) * 60000 / last.bpm : offsetMs;
    segs.push({ beat: pair.beat, time, bpm: pair.value });
  }
  /** Absolute ms of a beat: BPM segments plus STOPS (after their beat) and DELAYS (at/after their beat). */
  const timeAtBeat = (beat: number): number => {
    let seg = segs[0];
    for (const s of segs) { if (s.beat <= beat + 1e-9) seg = s; else break; }
    let time = seg.time + (beat - seg.beat) * 60000 / seg.bpm;
    for (const p of stops) if (p.beat < beat - 1e-9) time += p.value * 1000;
    for (const p of delays) if (p.beat <= beat + 1e-9) time += p.value * 1000;
    return time;
  };
  const notesIdx = text.search(/#NOTES:/i); let notesBody = notesIdx >= 0 ? text.slice(notesIdx + 7) : "";
  const end = notesBody.indexOf(";"); if (end >= 0) notesBody = notesBody.slice(0, end);
  const parts = notesBody.split(":"); const rowsPart = parts.length >= 6 ? parts.slice(5).join(":") : parts[parts.length - 1] ?? "";
  // New exports put the difficulty name in the description slot; older files put it in the difficulty slot.
  // A15：description 为空时，用“难度类 + meter”消歧，避免同难度类的多个谱面重名。
  const description = (parts[1] ?? "").trim();
  const difficultyClass = (parts[2] ?? "").trim();
  const meter = (parts[3] ?? "").trim();
  const version = description || [difficultyClass, meter].filter(Boolean).join(" ") || "Normal";
  const measures = rowsPart.split(",").map((m) => m.split(/\r?\n/).map((r) => r.trim()).filter((r) => /^[0-9MNVKLF]+$/.test(r) && r.length > 0));
  let keys = 4; for (const m of measures) if (m.length) { keys = m[0].length; break; }
  const notes: SimpleNote[] = []; const open: (SimpleNote | null)[] = new Array(keys).fill(null);
  measures.forEach((rows, mi) => {
    if (!rows.length) return;
    rows.forEach((row, ri) => {
      const time = timeAtBeat(mi * 4 + (ri * 4) / rows.length);
      for (let col = 0; col < Math.min(keys, row.length); col++) {
        const ch = row[col];
        if (ch === "1" || ch === "2" || ch === "4") { const n: SimpleNote = { column: col, start: time }; notes.push(n); open[col] = ch === "2" || ch === "4" ? n : null; }
        else if (ch === "3" && open[col]) { const n = open[col]!; if (time > n.start) n.end = time; open[col] = null; }
      }
    });
  });
  // #SCROLLS（StepMania 5 系）回读成 osu 的 SV；拍→时间走与音符相同的多 BPM 时间轴。
  const svs: { time: number; sv: number }[] = [];
  const scrollsHeader = header("SCROLLS");
  if (scrollsHeader) {
    for (const pair of scrollsHeader.split(",")) {
      const [b, v] = pair.split("=").map(Number);
      if (Number.isFinite(b) && Number.isFinite(v) && v > 0) svs.push({ time: timeAtBeat(b), sv: v });
    }
  }
  const timings = segs.length > 1 ? segs.map((s) => ({ time: timeAtBeat(s.beat), bpm: s.bpm })) : undefined;
  return { title, artist, creator, version, keys, bpm, offset: offsetMs, notes: notes.sort((a, b) => a.start - b.start), ...(timings ? { timings } : {}), ...(svs.length ? { svs: svs.sort((a, b) => a.time - b.time) } : {}) };
}

/** Parse every #NOTES block of a StepMania .sm file (they share the header timing). */
export function parseSmCharts(text: string): SimpleChart[] {
  const first = text.search(/#NOTES:/i);
  if (first < 0) return [];
  const header = text.slice(0, first);
  return text.slice(first).split(/#NOTES:/i).slice(1).map((block) => parseSmChart(header + "#NOTES:" + block));
}
