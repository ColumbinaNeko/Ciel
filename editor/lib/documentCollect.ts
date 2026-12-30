/** 多难度文档收集：纯键规则 + 收集其它已修改难度的序列化文本（EditorShell 保存与测试共用）。 */
import type { SongDiff, SongSet } from "../../app/contracts/model";
import type { ManiaNote, TimingPoint } from "../types";
import type { OsuChart } from "../osu";
import { parseOsu } from "../osu";
import { writeAssetName, removeBackgroundEvents, removeVideoEvents, serializeOsuText, writeVideoEvent } from "../osuEdit";
import { toTimingPoints } from "./osuChartTiming";
import { chartToManiaNotes } from "../useSetRatings";
import type { MapSettingsDiff, MapSettingsMeta } from "../features/MapSettingsPanel";

/** 每个难度的文档槽键：原谱固定 orig，Rate 用创建时的 mem-id（不再混入 reloadTick，避免重载后键漂移）。 */
export function editorDocTag(folder: string, file: string, createdId?: string | null): string {
  return folder + "::" + file + "::" + (createdId ? "mem-" + createdId : "orig");
}

export type CreatedDocInfo = {
  id: string;
  file: string;
  diff: SongDiff;
  text: string;
  name: string;
  rate: number;
};

export type DocumentSlotPatch = { meta: Partial<MapSettingsMeta>; diff: Partial<MapSettingsDiff> };

export type DocumentSlotState = {
  stores: ReadonlyMap<string, { getState(): { dirty: boolean; notes: ManiaNote[] } }>;
  timingEdits: Readonly<Record<string, TimingPoint[]>>;
  previewEdits: Readonly<Record<string, number>>;
  mapPatches: Readonly<Record<string, DocumentSlotPatch>>;
};

const hasOwn = (record: object, key: string): boolean => Object.prototype.hasOwnProperty.call(record, key);

export type SetAssetSync = {
  audio?: string | null;
  background?: string | null;
  /** 设计页点“移除”背景/视频：把其它难度文本里对应资源引用删掉；与“还原”不同。 */
  backgroundRemoved?: boolean;
  video?: { name: string; offsetMs: number } | null;
  videoRemoved?: boolean;
};

export function applySetAssetNames(text: string, assetNames?: SetAssetSync): string {
  let out = text;
  if (assetNames?.audio) out = writeAssetName(out, "General", assetNames.audio);
  if (assetNames?.background) out = writeAssetName(out, "Events", assetNames.background);
  else if (assetNames?.backgroundRemoved) out = removeBackgroundEvents(out);
  if (assetNames?.video?.name) out = writeVideoEvent(out, assetNames.video.name, assetNames.video.offsetMs ?? 0);
  else if (assetNames?.videoRemoved) out = removeVideoEvents(out);
  return out;
}

export function isAuxSlotDirty(docKey: string, slots: Pick<DocumentSlotState, "timingEdits" | "previewEdits" | "mapPatches">): boolean {
  return hasOwn(slots.timingEdits, docKey) || hasOwn(slots.previewEdits, docKey) || hasOwn(slots.mapPatches, docKey);
}

/** 合并原 suite 与本次会话创建的 Rate 难度（按 file 去重），用于保存计划。 */
export function suiteWithCreatedDiffs(suite: SongSet | null, createdDiffs: readonly CreatedDocInfo[]): SongSet | null {
  if (!suite || !createdDiffs.length) return suite;
  const seen = new Set(suite.diffs.map((d) => d.file));
  // draftId 让保存后的难度保持与创建草稿的稳定关联：改名后也不会把旧草稿认成新难度重复加载（C8）。
  const extra = createdDiffs.filter((c) => !seen.has(c.diff.file) && !seen.has(c.file)).map((c) => ({ ...c.diff, rate: c.rate, draftId: c.id }));
  return extra.length ? { ...suite, diffs: [...suite.diffs, ...extra] } : suite;
}

