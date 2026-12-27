import { isTextEntryTarget } from "../../shared/keyboardScope";
import { uid, type ManiaNote, type SnapDivisor, type TimingPoint } from "../types";
import { withoutNoteCollisions } from "./noteCollision";
import { patternToNotes, type PatternNote } from "./patterns";
import { snapTime } from "./timing";
import { t } from "../i18n/core";

export const NOTE_CLIP_DRAG_TYPE = "application/x-ciel-note-clip";

/** Place a dragged pattern so its left edge sits at `column` (clamped to fit), keeping its width. */
export function positionPatternForDrop(pattern: PatternNote[], column: number, keyCount: number): PatternNote[] | null {
  if (pattern.length === 0 || !Number.isInteger(column) || column < 0 || column >= keyCount) return null;
  let left = Infinity;
  let right = -Infinity;
  for (const note of pattern) {
    if (!Number.isInteger(note.column) || note.column < 0) return null;
    if (note.column < left) left = note.column;
    if (note.column > right) right = note.column;
  }
  const width = right - left + 1;
  if (width > keyCount) return null;
  const shift = Math.min(column, keyCount - width) - left;
  return pattern.map((note) => ({ ...note, column: note.column + shift }));
}

/** True when keyboard focus is in a control that consumes typed text (so paste shortcuts should leave it alone).
 *  A focused <select> is a dropdown, not a text field, and no longer blocks global shortcuts. */
export function isClipboardTextTarget(target: EventTarget | null): boolean {
  return isTextEntryTarget(target);
}

/** Snap a pasted pattern to the current time, convert it, drop out-of-range and overlapping notes, and build the status message. */
export function prepareNotePaste(
  pattern: PatternNote[],
  currentTime: number,
  keyCount: number,
  timingPoints: TimingPoint[],
  snapDivisor: SnapDivisor,
  existing: ManiaNote[],
  bounds: { lo: number; hi: number },
) {
  const base = snapTime(currentTime, timingPoints, snapDivisor);
  const candidates = patternToNotes(pattern, base, keyCount, timingPoints);
  const inBounds = candidates.filter(
    (note) => note.startTime >= bounds.lo - 0.5 && (note.endTime ?? note.startTime) <= bounds.hi + 0.5,
  );
  const notes = withoutNoteCollisions(inBounds, existing);

  const skipped: string[] = [];
  const droppedByKeys = pattern.length - candidates.length;
  if (droppedByKeys > 0) skipped.push(t("paste.skippedKeyCount", { count: droppedByKeys }));
  const droppedByBounds = candidates.length - inBounds.length;
  if (droppedByBounds > 0) skipped.push(t("paste.skippedBounds", { count: droppedByBounds }));
  const droppedByOverlap = inBounds.length - notes.length;
  if (droppedByOverlap > 0) skipped.push(t("paste.skippedOverlap", { count: droppedByOverlap }));

  const headline = notes.length ? t("paste.pasted", { count: notes.length }) : t("paste.nothing");
  const message = skipped.length ? headline + " " + t("paste.skipped", { list: skipped.join("; ") }) : headline;
  return { candidates, notes, message };
}

export function uniqueDifficultyName(base: string, taken: Iterable<string>): string {
  const used = new Set(Array.from(taken, (name) => name.trim().toLowerCase()));
  if (!used.has(base.trim().toLowerCase())) return base;
  for (let suffix = 2; suffix < 1000; suffix++) {
    const candidate = base + " " + suffix;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return base + " " + uid("d");
}

export interface CopiedDifficulty {
  id: string;
  name: string;
  keyCount: number;
  notes: ManiaNote[];
  timingPoints: TimingPoint[];
  beatmapId?: string;
  audioFilename?: string;
  backgroundFilename?: string;
  videoFilename?: string;
  videoOffsetMs?: number;
}

/** Import a difficulty copied from another beatmap: fresh ids, no beatmap id, a unique name, and only assets that exist here. */
export function adoptCopiedDifficulty(
  source: CopiedDifficulty,
  target: {
    existingNames: Iterable<string>;
    audioFilenames: string[];
    backgroundFilenames: string[];
    videoFilenames: string[];
    base?: Pick<CopiedDifficulty, "audioFilename" | "backgroundFilename">;
  },
): CopiedDifficulty {
  const preference = (wanted: string | undefined, fallback: string | undefined, available: string[]): string | undefined => {
    if (wanted && available.includes(wanted)) return wanted;
    if (fallback && available.includes(fallback)) return fallback;
    if (available.length === 1) return available[0];
    return undefined;
  };
  const keepVideo = !!source.videoFilename && target.videoFilenames.includes(source.videoFilename);
  return {
    ...source,
    id: uid("diff"),
    name: uniqueDifficultyName(source.name, target.existingNames),
    beatmapId: undefined,
    audioFilename: preference(source.audioFilename, target.base?.audioFilename, target.audioFilenames),
    backgroundFilename: preference(source.backgroundFilename, target.base?.backgroundFilename, target.backgroundFilenames),
    videoFilename: keepVideo ? source.videoFilename : undefined,
    videoOffsetMs: keepVideo ? source.videoOffsetMs : undefined,
    timingPoints: source.timingPoints.map((point) => ({ ...point, id: uid("tp") })),
    notes: source.notes.map((note) => ({ ...note, id: uid("n") })),
  };
}
