/** Ciel 编辑器的最小写入模型：音符、选区、Note Tools 批量工具、撤销/重做。
 * 纯状态层，不依赖画布或媒体；每个打开的谱面各自持有一个 EditStore。 */
import { useSyncExternalStore } from "react";
import type { ManiaNote } from "./types";
import { hasNoteCollisions } from "./lib/noteCollision";
import { mirrorColumns, reverseTime } from "./lib/noteTools";

/** Note Tools 面板里的批量工具。select 只用于整理选区。 */
export type NoteTool = "select" | "mirror" | "reverse";

export type EditState = {
  notes: ManiaNote[];
  selection: ReadonlySet<string>;
  tool: NoteTool;
  canUndo: boolean;
  canRedo: boolean;
  /** 相对载入时（或最近一次下载 .osu 后）是否有改动。 */
  dirty: boolean;
  /** 每次状态变化递增，便于调试与外部同步。 */
  revision: number;
};

export type ApplyToolResult = {
  applied: number;
  reason: "empty" | "select-tool" | "no-change" | "collision" | null;
};

const EMPTY_SELECTION: ReadonlySet<string> = new Set<string>();
const MAX_HISTORY = 100;

function noteKey(note: ManiaNote): string {
  return [
    note.id, note.column, note.startTime, note.endTime ?? "",
    note.hitSound ?? 0, note.sampleSet ?? 0, note.additionSet ?? 0,
    note.sampleIndex ?? 0, note.sampleVolume ?? 0, note.sampleFile ?? "",
  ].join("|");
}

export function notesSignature(notes: readonly ManiaNote[]): string {
  return notes.map(noteKey).join("\n");
}

