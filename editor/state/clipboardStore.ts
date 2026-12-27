import { useSyncExternalStore } from "react";
import type { PatternNote } from "../lib/patterns";
export type NoteClip = { kind: "notes"; id: string; notes: PatternNote[]; timestamp?: string };
export type DifficultyClip = { kind: "difficulty"; id: string; difficulty: { id: string; name: string; keyCount: number }; source?: string; meta?: unknown; assets?: unknown[] };
export type ClipEntry = NoteClip | DifficultyClip;
export type ClipboardState = { activeId: string | null; entries: ClipEntry[] };
/** 只读预览里的剪贴板：只在内存里保留最近几次复制（不落盘、无素材）。 */
const EMPTY: ClipboardState = { activeId: null, entries: [] };
let state: ClipboardState = EMPTY;
const listeners = new Set<() => void>();
function commit(next: ClipboardState) { state = next; for (const fn of listeners) fn(); }
export function getClipboard(): ClipboardState { return state; }
export function activeClip(from: ClipboardState = state): ClipEntry | null {
  return from.entries.find((e) => e.id === from.activeId) ?? null;
}
export function pushClip(entry: ClipEntry) {
  commit({ activeId: entry.id, entries: [entry, ...state.entries.filter((e) => e.id !== entry.id)].slice(0, 8) });
}
export function selectClip(id: string) {
  if (state.activeId === id || !state.entries.some((e) => e.id === id)) return;
  commit({ ...state, activeId: id });
}
export function clearClipboard() { commit(EMPTY); }
export function subscribeClipboard(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function useClipboard(): ClipboardState { return useSyncExternalStore(subscribeClipboard, getClipboard, () => EMPTY); }
