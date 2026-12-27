import { uid, type ManiaNote, type TimingPoint } from "../types";
import { beatsBetween, timeAtBeatOffset, toStableTick } from "./timing";

/** A clipboard note: time relative to the first note of the pattern, plus its beat position for tempo-aware paste. */
export type PatternNote = {
  column: number;
  startTime: number;
  endTime?: number;
  beat?: number;
  endBeat?: number;
  hitSound?: number;
  sampleSet?: number;
  additionSet?: number;
  sampleIndex?: number;
  sampleVolume?: number;
  sampleFile?: string;
};

type Sounded = Pick<Partial<ManiaNote>, "hitSound" | "sampleSet" | "additionSet" | "sampleIndex" | "sampleVolume" | "sampleFile">;

/** Copy the optional sound fields so a pattern keeps its hitsounds. */
function soundFields(note: Sounded): Partial<PatternNote> {
  return {
    hitSound: note.hitSound,
    sampleSet: note.sampleSet,
    additionSet: note.additionSet,
    sampleIndex: note.sampleIndex,
    sampleVolume: note.sampleVolume,
    sampleFile: note.sampleFile,
  };
}

/** Absolute-time notes to a pattern anchored at its earliest note. */
export function notesToPattern(notes: ManiaNote[], points: TimingPoint[]): PatternNote[] {
  if (notes.length === 0) return [];
  let anchor = Number.POSITIVE_INFINITY;
  for (const note of notes) anchor = Math.min(anchor, note.startTime);
  const pattern: PatternNote[] = notes.map((note) => {
    const entry: PatternNote = {
      column: note.column,
      startTime: note.startTime - anchor,
      beat: beatsBetween(anchor, note.startTime, points),
      ...soundFields(note),
    };
    if (note.endTime !== undefined) {
      entry.endTime = note.endTime - anchor;
      entry.endBeat = beatsBetween(anchor, note.endTime, points);
    }
    return entry;
  });
  pattern.sort((a, b) => a.startTime - b.startTime || a.column - b.column);
  return pattern;
}

/** Pattern to notes on the current difficulty; beat positions win when present, milliseconds otherwise. */
export function patternToNotes(pattern: PatternNote[], baseTime: number, keyCount: number, points: TimingPoint[]): ManiaNote[] {
  const playable = pattern.filter((note) => note.column >= 0 && note.column < keyCount);
  return playable.map((note) => {
    const startTime = note.beat === undefined
      ? note.startTime + baseTime
      : toStableTick(timeAtBeatOffset(baseTime, note.beat, points));
    let tail: number | undefined;
    if (note.endBeat !== undefined) tail = toStableTick(timeAtBeatOffset(baseTime, note.endBeat, points));
    else if (note.endTime !== undefined) tail = note.endTime + baseTime;
    const placed: ManiaNote = {
      id: uid("n"),
      column: note.column,
      startTime,
      endTime: tail !== undefined && tail > startTime ? tail : undefined,
      ...soundFields(note),
    };
    return placed;
  });
}

export const patternKeySpan = (pattern: PatternNote[]): number =>
  pattern.reduce((widest, note) => Math.max(widest, note.column + 1), 0);

const SNAP_CHOICES = [1, 2, 3, 4, 6, 8, 12, 16];

/** The coarsest snap grid that holds every beat in the pattern, or null when it is not grid-aligned. */
export function patternSnap(pattern: PatternNote[]): number | null {
  let finest = 1;
  let spansBeats = false;
  for (const note of pattern) {
    const positions = note.endBeat === undefined ? [note.beat] : [note.beat, note.endBeat];
    for (const beat of positions) {
      if (beat === undefined) return null;
      if (Math.abs(beat) > 0.01) spansBeats = true;
      let fit = 0;
      for (const grid of SNAP_CHOICES) {
        if (Math.abs(beat * grid - Math.round(beat * grid)) <= 0.01 * grid) {
          fit = grid;
          break;
        }
      }
      if (fit === 0) return null;
      if (fit > finest) finest = fit;
    }
  }
  return spansBeats ? finest : null;
}

export const formatSnap = (divisor: number): string => "1/" + divisor;