function sortNotes(notes: readonly ManiaNote[]): ManiaNote[] {
  return [...notes].sort(
    (a, b) =>
      a.startTime - b.startTime ||
      a.column - b.column ||
      (a.endTime ?? a.startTime) - (b.endTime ?? b.startTime) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

function sameSelection(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

export class EditStore {
  private state: EditState;
  private readonly listeners = new Set<() => void>();
  private past: ManiaNote[][] = [];
  private future: ManiaNote[][] = [];
  private baselineKey: string;
  private revision = 0;

  constructor(initialNotes: ManiaNote[] = []) {
    const notes = sortNotes(initialNotes);
    this.baselineKey = notesSignature(notes);
    this.state = {
      notes,
      selection: EMPTY_SELECTION,
      tool: "select",
      canUndo: false,
      canRedo: false,
      dirty: false,
      revision: 0,
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = (): EditState => this.state;

  /** 与 getSnapshot 同义；业务侧读取当前状态用这个更直观。 */
  getState = (): EditState => this.state;

  private publish(next: { notes: ManiaNote[]; selection: ReadonlySet<string>; tool: NoteTool }, dirtyOverride?: boolean): void {
    const dirty = dirtyOverride ?? notesSignature(next.notes) !== this.baselineKey;
    this.revision += 1;
    this.state = {
      notes: next.notes,
      selection: next.selection,
      tool: next.tool,
      canUndo: this.past.length > 0,
      canRedo: this.future.length > 0,
      dirty,
      revision: this.revision,
    };
    for (const listener of [...this.listeners]) listener();
  }

  private selectionWithin(ids: ReadonlySet<string>, notes: ManiaNote[]): ReadonlySet<string> {
    const existing = new Set(notes.map((note) => note.id));
    const next = new Set<string>();
    for (const id of ids) if (existing.has(id)) next.add(id);
    return next.size === 0 ? EMPTY_SELECTION : next;
  }

  /** 替换全部音符并记入历史；没有实际变化时返回 false。 */
  private replaceNotes(nextNotes: readonly ManiaNote[], selectionHint?: ReadonlySet<string>): boolean {
    const current = this.state;
    const sorted = sortNotes(nextNotes);
    if (notesSignature(sorted) === notesSignature(current.notes)) return false;
    this.past.push(current.notes);
    if (this.past.length > MAX_HISTORY) this.past.shift();
    this.future = [];
    const selection = this.selectionWithin(selectionHint ?? current.selection, sorted);
    this.publish({ notes: sorted, selection, tool: current.tool });
    return true;
  }

  setSelection(ids: ReadonlySet<string> | Iterable<string>): void {
    const current = this.state;
    const wanted = ids instanceof Set ? ids : new Set(ids);
    const next = this.selectionWithin(wanted, current.notes);
    if (sameSelection(current.selection, next)) return;
    this.publish({ notes: current.notes, selection: next, tool: current.tool });
  }

  clearSelection(): void {
    this.setSelection(EMPTY_SELECTION);
  }

  selectAll(): void {
    this.setSelection(new Set(this.state.notes.map((note) => note.id)));
  }

  setTool(tool: NoteTool): void {
    const current = this.state;
    if (current.tool === tool) return;
    this.publish({ notes: current.notes, selection: current.selection, tool });
  }

  /** 选中某一列的全部音符（覆盖原选区），返回选中的数量。 */
  selectColumn(column: number): number {
    const ids = new Set<string>();
    for (const note of this.state.notes) if (note.column === column) ids.add(note.id);
    this.setSelection(ids);
    return ids.size;
  }

  addNotes(incoming: readonly ManiaNote[]): number {
    if (incoming.length === 0) return 0;
    const byId = new Map(this.state.notes.map((note) => [note.id, note]));
    const next = [...this.state.notes];
    let added = 0;
    for (const note of incoming) {
      const existing = byId.get(note.id);
      if (existing) {
        const index = next.indexOf(existing);
        if (index >= 0) next[index] = { ...note };
      } else {
        next.push({ ...note });
        byId.set(note.id, note);
        added += 1;
      }
    }
    if (!this.replaceNotes(next)) return 0;
    return added || incoming.length;
  }

  addNote(note: ManiaNote): boolean {
    return this.addNotes([note]) > 0;
  }

  deleteNotes(ids: readonly string[]): number {
    if (ids.length === 0) return 0;
    const kill = new Set(ids);
    const next = this.state.notes.filter((note) => !kill.has(note.id));
    const removed = this.state.notes.length - next.length;
    if (removed === 0) return 0;
    if (!this.replaceNotes(next)) return 0;
    return removed;
  }

  deleteNote(id: string): boolean {
    return this.deleteNotes([id]) > 0;
  }

  /** 用带同一 id 的新形态替换音符；未出现在表里的 id 会被忽略。 */
  moveNotes(updated: readonly ManiaNote[]): number {
    if (updated.length === 0) return 0;
    const patches = new Map(updated.map((note) => [note.id, note]));
    let touched = 0;
    const next = this.state.notes.map((note) => {
      const patch = patches.get(note.id);
      if (!patch) return note;
      const merged: ManiaNote = { ...note, ...patch, id: note.id };
      if (noteKey(merged) !== noteKey(note)) touched += 1;
      return merged;
    });
    if (touched === 0) return 0;
    return this.replaceNotes(next) ? touched : 0;
  }

  /** 历史回退会恢复被删/被移动的音符；选区只保留仍存在的 id。 */
  undo(): boolean {
    const previous = this.past.pop();
    if (!previous) return false;
    const current = this.state;
    this.future.push(current.notes);
    const selection = this.selectionWithin(current.selection, previous);
    this.publish({ notes: previous, selection, tool: current.tool });
    return true;
  }

  redo(): boolean {
    const nextNotes = this.future.pop();
    if (!nextNotes) return false;
    const current = this.state;
    this.past.push(current.notes);
    if (this.past.length > MAX_HISTORY) this.past.shift();
    const selection = this.selectionWithin(current.selection, nextNotes);
    this.publish({ notes: nextNotes, selection, tool: current.tool });
    return true;
  }

  /** 对选区应用 Note Tools 批量工具；若结果与未选中音符重叠则整次拒绝。 */
  applyTool(tool: NoteTool, keyCount: number): ApplyToolResult {
    if (tool === "select") return { applied: 0, reason: "select-tool" };
    const current = this.state;
    if (current.selection.size === 0) return { applied: 0, reason: "empty" };
    const chosen = current.notes.filter((note) => current.selection.has(note.id));
    if (chosen.length === 0) return { applied: 0, reason: "empty" };
    const changed = tool === "mirror"
      ? mirrorColumns(chosen, keyCount)
      : chosen.length >= 2 ? reverseTime(chosen) : chosen;
    const changedById = new Map(changed.map((note) => [note.id, note]));
    const next = current.notes.map((note) => changedById.get(note.id) ?? note);
    if (notesSignature(next) === notesSignature(current.notes)) return { applied: 0, reason: "no-change" };
    if (next.some((note) => !Number.isInteger(note.column) || note.column < 0 || note.column >= keyCount)) {
      return { applied: 0, reason: "collision" };
    }
    if (hasNoteCollisions(next)) return { applied: 0, reason: "collision" };
    if (!this.replaceNotes(next)) return { applied: 0, reason: "no-change" };
    return { applied: changed.length, reason: null };
  }

  /** 应用一组变换后的音符（一步可撤销）；列越界或结果互相碰撞时整次拒绝，返回实际改动的音符数。 */
  applyNotes(nextNotes: readonly ManiaNote[], keyCount: number): number {
    const current = this.state;
    if (nextNotes.some((n) => !Number.isInteger(n.column) || n.column < 0 || n.column >= keyCount)) return 0;
    if (notesSignature(sortNotes(nextNotes)) === notesSignature(current.notes)) return 0;
    if (hasNoteCollisions([...nextNotes])) return 0;
    const before = new Map(current.notes.map((n) => [n.id, noteKey(n)]));
    let changed = 0;
    for (const n of nextNotes) if (before.get(n.id) !== noteKey(n)) changed += 1;
    return this.replaceNotes(nextNotes) ? changed : 0;
  }

  /** 从版本快照整组替换音符，作为一步可撤销的编辑。 */
  restoreNotes(notes: readonly ManiaNote[]): boolean {
    return this.replaceNotes(notes, EMPTY_SELECTION);
  }

  /** 统一文档历史回放：只把音符替换为快照状态并更新 dirty/revision；不写 EditStore 自己的撤销栈。 */
  overwriteNotes(notes: readonly ManiaNote[]): void {
    const sorted = sortNotes(notes);
    this.publish({ notes: sorted, selection: this.selectionWithin(this.state.selection, sorted), tool: this.state.tool });
  }

  /** 用户下载 .osu 后调用：当前状态视为已保存，历史保留。 */
  markSaved(): void {
    const current = this.state;
    this.baselineKey = notesSignature(current.notes);
    this.publish({ notes: current.notes, selection: current.selection, tool: current.tool }, false);
  }

  /** 清空编辑回到新的基线（调试/重新载入用）。 */
  reset(notes: readonly ManiaNote[] = []): void {
    const sorted = sortNotes(notes);
    this.past = [];
    this.future = [];
    this.baselineKey = notesSignature(sorted);
    this.publish({ notes: sorted, selection: EMPTY_SELECTION, tool: this.state.tool }, false);
  }
}

export function createEditStore(initialNotes: ManiaNote[] = []): EditStore {
  return new EditStore(initialNotes);
}

/** 以各自原谱为基线创建「已恢复快照」的编辑会话：基线仍是原谱，恢复内容作为一次覆盖参与 dirty 判断。
 * 这样只有音符不同于原谱的难度也会被保存收集器当作已修改（而不是被当成干净基线跳过）。 */
export function createRestoredEditStore(baseNotes: readonly ManiaNote[], restoredNotes: readonly ManiaNote[]): EditStore {
  const store = new EditStore([...baseNotes]);
  store.overwriteNotes(restoredNotes);
  return store;
}

export const EMPTY_EDIT_STORE = new EditStore([]);

/** 订阅一个 EditStore；store 为 null（谱面尚未载入）时使用空状态。 */
export function useEditStore(store: EditStore | null): EditState {
  const target = store ?? EMPTY_EDIT_STORE;
  return useSyncExternalStore(target.subscribe, target.getSnapshot, target.getSnapshot);
}

/** 供 Note Tools 面板展示每列的音符数量。 */
export function countByColumn(notes: readonly ManiaNote[], keyCount: number): number[] {
  const counts = new Array<number>(Math.max(0, keyCount)).fill(0);
  for (const note of notes) {
    if (Number.isInteger(note.column) && note.column >= 0 && note.column < counts.length) counts[note.column] += 1;
  }
  return counts;
}
