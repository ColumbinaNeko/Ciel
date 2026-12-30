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
/** 设计资源状态指纹：快照/恢复的并发守卫使用；替换/移除/视频偏移变化都会改变指纹。 */
export type DesignAssetState = {
  audio: { name: string; url: string } | null;
  background: { name: string; url: string } | null;
  video: { name: string; url: string; offsetMs?: number } | null;
  backgroundRemoved: boolean;
  videoRemoved: boolean;
};

export function designAssetFingerprint(state: DesignAssetState): string {
  return JSON.stringify([
    state.audio?.name ?? null,
    state.audio?.url ?? null,
    state.background?.name ?? null,
    state.background?.url ?? null,
    state.video?.name ?? null,
    state.video?.url ?? null,
    state.video?.offsetMs ?? 0,
    state.backgroundRemoved === true,
    state.videoRemoved === true,
  ]);
}

/** 快照/恢复异步操作期间的并发指纹：任何一项变化都意味着状态已被改写，应放弃本次快照/恢复。 */
export type SnapshotGuard = {
  docTag: string;
  stores: string;
  timing: string;
  preview: string;
  patches: string;
  created: string;
  design: string;
};

export function snapshotGuardEqual(a: SnapshotGuard, b: SnapshotGuard): boolean {
  return a.docTag === b.docTag
    && a.stores === b.stores
    && a.timing === b.timing
    && a.preview === b.preview
    && a.patches === b.patches
    && a.created === b.created
    && a.design === b.design;
}

/** 合并并归一化谱面设置补丁：只保留与基线不同的字段；全部等于基线时返回 null（调用方应删槽）。
 *  值为 undefined 的键视为“未提供”，不会覆盖之前已改的字段。 */
export function mergeNormalizedMapPatch<M extends object, D extends object>(
  previous: { meta: Partial<M>; diff: Partial<D> } | null | undefined,
  patch: { meta?: Partial<M>; diff?: Partial<D> },
  baseMeta: Record<string, unknown>,
  baseDiff: Record<string, unknown>,
): { meta: Partial<M>; diff: Partial<D> } | null {
  const mergedMeta: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(previous?.meta ?? {})) mergedMeta[key] = value;
  for (const [key, value] of Object.entries(patch.meta ?? {})) if (value !== undefined) mergedMeta[key] = value;
  const mergedDiff: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(previous?.diff ?? {})) mergedDiff[key] = value;
  for (const [key, value] of Object.entries(patch.diff ?? {})) if (value !== undefined) mergedDiff[key] = value;
  const meta: Record<string, unknown> = {};
  const diff: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(mergedMeta)) if (value !== undefined && value !== baseMeta[key]) meta[key] = value;
  for (const [key, value] of Object.entries(mergedDiff)) if (value !== undefined && value !== baseDiff[key]) diff[key] = value;
  if (!Object.keys(meta).length && !Object.keys(diff).length) return null;
  return { meta: meta as Partial<M>, diff: diff as Partial<D> };
}
