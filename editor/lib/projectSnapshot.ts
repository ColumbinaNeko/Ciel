/** 项目级版本快照的纯辅助：从解析后的 .osu 生成元数据/难度槽补丁，并比较是否相对底稿有改动。 */
import type { OsuChart } from "../osu";

export function snapshotMapPatch(parsed: OsuChart) {
  return {
    meta: {
      title: parsed.title, titleUnicode: parsed.titleUnicode,
      artist: parsed.artist, artistUnicode: parsed.artistUnicode,
      creator: parsed.creator, source: parsed.source, tags: parsed.tags,
      beatmapSetId: parsed.beatmapSetId,
    },
    diff: {
      name: parsed.version, overallDifficulty: parsed.od,
      hpDrainRate: parsed.hp, keyCount: parsed.keys, beatmapId: parsed.beatmapId,
    },
  };
}

export function snapshotPatchDiffers(base: OsuChart, restored: OsuChart): boolean {
  return base.title !== restored.title
    || base.titleUnicode !== restored.titleUnicode
    || base.artist !== restored.artist
    || base.artistUnicode !== restored.artistUnicode
    || base.creator !== restored.creator
    || base.source !== restored.source
    || base.tags !== restored.tags
    || base.beatmapSetId !== restored.beatmapSetId
    || base.version !== restored.version
    || base.od !== restored.od
    || base.hp !== restored.hp
    || base.keys !== restored.keys
    || base.beatmapId !== restored.beatmapId;
}