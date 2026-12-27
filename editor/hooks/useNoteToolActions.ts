/** Note Tools 的动作层：把纯变换（全谱/选区 LN、单点、尾部移动、短 LN 清理）接到编辑 store 上，一步可撤销。 */
import type { EditStore } from "../editStore";
import { dropShortLongNotes, fullLongNotes, fullLongNotesWithin, fullRiceNotes, fullRiceNotesWithin, shiftLongNoteEnds } from "../lib/noteTools";
import { t } from "../i18n/core";
import type { ManiaNote, SnapDivisor, TimingPoint } from "../types";

export type NoteToolActionsInput = {
  storeRef: { current: EditStore | null };
  keysRef: { current: number };
  timingPoints: TimingPoint[];
  selection: ReadonlySet<string>;
  snapDivisor: SnapDivisor;
  /** 统一文档历史：变更前取 token（文档快照），真的改了之后交给 onApplied 入栈。 */
  onBeforeApply?: () => unknown;
  onApplied?: (token: unknown) => void;
};

export function useNoteToolActions({ storeRef, keysRef, timingPoints, selection, snapDivisor, onBeforeApply, onApplied }: NoteToolActionsInput) {
  /** 把一批变换后的音符写入 store（一步可撤销），返回反馈文案。 */
  function applyNoteTransform(transform: (all: ManiaNote[]) => ManiaNote[]): string | null {
    const store = storeRef.current;
    if (!store) return t("shell.noChart");
    const token = onBeforeApply?.();
    const changed = store.applyNotes(transform(store.getState().notes), keysRef.current);
    if (changed > 0) onApplied?.(token);
    return changed > 0 ? t("noteTools.done", { count: changed }) : t("noteTools.noChange");
  }
  return {
    handleFullLong: (ticksGap: number) => applyNoteTransform((all) => fullLongNotes(all, timingPoints, snapDivisor, ticksGap)),
    handleFullRice: () => applyNoteTransform((all) => fullRiceNotes(all)),
    handleSelectionLong: (ticksGap: number) => applyNoteTransform((all) => fullLongNotesWithin(all, selection, timingPoints, snapDivisor, ticksGap)),
    handleSelectionRice: () => applyNoteTransform((all) => fullRiceNotesWithin(all, selection)),
    handleShiftLnEnds: (deltaMs: number) => applyNoteTransform((all) => shiftLongNoteEnds(all, selection, deltaMs)),
    handleDropShortLn: (minMs: number) => applyNoteTransform((all) => dropShortLongNotes(all, selection, minMs)),
  };
}
