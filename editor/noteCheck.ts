/** 编辑中音符的基础检查（自己实现；只覆盖编辑器能直接判断的几类问题，不是完整 AiMod）。 */
import type { ManiaNote } from "./types";
import type { ChartStats } from "./osu";
import { t } from "./i18n/core";

export type NoteIssueKind = "unsorted" | "overlap" | "column" | "badTime" | "shortHold";

export type NoteIssue = {
  kind: NoteIssueKind;
  title: string;
  detail: string;
  /** 涉及的问题音符数量。 */
  count: number;
  ids: string[];
  /** 首个问题所在时间，供跳转使用（毫秒，非负）。 */
  timeMs: number;
};

function safeTime(ms: number): number {
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms)) : 0;
}

const occupiedUntil = (note: ManiaNote): number =>
  note.endTime !== undefined && note.endTime > note.startTime ? note.endTime : note.startTime;

/** 列出基础检查结果；没有问题时返回空数组。 */
export function checkNotes(notes: readonly ManiaNote[], keyCount: number): NoteIssue[] {
  const issues: NoteIssue[] = [];

  // 未排序：按当前数组顺序只看开始时间是否单调不减。
  const unsortedIds: string[] = [];
  let firstUnsortedTime = Infinity;
  let previousStart = -Infinity;
  for (const note of notes) {
    if (note.startTime < previousStart) {
      unsortedIds.push(note.id);
      firstUnsortedTime = Math.min(firstUnsortedTime, note.startTime);
    }
    previousStart = Math.max(previousStart, note.startTime);
  }
  if (unsortedIds.length > 0) {
    issues.push({
      kind: "unsorted",
      title: t("mapCheck.unsorted.title"),
      detail: t("mapCheck.unsorted.detail"),
      count: unsortedIds.length,
      ids: unsortedIds,
      timeMs: safeTime(firstUnsortedTime),
    });
  }

  // 同列重叠：按列分组，与同列较早的音符比较；相接不算重叠，同刻重复算。
  const lanes = new Map<number, ManiaNote[]>();
  for (const note of notes) {
    let lane = lanes.get(note.column);
    if (!lane) { lane = []; lanes.set(note.column, lane); }
    lane.push(note);
  }
  const overlapIds: string[] = [];
  let firstOverlapTime = Infinity;
  for (const lane of lanes.values()) {
    const sorted = [...lane].sort(
      (a, b) => a.startTime - b.startTime || occupiedUntil(b) - occupiedUntil(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    let laneStart = -Infinity;
    let busyUntil = -Infinity;
    for (const note of sorted) {
      if (note.startTime === laneStart || note.startTime < busyUntil) {
        overlapIds.push(note.id);
        firstOverlapTime = Math.min(firstOverlapTime, note.startTime);
      }
      laneStart = note.startTime;
      busyUntil = Math.max(busyUntil, occupiedUntil(note));
    }
  }
  if (overlapIds.length > 0) {
    issues.push({
      kind: "overlap",
      title: t("mapCheck.overlap.title"),
      detail: t("mapCheck.overlap.detail"),
      count: overlapIds.length,
      ids: overlapIds,
      timeMs: safeTime(firstOverlapTime),
    });
  }

  // 列越界：不在 0..keyCount-1 的整数列。
  const columnIds: string[] = [];
  let firstColumnTime = Infinity;
  for (const note of notes) {
    if (!Number.isInteger(note.column) || note.column < 0 || note.column >= keyCount) {
      columnIds.push(note.id);
      firstColumnTime = Math.min(firstColumnTime, note.startTime);
    }
  }
  if (columnIds.length > 0) {
    issues.push({
      kind: "column",
      title: t("mapCheck.column.title"),
      detail: t("mapCheck.column.detail", { max: Math.max(0, keyCount - 1) }),
      count: columnIds.length,
      ids: columnIds,
      timeMs: safeTime(firstColumnTime),
    });
  }

  // 时间无效：开始时间不是有限非负数，或长条结束时间不晚于开始时间。
  const badTimeIds: string[] = [];
  let firstBadTime = Infinity;
  for (const note of notes) {
    const badStart = !Number.isFinite(note.startTime) || note.startTime < 0;
    const badEnd = note.endTime !== undefined && (!Number.isFinite(note.endTime) || !Number.isFinite(note.startTime) || note.endTime <= note.startTime);
    if (badStart || badEnd) {
      badTimeIds.push(note.id);
      firstBadTime = Math.min(firstBadTime, note.startTime);
    }
  }
  if (badTimeIds.length > 0) {
    issues.push({
      kind: "badTime",
      title: t("mapCheck.badTime.title"),
      detail: t("mapCheck.badTime.detail"),
      count: badTimeIds.length,
      ids: badTimeIds,
      timeMs: safeTime(firstBadTime),
    });
  }

  // 长条过短：LN 长度不足 50ms，手感几乎等同于单点（Mapset Verifier 风格的长度检查之一）。
  const shortHoldIds: string[] = [];
  let firstShortHoldTime = Infinity;
  for (const note of notes) {
    if (note.endTime === undefined) continue;
    const length = note.endTime - note.startTime;
    if (length >= 0 && length < 50) { shortHoldIds.push(note.id); firstShortHoldTime = Math.min(firstShortHoldTime, note.startTime); }
  }
  if (shortHoldIds.length > 0) {
    issues.push({ kind: "shortHold", title: t("mapCheck.shortHold.title"), detail: t("mapCheck.shortHold.detail"), count: shortHoldIds.length, ids: shortHoldIds, timeMs: safeTime(firstShortHoldTime) });
  }

  return issues;
}

/** 从编辑后的 ManiaNote[] 计算状态条统计（与 chartStats 的口径一致）。 */
export function notesStats(notes: readonly ManiaNote[]): ChartStats {
  const count = notes.length;
  if (count === 0) {
    return { count: 0, lnCount: 0, lnPercent: 0, firstMs: 0, lastMs: 0, lastEndMs: 0, spanMs: 0, avgNps: 0, peakNps: 0 };
  }
  let firstMs = Infinity;
  let lastMs = -Infinity;
  let lastEndMs = -Infinity;
  let lnCount = 0;
  for (const note of notes) {
    if (note.startTime < firstMs) firstMs = note.startTime;
    if (note.startTime > lastMs) lastMs = note.startTime;
    const end = note.endTime !== undefined && note.endTime > note.startTime ? note.endTime : note.startTime;
    if (end > lastEndMs) lastEndMs = end;
    if (note.endTime !== undefined && note.endTime > note.startTime) lnCount += 1;
  }
  const spanMs = Math.max(0, lastEndMs - firstMs);
  const avgNps = spanMs > 0 ? count / (spanMs / 1000) : 0;
  const byStart = [...notes].sort((a, b) => a.startTime - b.startTime || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let peakNps = 0;
  let left = 0;
  for (let right = 0; right < byStart.length; right++) {
    while (byStart[right].startTime - byStart[left].startTime > 1000) left++;
    if (right - left + 1 > peakNps) peakNps = right - left + 1;
  }
  return {
    count,
    lnCount,
    lnPercent: (lnCount / count) * 100,
    firstMs,
    lastMs,
    lastEndMs,
    spanMs,
    avgNps,
    peakNps,
  };
}
