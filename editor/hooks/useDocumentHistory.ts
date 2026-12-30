/** 文档会话历史钩子：持有当前文档快照与按 doc 分栈的撤销/重做历史（纯逻辑在 lib/documentHistory.ts）。 */
import { useRef, useState } from "react";
import type { ManiaNote, TimingPoint } from "../types";
import type { MapSettingsDiff, MapSettingsMeta } from "../features/MapSettingsPanel";
import { canRedoSnapshot, canUndoSnapshot, clearOtherHistories, createDocumentHistory, keepOnlyHistories, recordUndoSnapshot, redoSnapshot, undoSnapshot } from "../lib/documentHistory";

export type DocSnapshot = {
  markers?: { list: number[]; labels: Record<string,string> };
  reverseMarkers?: { list: number[]; labels: Record<string,string> };
  doc: string;
  notes: ManiaNote[];
  timing: TimingPoint[];
  preview: number;
  patch: { meta: Partial<MapSettingsMeta>; diff: Partial<MapSettingsDiff> } | undefined;
};

export type DocumentHistorySession = {
  setCurrent: (snap: DocSnapshot | null) => void;
  capture: () => DocSnapshot | null;
  record: (snap: DocSnapshot | null) => void;
  push: () => void;
  canUndo: (doc: string) => boolean;
  canRedo: (doc: string) => boolean;
  undo: () => DocSnapshot | null;
  redo: () => DocSnapshot | null;
  /** 项目级恢复后清掉其它文档的旧撤销栈，避免之后从别的难度撤销回恢复前。 */
  clearOtherDocs: (keepDoc: string) => void;
  /** 项目级恢复后只保留仍存在文档的历史栈。 */
  keepOnly: (docs: ReadonlySet<string>) => void;
};

export function useDocumentHistory(): DocumentHistorySession {
  const historyRef = useRef(createDocumentHistory<DocSnapshot>());
  const currentRef = useRef<DocSnapshot | null>(null);
  const [, bump] = useState(0);
  const capture = (): DocSnapshot | null => {
    const snap = currentRef.current;
    return snap && snap.doc ? { ...snap } : null;
  };
  const record = (snap: DocSnapshot | null): void => {
    if (recordUndoSnapshot(historyRef.current, snap)) bump((n) => n + 1);
  };
  const push = (): void => { record(capture()); };
  const undo = (): DocSnapshot | null => {
    const current = capture();
    const prev = undoSnapshot(historyRef.current, current);
    if (!prev) return null;
    if (current && prev.markers) {
      current.markers = prev.reverseMarkers;
      current.reverseMarkers = prev.markers;
    }
    bump((n) => n + 1);
    return prev;
  };
  const redo = (): DocSnapshot | null => {
    const current = capture();
    const next = redoSnapshot(historyRef.current, current);
    if (!next) return null;
    if (current && next.markers) {
      current.markers = next.reverseMarkers;
      current.reverseMarkers = next.markers;
    }
    bump((n) => n + 1);
    return next;
  };
  const clearOtherDocs = (keepDoc: string): void => {
    clearOtherHistories(historyRef.current, keepDoc);
    bump((n) => n + 1);
  };
  const keepOnly = (docs: ReadonlySet<string>): void => {
    keepOnlyHistories(historyRef.current, docs);
    // 当前文档也被删掉时不能继续 capture 旧文档快照，否则同一 tick 内撤销/记录会引用已移除的文档。
    if (currentRef.current && !docs.has(currentRef.current.doc)) currentRef.current = null;
    bump((n) => n + 1);
  };
  return {
    setCurrent: (snap: DocSnapshot | null): void => { currentRef.current = snap; },
    capture, record, push,
    canUndo: (doc: string): boolean => canUndoSnapshot(historyRef.current, doc),
    canRedo: (doc: string): boolean => canRedoSnapshot(historyRef.current, doc),
    undo, redo, clearOtherDocs, keepOnly,
  };
}