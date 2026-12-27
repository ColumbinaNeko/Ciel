import type { ManiaNote, TimingPoint } from "../types";
import { toStableTick } from "./timing";

export type OsuTimestamp = { time: number; notes: { time: number; column: number }[] };

const CLOCK_PART = (value: number, width: number): string => String(value).padStart(width, "0");

/** osu! editor clock: mm:ss:mmm, with a leading minus for negative times. */
export function formatOsuClock(ms: number): string {
  const negative = ms < 0;
  const whole = Math.floor(Math.abs(ms));
  const minutes = Math.floor(whole / 60000);
  const seconds = Math.floor(whole / 1000) % 60;
  const millis = whole % 1000;
  return (negative ? "-" : "") + CLOCK_PART(minutes, 2) + ":" + CLOCK_PART(seconds, 2) + ":" + CLOCK_PART(millis, 3);
}

/** Text osu! puts on the clipboard for the selected notes, or null when nothing is selected. */
export function formatOsuTimestamp(notes: ManiaNote[]): string | null {
  if (notes.length === 0) return null;
  const entries = notes
    .map((note) => ({ time: Math.max(0, Math.round(note.startTime)), column: note.column }))
    .sort((a, b) => a.time - b.time || a.column - b.column);
  const list = entries.map((entry) => entry.time + "|" + entry.column).join(",");
  return formatOsuClock(entries[0].time) + " (" + list + ") - ";
}

export const osuEditLink = (timestamp: string): string =>
  "osu://edit/" + timestamp.trim().replace(/\s+-$/, "").replace(/ /g, "%20");

const STAMP_PATTERN = /^(\d{2,}):([0-5]\d)[:.](\d{3})(?:\s*\(([^)]*)\))?/;
const NOTE_PAIR = /^(\d+)\|(\d+)$/;
const OSU_LINK = /^osu:\/\/edit\/(.*)$/is;

/** Parse the editor clock, optionally followed by "(ms|column,...)" and optionally wrapped in an osu://edit link. */
export function parseOsuTimestamp(input: string): OsuTimestamp | null {
  let text = input.trim();
  const linked = OSU_LINK.exec(text);
  if (linked) {
    try {
      text = decodeURIComponent(linked[1]);
    } catch {
      text = linked[1].replace(/%20/g, " ");
    }
  }
  const head = STAMP_PATTERN.exec(text);
  if (!head) return null;
  const time = Number(head[1]) * 60000 + Number(head[2]) * 1000 + Number(head[3]);
  const notes: OsuTimestamp["notes"] = [];
  for (const piece of (head[4] ?? "").split(",")) {
    const pair = NOTE_PAIR.exec(piece.trim());
    if (pair) notes.push({ time: Number(pair[1]), column: Number(pair[2]) });
  }
  return { time, notes };
}

/** Notes named by a timestamp, matched by column and either rounded milliseconds or the stable tick. */
export function notesAtOsuTimestamp(stamp: OsuTimestamp, notes: ManiaNote[], points: TimingPoint[]): ManiaNote[] {
  if (stamp.notes.length === 0) return [];
  const wanted = new Set<string>();
  let low = Infinity;
  let high = -Infinity;
  for (const entry of stamp.notes) {
    wanted.add(entry.column + ":" + entry.time);
    if (entry.time < low) low = entry.time;
    if (entry.time > high) high = entry.time;
  }
  return notes.filter((note) => {
    if (note.startTime < low - 2 || note.startTime > high + 2) return false;
    const rounded = note.column + ":" + Math.round(note.startTime);
    const tick = note.column + ":" + toStableTick(note.startTime, points);
    return wanted.has(rounded) || wanted.has(tick);
  });
}