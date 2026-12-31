/** 退出并保存：先显式写入当前难度（含新生成的 Rate 难度），再复制同谱面集其它难度原文；任何一步失败都拒绝不完整项目。 */
import { chartSortMetrics } from "../../shared/chartSortMetrics";
import type { SongDiff, SongSet, SongSetDesign } from "../../app/contracts/model";
import { loadChartFor, storeLocalChart } from "../../app/capabilities";
import type { loadChart as LegacyLoadChart } from "../../app/capabilities";
import { isMemoryRateId, isTargetOsuFile, makeRateFileName, rateFileNameFromDraftId } from "../../shared/chartFile";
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
  loadChart: typeof LegacyLoadChart;
  storeLocalChart: typeof storeLocalChart;
};

export async function saveEditedSet(input: SaveEditedSetInput, io?: SaveEditedSetIO): Promise<SaveEditedSetResult> {
  const folder = "edit-" + Date.now();
  const stamp = Date.now();
  const active = input.currentDiff;
  const rawActiveFile = active?.file ?? "edited.osu";
  type RawPlan = { rawFile: string; d: SongDiff; text: string };
  const rawPlan: RawPlan[] = [];
  const assetOverrides = (d: SongDiff): SongDiff => ({
    ...d,
    ...(input.replaceAudio ? { audio: null } : {}),
    ...(input.replaceCover ? { bg: null } : {}),
  });
  if (active) {
    rawPlan.push({ rawFile: active.file, d: assetOverrides({ ...active, rate: active.rate ?? input.suite?.diffs.find(d => d.file === active.file)?.rate, name: input.diffName || active.name, keys: input.keys, bpm: input.bpm ?? active.bpm }), text: input.text });
  }
  const failedFiles: string[] = [];
  for (const d of input.suite?.diffs ?? []) {
    if (active && d.file === active.file) continue;
    const edited = input.editedTexts?.[d.file];
    if (edited !== undefined) { rawPlan.push({ rawFile: d.file, d: assetOverrides({ ...d }), text: edited }); continue; }
    // 其它难度原文按打开时的来源读取（曲库读曲库、本地读本地），不「本地优先」误读同名文件。
    try {
      const loader = io?.loadChart ?? ((folder: string, file: string) => loadChartFor(input.suite?.source, folder, file));
      rawPlan.push({ rawFile: d.file, d: assetOverrides({ ...d }), text: await loader(input.suite!.folder, d.file) });
    }
    catch { failedFiles.push(d.file); }
  }
  if (!active && rawPlan.length === 0) {
    rawPlan.push({ rawFile: rawActiveFile, d: assetOverrides({ file: rawActiveFile, name: input.diffName || "Edited", keys: input.keys, od: 8, hp: 8, bpm: input.bpm, previewTimeMs: null, audio: input.audio, bg: input.cover }), text: input.text });
  }
  if (failedFiles.length) return { ok: false, failedFiles };
  // 内存 ID 与目标文件名分离：原难度文件名保持不动；内存 Rate ID（ciel-memory-*）或非法名分配合法的 .osu 目标名，
  // 并避开本次计划里已有的文件名。这样保存/写回计划里永远不会出现内存 ID。
  const takenTargets = new Set<string>();
  for (const item of rawPlan) {
    if (!isMemoryRateId(item.d.file) && isTargetOsuFile(item.d.file)) takenTargets.add(item.d.file);
  }
  let rateSeq = 0;
  const targetByRaw = new Map<string, string>();
  const targetOf = (raw: string): string => {
    const cached = targetByRaw.get(raw);
    if (cached) return cached;
    let out = raw;
    // 新建 Rate 优先落成 ciel-rate-<草稿后缀>.osu：曲库扫描的 SongDiff 不带 rate/draftId，
    // 靠文件名仍能把已保存的难度对回草稿（C8）。冲突或旧式非标准 id 才回退到顺序命名。
    const preferred = isMemoryRateId(raw) ? rateFileNameFromDraftId(raw) : null;
    const takenLower = new Set([...takenTargets].map((t) => t.toLowerCase()));
    if (preferred && isTargetOsuFile(preferred) && !takenLower.has(preferred.toLowerCase())) {
      out = preferred;
    } else if (isMemoryRateId(raw) || !isTargetOsuFile(raw)) {
      const gen = makeRateFileName(takenTargets, rateSeq, stamp);
      rateSeq = gen.seq;
      out = gen.file;
    }
    takenTargets.add(out);
    targetByRaw.set(raw, out);
    return out;
  };
  type Plan = { rawFile: string; d: SongDiff; text: string };
  const plan: Plan[] = rawPlan.map((item) => ({ rawFile: item.rawFile, d: { ...item.d, file: targetOf(item.rawFile) }, text: item.text }));
  const activeFile = active ? targetOf(active.file) : rawActiveFile;
  const diffs: SongDiff[] = [];
  let activeParsed: ReturnType<typeof parseOsu> | null = null;
  for (const p of plan) {
    try { if (io) await io.storeLocalChart(folder, p.d.file, p.text); }
    catch { failedFiles.push(p.rawFile); continue; }
    // 保存后的曲库索引必须反映刚提交的文本（易改 OD/HP/预览点/键数/难度名，不能继续显示旧值）。
    let parsed: ReturnType<typeof parseOsu> | null = null;
    try { const candidate = parseOsu(p.text); if (candidate.formatVersion > 0) parsed = candidate; } catch { parsed = null; }
    if (active && p.rawFile === active.file) activeParsed = parsed;
    diffs.push({
      ...p.d,
      name: parsed?.version || p.d.name,
      keys: parsed?.keys ?? p.d.keys,
      od: parsed?.od ?? p.d.od,
      hp: parsed?.hp ?? p.d.hp,
      ...chartSortMetrics(p.text),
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
