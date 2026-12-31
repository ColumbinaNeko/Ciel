/** 曲库浏览状态（视图/搜索/筛选/排序/布局）与可见集合推导：过滤掉无可用音频的难度后再排序。 */
import { defaultDescending } from "../../main/library/sort";
import { useMemo, useState } from "react";
import type { SongSet } from "../contracts/model";
import { setKey } from "../setIdentity";
import { buildSongIndex, querySongs, sortSongs, type SongSortKey } from "../../main/library";

export type View = "songs" | "albums" | "artists" | "queue" | "packs" | "diffs" | "recent" | "liked" | "playlist";
export type SortChoice = "default" | SongSortKey;
export type LibraryLayout = "detailed" | "compact" | "grid";
type SongIndex = ReturnType<typeof buildSongIndex>;

export function useLibraryFilters(index: SongIndex, favs: ReadonlySet<string>, recentEdits: Readonly<Record<string, number>> = {}) {
  const [view, setView] = useState<View>("packs");
  const [query, setQuery] = useState("");
  const [keyFilter, setKeyFilter] = useState<number>(0);
  const [favOnly, setFavOnly] = useState(false);
  const [hasBgOnly, setHasBgOnly] = useState(false);
  const [hasAudioOnly, setHasAudioOnly] = useState(false);
  const [sortKey, selectSort] = useState<SortChoice>("default");
  const [descending, setDescending] = useState(false);
  const setSortKey = (key: SortChoice) => {
    selectSort(key);
    setDescending(defaultDescending(key));
  };
  const [layout, setLayout] = useState<LibraryLayout>("detailed");
  const candidates = useMemo(() => {
    const filtered = querySongs(index, {
      text: query, keys: keyFilter,
      likedOnly: favOnly || view === "liked", liked: favs,
      hasAudio: hasAudioOnly, hasBackground: hasBgOnly,
    });
    // 主界面只展示带可用音频的难度：扫描照常，无音频的难度/曲目集不列出。
    const playable = filtered
      .map(song => song.diffs.every(d => d.audio)
        ? song
        : { ...song, diffs: song.diffs.filter(d => d.audio) })
      .filter((song) => song.diffs.length > 0);
    // 最近编辑 = 在这个 App 的编辑器里保存过的谱面（按保存时间倒序），不是文件修改时间。
    if (view === "recent") {
      return playable
        .filter((song) => Object.prototype.hasOwnProperty.call(recentEdits, setKey(song)))
        .sort((a, b) => recentEdits[setKey(b)] - recentEdits[setKey(a)]);
    }
    return playable;
  }, [index, query, view, keyFilter, favOnly, favs, hasAudioOnly, hasBgOnly, recentEdits]);
  const visible = useMemo(() => {
    const key = sortKey === "default" && view === "artists" ? "artist" : sortKey;
    return key === "default" ? candidates : sortSongs(candidates, key, index, descending);
  }, [candidates, view, sortKey, index, descending]);
  const artistGroups = useMemo(() => {
    if (view !== "artists") return [];
    const groups = new Map<string, SongSet[]>();
    for (const song of visible) {
      let group = groups.get(song.artist);
      if (!group) { group = []; groups.set(song.artist, group); }
      group.push(song);
    }
    return [...groups.entries()];
  }, [visible, view]);
  return { view, setView, query, setQuery, keyFilter, setKeyFilter, favOnly, setFavOnly, hasBgOnly, setHasBgOnly, hasAudioOnly, setHasAudioOnly, sortKey, setSortKey, descending, setDescending, layout, setLayout, visible, artistGroups };
}
