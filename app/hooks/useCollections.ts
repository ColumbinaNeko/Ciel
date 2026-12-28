/** 歌单 / 收藏状态：经 ref 读最新值，修改后同步写入 storage 门面。 */
import { useCallback, useRef, useState } from "react";
import { PLAYLISTS_KEY, parsePlaylists, type Playlist } from "../../main/playlists";
import { STORAGE_KEYS, readStorage, writeJSON } from "../storage";

function readFavs(raw: string | null): Set<string> {
  try {
    const data: unknown = JSON.parse(raw || "[]");
    return new Set(Array.isArray(data) ? data.filter((x): x is string => typeof x === "string") : []);
  } catch { return new Set(); }
}
function loadFavs(): Set<string> {
  try { return readFavs(readStorage(STORAGE_KEYS.favs)); } catch { return new Set(); }
}
function loadPlaylists(): Playlist[] {
  try { return parsePlaylists(readStorage(PLAYLISTS_KEY)); } catch { return []; }
}

export function useCollections() {
  const [favs, setFavs] = useState<Set<string>>(loadFavs);
  const [playlists, setPlaylists] = useState<Playlist[]>(loadPlaylists);
  const playlistsRef = useRef(playlists); playlistsRef.current = playlists;
  const favsRef = useRef(favs); favsRef.current = favs;
  const commitPlaylists = useCallback((next: Playlist[]): boolean => {
    // 先持久化成功再更新内存 UI；写失败（配额/事务中止）时保留旧歌单，避免界面与落盘不一致。
    if (!writeJSON(PLAYLISTS_KEY, next)) return false;
    playlistsRef.current = next;
    setPlaylists(next);
    return true;
  }, []);
  const mutatePlaylists = useCallback((fn: (prev: Playlist[]) => Playlist[]): boolean => {
    const prev = playlistsRef.current;
    const next = fn(prev);
    if (next === prev) return true;
    return commitPlaylists(next);
  }, [commitPlaylists]);
  const mutateFavs = (fn: (prev: Set<string>) => Set<string>): boolean => {
    const prev = favsRef.current;
    const next = fn(new Set(prev));
    if (!writeJSON(STORAGE_KEYS.favs, [...next])) return false;
    favsRef.current = next;
    setFavs(next);
    return true;
  };
  const toggleFavorite = (folder: string) => mutateFavs((prev) => { if (prev.has(folder)) prev.delete(folder); else prev.add(folder); return prev; });
  return { favs, favsRef, playlists, playlistsRef, commitPlaylists, mutatePlaylists, mutateFavs, toggleFavorite };
}
