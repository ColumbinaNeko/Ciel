import type { SongIndex } from "./index";
import type { SongSet } from "./model";
import { setKey } from "../../app/setIdentity";

/**
 * 曲库过滤条件：
 * - text：忽略大小写的多词子串匹配，所有词都命中才算命中；
 * - keys：只看含该键数的曲目，0 或省略表示不按键数过滤；
 * - likedOnly：仅保留 liked 集合中出现的身份键（来源 + 曲库指纹 + folder；见 app/setIdentity.ts）。
 * - hasAudio / hasBackground：为 true 时仅保留声明了对应资源的曲目（audio / cover 或 diff.bg 非空）。
 * 以上条件全部按 AND 组合，任意子集可同时使用；缺省/false 的条件不参与过滤。
 */
export type SongQuery = {
  text?: string;
  keys?: number | 0;
  likedOnly?: boolean;
  liked?: ReadonlySet<string>;
  /** 仅保留有音频的曲目；false 或省略不过滤。 */
  hasAudio?: boolean;
  /** 仅保留有背景（封面）的曲目；false 或省略不过滤。 */
  hasBackground?: boolean;
};

/** 用预建索引做单趟过滤：每首歌最多一次检索文本查询，不在循环里分配中间数组。 */
export function querySongs(index: SongIndex, q: SongQuery): SongSet[] {
  const rawText = q.text;
  const normalized = rawText ? rawText.trim().toLowerCase() : "";
  const tokens = normalized.length > 0 ? normalized.split(/\s+/) : null;
  const keys = q.keys;
  const filterByKeys = keys !== undefined && keys !== 0;
  const likedOnly = q.likedOnly === true;
  const liked = q.liked;
  const audioOnly = q.hasAudio === true;
  const backgroundOnly = q.hasBackground === true;
  const result: SongSet[] = [];

  for (let i = 0; i < index.all.length; i++) {
    const song = index.all[i];

    if (likedOnly && !(liked !== undefined && liked.has(setKey(song)))) continue;
    if (audioOnly && !index.hasAudio.has(song.folder)) continue;
    if (backgroundOnly && !index.hasBackground.has(song.folder)) continue;

    if (filterByKeys) {
      // keyCounts 在索引构建时已收集全部难度键数，这里是一次哈希查找。
      const counts = index.keyCounts.get(song.folder);
      if (counts === undefined || !counts.has(keys)) continue;
    }

    if (tokens !== null) {
      const haystack = index.searchText.get(song.folder);
      if (haystack === undefined) continue;
      let matched = true;
      for (let t = 0; t < tokens.length; t++) {
        if (!haystack.includes(tokens[t])) {
          matched = false;
          break;
        }
      }
      if (!matched) continue;
    }

    result.push(song);
  }

  return result;
}
