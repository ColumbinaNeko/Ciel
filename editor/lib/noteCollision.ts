import type { ManiaNote } from "../types";

/** End of the occupied interval; a zero-length tail is treated as the start time. */
const occupiedUntil = (note: ManiaNote): number =>
  note.endTime !== undefined && note.endTime > note.startTime ? note.endTime : note.startTime;

/** Two notes conflict when they share a column and their intervals overlap; a note never conflicts with itself. */
export function notesCollide(a: ManiaNote, b: ManiaNote): boolean {
  if (a.id === b.id || a.column !== b.column) return false;
  if (a.startTime === b.startTime) return true;
  return a.startTime < occupiedUntil(b) && b.startTime < occupiedUntil(a);
}

export const hasNoteCollision = (note: ManiaNote, existing: ManiaNote[]): boolean =>
  existing.some((other) => notesCollide(note, other));

/** Whole-set overlap check: sort each column once and keep track of the furthest occupied point. */
export function hasNoteCollisions(notes: ManiaNote[]): boolean {
  const columns = new Map<number, ManiaNote[]>();
  for (const note of notes) {
    const lane = columns.get(note.column);
    if (lane) lane.push(note);
    else columns.set(note.column, [note]);
  }
  for (const lane of columns.values()) {
    lane.sort((a, b) => a.startTime - b.startTime || occupiedUntil(b) - occupiedUntil(a));
    let previousStart = -Infinity;
    let busyUntil = -Infinity;
    for (const note of lane) {
      if (note.startTime === previousStart || note.startTime < busyUntil) return true;
      previousStart = note.startTime;
      busyUntil = Math.max(busyUntil, occupiedUntil(note));
    }
  }
  return false;
}

/** Incoming notes that neither hit an existing note nor an earlier incoming one. */
export function withoutNoteCollisions(incoming: ManiaNote[], existing: ManiaNote[]): ManiaNote[] {
  const accepted: ManiaNote[] = [];
  for (const note of incoming) {
    if (hasNoteCollision(note, existing) || hasNoteCollision(note, accepted)) continue;
    accepted.push(note);
  }
  return accepted;
}

export type NotePlacement = { kind: "add" } | { kind: "replace"; replaced: ManiaNote } | { kind: "blocked" };

/** Decide how a note would land: free add, replacement of the single note at the same instant, or blocked. */
export function placementFor(note: ManiaNote, existing: ManiaNote[]): NotePlacement {
  const conflicts = existing.filter((other) => other.column === note.column && notesCollide(note, other));
  if (conflicts.length === 0) return { kind: "add" };
  if (conflicts.length === 1 && Math.abs(conflicts[0].startTime - note.startTime) < 1) {
    return { kind: "replace", replaced: conflicts[0] };
  }
  return { kind: "blocked" };
}
