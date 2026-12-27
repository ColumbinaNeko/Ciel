/** 退出并保存：先显式写入当前难度（含新生成的 Rate 难度），再复制同谱面集其它难度原文；任何一步失败都拒绝不完整项目。 */
import type { SongDiff, SongSet, SongSetDesign } from "../../app/contracts/model";
import { loadChart, storeLocalChart } from "../../app/capabilities";
import { parseOsu } from "../osu";

export type SaveEditedSetInput = {
  text: string;
  suite: SongSet | null;
  currentDiff: SongDiff | null;
  diffName: string;
  keys: number;
  bpm: number | null;
  meta: { title: string; artist: string; creator: string };
  fallbackTitle: string;
  fallbackArtist: string;
  cover: string | null;
  audio: string | null;
  bpmFallback: number | null;
  /** 其它已修改难度的序列化文本（key = 难度文件名）；未提供的难度按原文复制。 */
  editedTexts?: Record<string, string>;
  /** 设计页替换了音频/背景：清掉各难度自己的旧 audio/bg，让新 set.audio/cover（data URL）统一生效。 */
  replaceAudio?: boolean;
  replaceCover?: boolean;
  /** set 级设计资源：文件名与视频 data URL（随保存的项目持久化，重开后仍可播放/导出/恢复设计页）。 */
  design?: SongSetDesign | null;
};

export type SaveEditedSetResult =
  | { ok: true; set: SongSet; activeFile: string; writes: import("../../app/projectRepository").ChartWrite[] }
  | { ok: false; failedFiles: string[] };

export type SaveEditedSetIO = {
  loadChart: typeof loadChart;
  storeLocalChart: typeof storeLocalChart;
};

export async function saveEditedSet(input: SaveEditedSetInput, io?: SaveEditedSetIO): Promise<SaveEditedSetResult> {
  const folder = "edit-" + Date.now();
  const stamp = Date.now();
  const active = input.currentDiff;
  const activeFile = active?.file ?? "edited.osu";
  type Plan = { d: SongDiff; text: string };
  const plan: Plan[] = [];
  const assetOverrides = (d: SongDiff): SongDiff => ({
    ...d,
    ...(input.replaceAudio ? { audio: null } : {}),
    ...(input.replaceCover ? { bg: null } : {}),
  });
  if (active) {
    plan.push({ d: assetOverrides({ ...active, rate: active.rate ?? input.suite?.diffs.find(d => d.file === active.file)?.rate, name: input.diffName || active.name, keys: input.keys, bpm: input.bpm ?? active.bpm }), text: input.text });
  }
  const failedFiles: string[] = [];
  for (const d of input.suite?.diffs ?? []) {
    if (active && d.file === active.file) continue;
    const edited = input.editedTexts?.[d.file];
    if (edited !== undefined) { plan.push({ d: assetOverrides({ ...d }), text: edited }); continue; }
    try { plan.push({ d: assetOverrides({ ...d }), text: await (io?.loadChart ?? loadChart)(input.suite!.folder, d.file) }); }
    catch { failedFiles.push(d.file); }
  }
  if (!active && plan.length === 0) {
    plan.push({ d: assetOverrides({ file: activeFile, name: input.diffName || "Edited", keys: input.keys, od: 8, hp: 8, bpm: input.bpm, previewTimeMs: null, audio: input.audio, bg: input.cover }), text: input.text });
  }
  if (failedFiles.length) return { ok: false, failedFiles };
  const diffs: SongDiff[] = [];
  let activeParsed: ReturnType<typeof parseOsu> | null = null;
  for (const p of plan) {
    try { if (io) await io.storeLocalChart(folder, p.d.file, p.text); }
    catch { failedFiles.push(p.d.file); continue; }
    // 保存后的曲库索引必须反映刚提交的文本（易改 OD/HP/预览点/键数/难度名，不能继续显示旧值）。
    let parsed: ReturnType<typeof parseOsu> | null = null;
    try { const candidate = parseOsu(p.text); if (candidate.formatVersion > 0) parsed = candidate; } catch { parsed = null; }
    if (active && p.d.file === active.file) activeParsed = parsed;
    diffs.push({
      ...p.d,
      name: parsed?.version || p.d.name,
      keys: parsed?.keys ?? p.d.keys,
      od: parsed?.od ?? p.d.od,
      hp: parsed?.hp ?? p.d.hp,
      previewTimeMs: parsed ? parsed.previewTimeMs : p.d.previewTimeMs ?? null,
      bpm: parsed?.bpmMin ?? p.d.bpm ?? null,
    });
  }
  if (failedFiles.length || !diffs.length) return { ok: false, failedFiles: failedFiles.length ? failedFiles : [activeFile] };
  const set: SongSet = {
    folder,
    title: input.meta.title || activeParsed?.title || input.fallbackTitle,
    artist: input.meta.artist || activeParsed?.artist || input.fallbackArtist,
    creator: input.meta.creator || activeParsed?.creator || input.suite?.creator || "",
    // 显式“移除背景”时 replaceCover=true 且 cover=null，不能回退到旧的 suite.cover 把已移除的背景又带回来。
    cover: input.replaceCover ? (input.cover || null) : (input.cover || input.suite?.cover || null),
    audio: input.audio ?? input.suite?.audio ?? null,
    updated: stamp,
    bpm: activeParsed?.bpmMin ?? input.bpm ?? input.bpmFallback ?? input.suite?.bpm ?? null,
    diffs,
    ...(input.design !== undefined ? { design: input.design } : {}),
  };
  return { ok: true, set, activeFile, writes: plan.map(({ d, text }) => ({ folder, file: d.file, text })) };
}
