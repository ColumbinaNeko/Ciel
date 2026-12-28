/** 参考模式状态：同一音频的其它 ≤7K 难度（Cascadia 原约定），负责候选、选中、参考谱加载、内存快照覆盖与右栏展开自动关闭。
 *  从 EditorShell 抽出的文档辅助状态；只依赖 suite/currentDiff/keys/ratings/railOpen 和注入的 loadChart/resolveSnapshot。 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SongDiff, SongSet } from "../../app/contracts/model";
import { referenceCandidates } from "../lib/referenceDifficulty";
import { mergeReferenceSnapshot, type ReferenceSnapshot } from "../lib/referenceSnapshot";
import { parseOsu } from "../osu";
import { chartToManiaNotes } from "../useSetRatings";
import { toTimingPoints } from "../lib/osuChartTiming";
import { setKey } from "../../app/setIdentity";

export type ReferenceChartData = ReferenceSnapshot;

export type ReferenceModeInput = {
  suite: SongSet | null;
  currentDiff: SongDiff | null;
  keys: number;
  ratings: Record<string, number>;
  railOpen: boolean;
  /** 读取谱面 .osu 文本（由调用方注入，避免 hook 直接依赖 app 能力层）。 */
  loadChart: (folder: string, file: string) => Promise<string>;
  /** 叠加本会话内该难度的未保存编辑；不注入时参考显示磁盘原文。 */
  resolveSnapshot?: (file: string, base: ReferenceChartData) => ReferenceChartData;
};

export type ReferenceModeState = {
  referenceOptions: SongDiff[];
  referenceDiff: SongDiff | null;
  referenceActive: boolean;
  referenceData: ReferenceChartData | null;
  /** 第二参数用于交换/切回时直接注入内存快照，避免去读盘覆盖未保存编辑。 */
  setReferenceId: (file: string | null, snapshot?: ReferenceSnapshot | null) => void;
};

export function useReferenceMode({ suite, currentDiff, keys, ratings, railOpen, loadChart, resolveSnapshot }: ReferenceModeInput): ReferenceModeState {
  const [referenceId, setReferenceIdState] = useState<string | null>(null);
  const [referenceData, setReferenceData] = useState<ReferenceChartData | null>(null);
  const referenceIdRef = useRef<string | null>(null);
  const overrideRef = useRef<ReferenceChartData | null>(null);
  const resolveRef = useRef(resolveSnapshot);
  resolveRef.current = resolveSnapshot;
  const setReferenceId = useCallback((file: string | null, snapshot?: ReferenceSnapshot | null) => {
    const override = file && snapshot ? { ...snapshot, file } : null;
    overrideRef.current = override;
    const changed = referenceIdRef.current !== file;
    referenceIdRef.current = file;
    setReferenceIdState(file);
    // 交换时快照立即顶替旧数据；普通选新参考先清空再异步加载；重复选同一项保留已加载内容。
    if (override) setReferenceData(override);
    else if (file === null || changed) setReferenceData(null);
  }, []);
  const activeAudioKey = ((currentDiff?.audio || suite?.audio || "").trim());
  const referenceOptions = useMemo(
    () => (suite
      ? referenceCandidates({ diffs: suite.diffs, activeFile: currentDiff?.file ?? null, activeKeys: keys, activeAudio: activeAudioKey, setAudio: suite.audio, ratings, scope: setKey(suite) })
      : []),
    [suite, currentDiff?.file, keys, activeAudioKey, ratings],
  );
  const referenceDiff = referenceId ? (referenceOptions.find((d) => d.file === referenceId) ?? null) : null;
  const referenceActive = referenceDiff !== null && referenceData?.file === referenceDiff.file;
  // 右侧设置栏（谱面设置 / 书签 / 版本）展开时，参考分屏自动关闭（Cascadia 原约定）。
  useEffect(() => { if (railOpen) setReferenceId(null); }, [railOpen]);
  useEffect(() => {
    if (referenceId && !referenceOptions.some((d) => d.file === referenceId)) setReferenceId(null);
  }, [referenceId, referenceOptions]);
  useEffect(() => {
    if (!suite || !referenceDiff) { setReferenceData(null); return; }
    const override = overrideRef.current;
    if (override && override.file === referenceDiff.file) { setReferenceData(override); return; }
    let alive = true;
    setReferenceData(null);
    void (async () => {
      try {
        const raw = await loadChart(suite.folder, referenceDiff.file);
        const chart = parseOsu(raw);
        if (!alive) return;
        const base = mergeReferenceSnapshot({ file: referenceDiff.file, name: referenceDiff.name, notes: chartToManiaNotes(chart), timing: toTimingPoints(chart), preview: chart.previewTimeMs, keys: chart.keys });
        const resolved = resolveRef.current ? resolveRef.current(referenceDiff.file, base) : base;
        if (alive) setReferenceData(resolved);
      } catch {
        if (alive) setReferenceData(null);
      }
    })();
    return () => { alive = false; };
  }, [suite, referenceDiff?.file]);
  return { referenceOptions, referenceDiff, referenceActive, referenceData, setReferenceId };
}
