/** 用户歌单：与曲库 folder 关联的本地数据，持久化在 localStorage。 */
import { translateApp } from "../app/i18n";
import { getAppLanguage } from "../shared/language";

export type Playlist = { id: string; name: string; folders: string[] };

export const PLAYLISTS_KEY = "ciel.playlists";
export const PLAYLIST_NAME_MAX = 60;

let idSeq = 0;
function makeId(): string {
  idSeq += 1;
  return "pl-" + Date.now().toString(36) + "-" + idSeq.toString(36) + Math.random().toString(36).slice(2, 6);
}

/** 歌单名归一：压掉首尾/连续空白并截断；空名返回空串（由调用方决定是否回退默认名）。 */
export function normalizePlaylistName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim().slice(0, PLAYLIST_NAME_MAX).trim();
}

/** 容错解析 localStorage 里的歌单 JSON：丢弃坏项、去重 id、folder 去重。 */
export function parsePlaylists(raw: string | null): Playlist[] {
  if (!raw) return [];
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(data)) return [];
  const out: Playlist[] = [];
  const seen = new Set<string>();
  for (const item of data) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === "string" && rec.id.length > 0 ? rec.id : null;
    const name = normalizePlaylistName(rec.name);
    if (!id || name.length === 0 || seen.has(id)) continue;
    const folders: string[] = [];
    if (Array.isArray(rec.folders)) {
      for (const f of rec.folders) if (typeof f === "string" && !folders.includes(f)) folders.push(f);
    }
    seen.add(id);
    out.push({ id, name, folders });
  }
  return out;
}

/** 下一个默认歌单名（新歌单 N），避开已有名称。 */
export function nextPlaylistName(playlists: readonly Playlist[]): string {
  const names = new Set(playlists.map((p) => p.name));
  const label = (n: number) => translateApp(getAppLanguage(), "playlist.defaultName", { n });
  let n = playlists.length + 1;
  while (names.has(label(n))) n += 1;
  return label(n);
}

/** 新建歌单：名称去空白；空名用默认名。返回新数组与新歌单。 */
export function createPlaylist(playlists: readonly Playlist[], rawName: string): { playlists: Playlist[]; playlist: Playlist } {
  const name = normalizePlaylistName(rawName) || nextPlaylistName(playlists);
  const playlist: Playlist = { id: makeId(), name, folders: [] };
  return { playlists: [...playlists, playlist], playlist };
}

/** 重命名；空名或未知 id 不生效（返回原数组引用）。 */
export function renamePlaylist(playlists: Playlist[], id: string, rawName: string): Playlist[] {
  const name = normalizePlaylistName(rawName);
  if (name.length === 0) return playlists;
  let changed = false;
  const next = playlists.map((p) => {
    if (p.id !== id || p.name === name) return p;
    changed = true;
    return { ...p, name };
  });
  return changed ? next : playlists;
}

/** 删除；未知 id 不生效。 */
export function deletePlaylist(playlists: Playlist[], id: string): Playlist[] {
  if (!playlists.some((p) => p.id === id)) return playlists;
  return playlists.filter((p) => p.id !== id);
}

/** 把曲目加入歌单（已在其中则不重复）。返回新数组；未变化时保持原引用。 */
export function addFolderToPlaylist(playlists: Playlist[], id: string, folder: string): Playlist[] {
  let changed = false;
  const next = playlists.map((p) => {
    if (p.id !== id || p.folders.includes(folder)) return p;
    changed = true;
    return { ...p, folders: [...p.folders, folder] };
  });
  return changed ? next : playlists;
}

/** 从歌单移出曲目（不在其中则不生效）。 */
export function removeFolderFromPlaylist(playlists: Playlist[], id: string, folder: string): Playlist[] {
  let changed = false;
  const next = playlists.map((p) => {
    if (p.id !== id || !p.folders.includes(folder)) return p;
    changed = true;
    return { ...p, folders: p.folders.filter((f) => f !== folder) };
  });
  return changed ? next : playlists;
}

/** 切换：不在歌单里就加入，已在就移出。 */
export function toggleFolderInPlaylist(playlists: Playlist[], id: string, folder: string): Playlist[] {
  const target = playlists.find((p) => p.id === id);
  if (!target) return playlists;
  return target.folders.includes(folder) ? removeFolderFromPlaylist(playlists, id, folder) : addFolderToPlaylist(playlists, id, folder);
}
