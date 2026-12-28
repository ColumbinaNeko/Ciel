/** 参考模式候选（沿用 Cascadia 的实现约定）：同一音频、非当前难度、双方都不超过 7K，按星数从易到难。 */
import type { SongDiff } from "../../app/contracts/model";

export const REFERENCE_MAX_KEYS = 7;

export function referenceCandidates(input: {
  diffs: readonly SongDiff[];
  activeFile: string | null;
  activeKeys: number;
  activeAudio: string;
  setAudio: string | null | undefined;
  ratings: Record<string, number>;
  /** 集合身份作用域（setKey：`library::<id>::<folder>` 或 `local::<folder>`）；星级缓存也按它分区。 */
  scope: string;
}): SongDiff[] {
  const { diffs, activeFile, activeKeys, activeAudio, setAudio, ratings, scope } = input;
  if (!activeFile || !activeAudio || activeKeys > REFERENCE_MAX_KEYS) return [];
  return diffs
    .filter((d) => d.file !== activeFile && d.keys <= REFERENCE_MAX_KEYS && ((d.audio || setAudio || "").trim()) === activeAudio)
    .sort((a, b) => (ratings[scope + "::" + a.file] ?? 0) - (ratings[scope + "::" + b.file] ?? 0));
}
