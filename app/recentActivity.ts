/** 最近播放（最多 50 条，按音频去重）与最近在 App 内编辑过的时间；都走 storage 门面持久化。 */
import { STORAGE_KEYS, readJSON, writeJSON } from "./storage";

export const RECENT_PLAYED_LIMIT = 50;

export type RecentPlayedEntry = { id: string; audioKey: string; at: number };

function audioKeyOf(track: { id: string; audioUrl?: string | null }): string {
  const url = (track.audioUrl ?? "").trim();
  return url !== "" ? url : "id:" + track.id;
}

export function loadRecentPlayed(): RecentPlayedEntry[] {
  const raw = readJSON<unknown>(STORAGE_KEYS.recentPlayed, []);
  if (!Array.isArray(raw)) return [];
  const out: RecentPlayedEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== "string" || rec.id === "" || typeof rec.audioKey !== "string") continue;
    if (seen.has(rec.audioKey)) continue;
    seen.add(rec.audioKey);
    out.push({ id: rec.id, audioKey: rec.audioKey, at: typeof rec.at === "number" && Number.isFinite(rec.at) ? rec.at : 0 });
    if (out.length >= RECENT_PLAYED_LIMIT) break;
  }
  return out;
}

/** 把刚播放的 track 记到最前（同 audioKey 或同 id 的旧记录先去掉），只保留最近 50 条。 */
export function rememberPlayed(list: RecentPlayedEntry[], track: { id: string; audioUrl?: string | null }, at: number = Date.now()): RecentPlayedEntry[] {
  const key = audioKeyOf(track);
  const head = list[0];
  if (head && head.id === track.id && head.audioKey === key) return list;
  const rest = list.filter((e) => e.id !== track.id && e.audioKey !== key);
  return [{ id: track.id, audioKey: key, at }, ...rest].slice(0, RECENT_PLAYED_LIMIT);
}

export function saveRecentPlayed(list: readonly RecentPlayedEntry[]): boolean {
  return writeJSON(STORAGE_KEYS.recentPlayed, list);
}

export type RecentEdits = Record<string, number>;

export function loadRecentEdits(): RecentEdits {
  const raw = readJSON<unknown>(STORAGE_KEYS.recentEdits, {});
  const out: RecentEdits = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [folder, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "number" && Number.isFinite(value)) out[folder] = value;
  }
  return out;
}

export function rememberEdit(map: Readonly<RecentEdits>, folder: string, at: number = Date.now()): RecentEdits {
  return { ...map, [folder]: at };
}

export function saveRecentEdits(map: Readonly<RecentEdits>): boolean {
  return writeJSON(STORAGE_KEYS.recentEdits, map);
}