export type CollectEditedTextsOptions = {
  suite: Pick<SongSet, "folder" | "diffs">;
  createdDiffs?: readonly CreatedDocInfo[];
  currentFile: string | null;
  slots: DocumentSlotState;
  loadChart: (folder: string, file: string) => Promise<string>;
  /** 设计资源为 set 级：其它难度文本同步新的音频/背景文件名/视频事件（仅在显式替换或移除后传入）。 */
  assetNames?: SetAssetSync;
  /** 项目级版本快照需要完整项目：连未修改的原难度也一起读出文本。默认 false（保存只带修改过的兄弟）。 */
  includeAll?: boolean;
};

/** 收集除当前难度外、有音符/时序/预览/元数据修改的原难度，以及全部本次创建的 Rate 难度（含未修改的）。 */
export async function collectEditedTexts(opts: CollectEditedTextsOptions): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const assetChanged = !!(opts.assetNames?.audio || opts.assetNames?.background || opts.assetNames?.backgroundRemoved || opts.assetNames?.video?.name || opts.assetNames?.videoRemoved);
  const includeAll = opts.includeAll === true;
  const created = (opts.createdDiffs ?? []).filter((c) => !opts.suite.diffs.some((d) => d.file === c.file));
  const visit = async (diff: SongDiff, baseText: string | null): Promise<void> => {
    if (opts.currentFile !== null && diff.file === opts.currentFile) return;
    const createdId = baseText !== null ? (created.find((c) => c.file === diff.file)?.id ?? null) : null;
    const key = editorDocTag(opts.suite.folder, diff.file, createdId);
    const store = opts.slots.stores.get(key);
    const noteDirty = !!store && store.getState().dirty;
    const auxDirty = isAuxSlotDirty(key, opts.slots);
    // 替换了 set 级音频/背景时，即使这个难度本身没改，也要带出文本以同步 AudioFilename/背景文件名。
    if (baseText === null && !noteDirty && !auxDirty && !includeAll) {
      if (!assetChanged) return;
      const raw = await opts.loadChart(opts.suite.folder, diff.file);
      out[diff.file] = applySetAssetNames(raw, opts.assetNames);
      return;
    }
    const touched = noteDirty || auxDirty;
    // 未修改的 Rate 难度也必须写入新项目（它们不在原曲库文件里）。
    if (baseText !== null && !touched) { out[diff.file] = applySetAssetNames(baseText, opts.assetNames); return; }
    let raw: string;
    let parsed: OsuChart;
    if (baseText !== null) {
      raw = baseText;
      parsed = parseOsu(raw);
    } else {
      raw = await opts.loadChart(opts.suite.folder, diff.file);
      parsed = parseOsu(raw);
    }
    const patch = opts.slots.mapPatches[key];
    const timing = opts.slots.timingEdits[key] ?? toTimingPoints(parsed);
    const preview = hasOwn(opts.slots.previewEdits, key) ? opts.slots.previewEdits[key] : parsed.previewTimeMs;
    const keyCount = (patch?.diff.keyCount as number | undefined) ?? parsed.keys;
    const meta = {
      title: patch?.meta.title ?? parsed.title,
      titleUnicode: patch?.meta.titleUnicode ?? parsed.titleUnicode,
      artist: patch?.meta.artist ?? parsed.artist,
      artistUnicode: patch?.meta.artistUnicode ?? parsed.artistUnicode,
      creator: patch?.meta.creator ?? parsed.creator,
      source: patch?.meta.source ?? parsed.source,
      tags: patch?.meta.tags ?? parsed.tags,
      beatmapId: patch?.diff.beatmapId ?? parsed.beatmapId,
      beatmapSetId: patch?.meta.beatmapSetId ?? parsed.beatmapSetId,
      overallDifficulty: patch?.diff.overallDifficulty ?? parsed.od,
      hpDrainRate: patch?.diff.hpDrainRate ?? parsed.hp,
      keyCount,
    };
    let text = serializeOsuText(raw, store ? store.getState().notes : chartToManiaNotes(parsed), keyCount, {
      version: (patch?.diff.name as string | undefined) ?? parsed.version,
      timingPoints: timing,
      previewTimeMs: preview,
      meta,
    });
    text = applySetAssetNames(text, opts.assetNames);
    out[diff.file] = text;
  };
  for (const diff of opts.suite.diffs) await visit(diff, null);
  for (const item of created) await visit(item.diff, item.text);
  return out;
}
