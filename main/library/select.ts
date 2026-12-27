import type { SongIndex } from "./index";
import type { SongDiff, SongSet } from "./model";

/** 一首歌与它的一个难度；用于把曲库摊平成难度列表。 */
export type SongDifficulty = { song: SongSet; diff: SongDiff };

const NO_SONGS: readonly SongSet[] = Object.freeze([]);

/** folder 是曲目主键，直接走索引。 */
export function findSongByFolder(index: SongIndex, folder: string): SongSet | undefined {
  return index.byFolder.get(folder);
}

/** 按歌手取组；未知歌手返回共享的空数组，不产生额外分配。 */
export function getSongsByArtist(index: SongIndex, artist: string): readonly SongSet[] {
  return index.byArtist.get(artist) ?? NO_SONGS;
}

/** 保持曲目顺序与难度顺序线性摊平。 */
export function flatDifficulties(sets: readonly SongSet[]): SongDifficulty[] {
  const result: SongDifficulty[] = [];
  for (let i = 0; i < sets.length; i++) {
    const song = sets[i];
    const diffs = song.diffs;
    for (let j = 0; j < diffs.length; j++) result.push({ song, diff: diffs[j] });
  }
  return result;
}
