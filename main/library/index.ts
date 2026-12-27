import type { SongSet } from "./model";

/**
 * 一次性构建的只读查询索引。
 * all 是输入数组的浅拷贝；其余各表均为 O(1) 平均查找。
 */
export type SongIndex = {
  all: readonly SongSet[];
  byFolder: ReadonlyMap<string, SongSet>;
  byArtist: ReadonlyMap<string, readonly SongSet[]>;
  /** folder -> 预先拼好并小写化的检索文本 */
  searchText: ReadonlyMap<string, string>;
  /** folder -> 该曲目所有难度里的最大键数（无难度按 0），供 sortSongs(keys) 直接使用 */
  maxKeys: ReadonlyMap<string, number>;
  /** folder -> 该曲目出现过的全部键数，供按键数过滤直接 O(1) 查找 */
  keyCounts: ReadonlyMap<string, ReadonlySet<number>>;
  /** 有可用音频的 folder：song.audio 或任一难度的 audio 为非空字符串 */
  hasAudio: ReadonlySet<string>;
  /** 有背景/封面的 folder：song.cover 或任一难度的 bg 为非空字符串 */
  hasBackground: ReadonlySet<string>;
};

/**
 * 单次遍历建立全部索引，不修改输入数组。
 * - byFolder：folder 唯一，重复项后者覆盖前者；
 * - byArtist：按原始 artist 字符串分组，组内保持输入顺序；
 * - searchText：小写的 title / artist / creator / folder / 各难度 name，换行分隔。
 * - maxKeys / keyCounts / hasAudio / hasBackground 与其它表同一次遍历算出，不额外扫描。
 */
export function buildSongIndex(sets: readonly SongSet[]): SongIndex {
  const all = sets.slice();
  const byFolder = new Map<string, SongSet>();
  const byArtist = new Map<string, SongSet[]>();
  const searchText = new Map<string, string>();
  const maxKeys = new Map<string, number>();
  const keyCounts = new Map<string, Set<number>>();
  const hasAudio = new Set<string>();
  const hasBackground = new Set<string>();

  for (let i = 0; i < all.length; i++) {
    const song = all[i];
    byFolder.set(song.folder, song);

    let group = byArtist.get(song.artist);
    if (group === undefined) {
      group = [];
      byArtist.set(song.artist, group);
    }
    group.push(song);

    // 换行分隔，免得某个字段的结尾和下一个字段的开头拼出假命中。
    const parts: string[] = [song.title, song.artist, song.creator, song.folder];
    const diffs = song.diffs;
    let max = 0;
    let audio = nonEmpty(song.audio);
    let background = nonEmpty(song.cover);
    const counts = new Set<number>();
    for (let j = 0; j < diffs.length; j++) {
      const diff = diffs[j];
      parts.push(diff.name);
      counts.add(diff.keys);
      if (diff.keys > max) max = diff.keys;
      if (nonEmpty(diff.audio)) audio = true;
      if (nonEmpty(diff.bg)) background = true;
    }
    searchText.set(song.folder, parts.join("\n").toLowerCase());
    maxKeys.set(song.folder, max);
    keyCounts.set(song.folder, counts);
    if (audio) hasAudio.add(song.folder);
    if (background) hasBackground.add(song.folder);
  }

  return { all, byFolder, byArtist, searchText, maxKeys, keyCounts, hasAudio, hasBackground };
}

function nonEmpty(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

export { querySongs } from "./query";
export type { SongQuery } from "./query";
export { sortSongs } from "./sort";
export type { SongSortKey } from "./sort";
export { findSongByFolder, getSongsByArtist, flatDifficulties } from "./select";
export type { SongDifficulty } from "./select";
export { parseOsuFile, buildImportedSongSets, mergeImportedSets, baseName, MAX_OSU_BYTES } from "./import";
export type { OsuImportFile, ParsedOsu, OsuParseResult, ImportSkipped, ImportSummary, MergeImportResult } from "./import";
export type { SongSet, SongDiff, Diff } from "./model";
