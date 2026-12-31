import type { SongSet } from "./model";
import type { SongIndex } from "./index";

export type SongSortKey = "updated" | "name" | "artist" | "creator" | "keys" | "bpm" | "od" | "spanMs" | "diffCount";

export function defaultDescending(key: SongSortKey | "default"): boolean {
  return key === "updated" || key === "keys" || key === "diffCount";
}

// Compute a set's numeric rank once. Missing metadata stays last in both directions.
function rank(song: SongSet, key: "keys" | "od" | "bpm" | "spanMs", index?: Pick<SongIndex, "maxKeys">) {
  const cached = key === "keys" ? index?.maxKeys.get(song.folder) : undefined;
  if (cached !== undefined) return cached;
  let best = key === "keys" ? 0 : -Infinity;
  for (const diff of song.diffs) {
    const n = key === "bpm" ? diff.peakBpm ?? diff.bpm : diff[key];
    if (n != null && Number.isFinite(n) && n > best && (key !== "bpm" || n > 0)) best = n;
  }
  if (key === "bpm" && best === -Infinity && song.bpm && song.bpm > 0 && Number.isFinite(song.bpm)) return song.bpm;
  return best;
}

export function sortSongs(sets: readonly SongSet[], key: SongSortKey, index?: Pick<SongIndex, "maxKeys">,
  descending = defaultDescending(key)): SongSet[] {
  const sign = descending ? -1 : 1;
  if (key === "spanMs" || key === "keys" || key === "od" || key === "bpm") {
    const ranked = sets.map(song => ({ song, value: rank(song, key, index) }));
    ranked.sort((a, b) => {
      if (a.value === b.value) return 0;
      if (a.value === -Infinity) return 1;
      if (b.value === -Infinity) return -1;
      return sign * (a.value - b.value);
    });
    return ranked.map(row => row.song);
  }
  const ordered = sets.slice();
  if (key === "updated") return ordered.sort((a,b) => sign * (a.updated - b.updated));
  if (key === "diffCount") return ordered.sort((a,b) => sign * (a.diffs.length - b.diffs.length));
  const field = key === "name" ? "title" : key;
  return ordered.sort((a,b) => {
    const left = a[field], right = b[field];
    if (!left || !right) return Number(!left) - Number(!right);
    return sign * left.localeCompare(right);
  });
}
