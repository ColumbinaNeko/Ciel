/** Ciel map-check logic: note checks + timing, metadata and resource checks (not a full AiMod). */
import { checkNotes } from "../../noteCheck";
import type { ManiaNote } from "../../types";

export type MapCheckTiming = { time: number; uninherited: boolean; bpm: number; sv: number };

export type MapCheckSeverity = "error" | "warning" | "info";

export type MapCheckIssue = {
  kind: string;
  severity: MapCheckSeverity;
  count: number;
  ids: string[];
  timeMs: number;
  params?: Record<string, string | number>;
  /** Missing metadata field names (title / artist / creator / version). */
  fields?: string[];
};

export type MapCheckInput = {
  notes: readonly ManiaNote[];
  keyCount: number;
  timingPoints: readonly MapCheckTiming[];
  metadata?: { title?: string; artist?: string; creator?: string; version?: string };
  audioFile?: string;
  audioAvailable?: boolean;
  backgroundFile?: string;
  backgroundAvailable?: boolean;
  previewTimeMs?: number;
  audioDurationMs?: number | null;
};

function safeTime(ms: number): number {
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : 0;
}

/** mm:ss.mmm */
export function formatMs(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const m = Math.floor(total / 60000);
  const s = Math.floor(total / 1000) % 60;
  const rest = total % 1000;
  return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0") + "." + String(rest).padStart(3, "0");
}

const NOTE_SEVERITY: Record<string, MapCheckSeverity> = {
  unsorted: "warning",
  overlap: "error",
  column: "error",
  badTime: "error",
  shortHold: "warning",
};

/** Run all editor-side map checks. Titles / details are localized by the panel through the kind. */
export function runMapChecks(input: MapCheckInput): MapCheckIssue[] {
  const { notes, keyCount, timingPoints } = input;
  const issues: MapCheckIssue[] = [];

  if (notes.length === 0) {
    issues.push({ kind: "empty", severity: "warning", count: 1, ids: [], timeMs: 0 });
  }

  for (const it of checkNotes(notes, keyCount)) {
    issues.push({
      kind: it.kind,
      severity: NOTE_SEVERITY[it.kind] ?? "error",
      count: it.count,
      ids: it.ids,
      timeMs: it.timeMs,
      ...(it.kind === "column" ? { params: { max: Math.max(0, keyCount - 1) } } : {}),
    });
  }

  // ---- timing points -------------------------------------------------
  const redTimes = new Set<number>();
  let dupTimes = 0, badBpm = 0, badSv = 0, negativeTimes = 0;
  let firstDup = Infinity, firstBadBpm = Infinity, firstBadSv = Infinity, firstNegative = Infinity;
  let hasRed = false;
  for (const tp of timingPoints) {
    const t = Math.round(tp.time);
    if (!Number.isFinite(tp.time)) continue;
    if (t < 0) { negativeTimes++; firstNegative = Math.min(firstNegative, t); continue; }
    if (tp.uninherited) {
      hasRed = true;
      if (redTimes.has(t)) { dupTimes++; firstDup = Math.min(firstDup, t); } else redTimes.add(t);
      if (!(tp.bpm > 0) || tp.bpm > 10000) { badBpm++; firstBadBpm = Math.min(firstBadBpm, t); }
    } else if (!(tp.sv > 0)) { badSv++; firstBadSv = Math.min(firstBadSv, t); }
  }
  if (dupTimes) issues.push({ kind: "dupRed", severity: "error", count: dupTimes, ids: [], timeMs: safeTime(firstDup) });
  if (badBpm) issues.push({ kind: "badBpm", severity: "error", count: badBpm, ids: [], timeMs: safeTime(firstBadBpm) });
  if (badSv) issues.push({ kind: "badSv", severity: "error", count: badSv, ids: [], timeMs: safeTime(firstBadSv) });
  if (negativeTimes) issues.push({ kind: "negativeTiming", severity: "error", count: negativeTimes, ids: [], timeMs: 0 });
  if (!hasRed) issues.push({ kind: "noRedLine", severity: "error", count: 1, ids: [], timeMs: 0 });

  // Unsnapped: first red line BPM + 1/4 beat grid, deviation > 3ms.
  const red = timingPoints.find((p) => p.uninherited && p.bpm > 0 && Number.isFinite(p.time));
  if (red) {
    const stepMs = 60000 / red.bpm / 4;
    const offIds: string[] = [];
    let firstOff = Infinity;
    for (const n of notes) {
      if (!Number.isFinite(n.startTime)) continue;
      const pos = (n.startTime - red.time) / stepMs;
      const dev = Math.abs(pos - Math.round(pos)) * stepMs;
      if (dev > 3) { offIds.push(n.id); firstOff = Math.min(firstOff, n.startTime); }
    }
    if (offIds.length) {
      issues.push({ kind: "unsnapped", severity: "warning", count: offIds.length, ids: offIds, timeMs: safeTime(firstOff) });
    }
  }

  // ---- metadata ------------------------------------------------------
  if (input.metadata) {
    const missing: string[] = [];
    for (const f of ["title", "artist", "creator", "version"] as const) {
      if (!(input.metadata[f] ?? "").trim()) missing.push(f);
    }
    if (missing.length) {
      issues.push({ kind: "metaMissing", severity: "warning", count: missing.length, ids: [], timeMs: 0, fields: missing });
    }
  }

  // ---- resources -----------------------------------------------------
  if (input.audioAvailable === false) {
    issues.push({ kind: "missingAudio", severity: "error", count: 1, ids: [], timeMs: 0 });
  }
  if (input.backgroundAvailable === false) {
    issues.push({ kind: "noBackground", severity: "info", count: 1, ids: [], timeMs: 0 });
  }
  const preview = input.previewTimeMs;
  const dur = input.audioDurationMs !== undefined && input.audioDurationMs !== null && input.audioDurationMs > 0 ? input.audioDurationMs : null;
  if (preview === undefined || !Number.isFinite(preview) || preview <= 0) {
    issues.push({ kind: "previewNotSet", severity: "warning", count: 1, ids: [], timeMs: 0 });
  } else if (dur !== null && preview > dur) {
    issues.push({ kind: "previewOutOfRange", severity: "warning", count: 1, ids: [], timeMs: safeTime(preview), params: { preview: formatMs(preview), duration: formatMs(dur) } });
  }
  if (dur !== null && notes.length) {
    let end = 0; let endId = "";
    for (const n of notes) {
      const e = n.endTime !== undefined && n.endTime > n.startTime ? n.endTime : n.startTime;
      if (Number.isFinite(e) && e > end) { end = e; endId = n.id; }
    }
    if (end > dur + 50) {
      issues.push({ kind: "notesBeyondAudio", severity: "warning", count: 1, ids: endId ? [endId] : [], timeMs: safeTime(end), params: { end: formatMs(end), duration: formatMs(dur) } });
    }
  }

  return issues;
}
