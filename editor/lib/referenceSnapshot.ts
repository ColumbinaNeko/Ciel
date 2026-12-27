/** 参考模式的只读快照与交换判定（纯函数）。 */
import type { ManiaNote, TimingPoint } from "../types";

export type ReferenceSnapshot = {
  file: string; name: string;
  notes: ManiaNote[]; timing: TimingPoint[];
  preview: number; keys: number;
};

export type ReferenceOverlay = {
  name?: string | null; keys?: number | null;
  notes?: readonly ManiaNote[] | null; timing?: readonly TimingPoint[] | null;
  preview?: number | null;
};

/** 以磁盘底稿为基线叠加本会话内的未保存编辑（音符/时序/预览/元数据/键数）。 */
export function mergeReferenceSnapshot(base: ReferenceSnapshot, overlay: ReferenceOverlay = {}): ReferenceSnapshot {
  const keys = overlay.keys !== undefined && overlay.keys !== null && Number.isFinite(overlay.keys) && overlay.keys > 0 ? Math.round(overlay.keys) : base.keys;
  return {
    file: base.file,
    name: overlay.name?.trim() ? overlay.name.trim() : base.name,
    notes: overlay.notes ? [...overlay.notes] : base.notes,
    timing: overlay.timing ? [...overlay.timing] : base.timing,
    preview: overlay.preview !== undefined && overlay.preview !== null && Number.isFinite(overlay.preview) ? overlay.preview : base.preview,
    keys,
  };
}

/** 交换主/参考等同于切换当前难度：参考已就绪、当前已载入、双方原始难度且倍率相同。新建 Rate 暂不参与。 */
export function canSwapReference(input: {
  referenceActive: boolean; currentReady: boolean; activeCreated: boolean;
  currentRate: number; referenceRate: number;
}): boolean {
  const { referenceActive, currentReady, activeCreated, currentRate, referenceRate } = input;
  if (!referenceActive || !currentReady || activeCreated) return false;
  const a = Number.isFinite(currentRate) && currentRate > 0 ? currentRate : 1;
  const b = Number.isFinite(referenceRate) && referenceRate > 0 ? referenceRate : 1;
  return Math.abs(a - b) < 1e-9;
}