import type { SongSet } from "./model";
import type { SongIndex } from "./index";

export type SongSortKey = "updated" | "name" | "artist" | "keys";

/**
 * 返回排好序的新数组，输入保持不动。
 * - updated：降序；
 * - name：title 的 localeCompare；
 * - artist：artist 的 localeCompare；
 * - keys：先单趟求出每首歌的最大键数，再按键数降序排。
 *   传入 index（或至少 { maxKeys }）时直接读 buildSongIndex 预计算的最大键数；
 *   没有索引的 folder 回退到现场扫描 diffs，结果与不传索引一致；
 * 并列项依靠 Array.prototype.sort 的稳定性保持原有相对顺序。
 */
export function sortSongs(sets: readonly SongSet[], key: SongSortKey, index?: Pick<SongIndex, "maxKeys">): SongSet[] {
  const count = sets.length;
  if (count === 0) return [];

  if (key === "keys") {
    // 装饰再排序：优先读索引里预计算好的最大键数；缺索引的曲目才现场扫 diffs。
    const cached = index?.maxKeys;
    const ranked: { song: SongSet; maxKeys: number }[] = new Array(count);
    for (let i = 0; i < count; i++) {
      const song = sets[i];
      let maxKeys = cached?.get(song.folder);
      if (maxKeys === undefined) {
        maxKeys = 0;
        const diffs = song.diffs;
        for (let j = 0; j < diffs.length; j++) {
          const value = diffs[j].keys;
          if (value > maxKeys) maxKeys = value;
        }
      }
      ranked[i] = { song, maxKeys };
    }
    ranked.sort((a, b) => b.maxKeys - a.maxKeys);
    const ordered: SongSet[] = new Array(count);
    for (let i = 0; i < count; i++) ordered[i] = ranked[i].song;
    return ordered;
  }

  const ordered = sets.slice();
  if (key === "updated") {
    ordered.sort((a, b) => b.updated - a.updated);
  } else if (key === "name") {
    ordered.sort((a, b) => a.title.localeCompare(b.title));
  } else {
    ordered.sort((a, b) => a.artist.localeCompare(b.artist));
  }
  return ordered;
}
