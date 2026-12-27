/** 文档级撤销/重做历史（纯函数，按 document key 分栈）。
 *  每份谱面一条栈：记录编辑前快照；撤销把当前快照压入 future 并弹出 past；重做反之；新操作清空 future。 */
export type DocumentHistory<T extends { doc: string }> = Record<string, { past: T[]; future: T[] }>;

export function createDocumentHistory<T extends { doc: string }>(): DocumentHistory<T> {
  return {};
}

export function historyFor<T extends { doc: string }>(book: DocumentHistory<T>, doc: string): { past: T[]; future: T[] } {
  return (book[doc] ??= { past: [], future: [] });
}

export function canUndoSnapshot<T extends { doc: string }>(book: DocumentHistory<T>, doc: string | null | undefined): boolean {
  return doc ? (book[doc]?.past.length ?? 0) > 0 : false;
}

export function canRedoSnapshot<T extends { doc: string }>(book: DocumentHistory<T>, doc: string | null | undefined): boolean {
  return doc ? (book[doc]?.future.length ?? 0) > 0 : false;
}

/** 项目级快照恢复后，丢掉除当前文档外其它文档的旧撤销/重做栈。 */
export function clearOtherHistories<T extends { doc: string }>(book: DocumentHistory<T>, keepDoc: string): void {
  for (const key of Object.keys(book)) {
    if (key !== keepDoc) delete book[key];
  }
}

/** 记录一条编辑前快照；没有 doc 的快照忽略。成功入栈返回 true。 */
export function recordUndoSnapshot<T extends { doc: string }>(book: DocumentHistory<T>, snap: T | null, limit = 100): boolean {
  if (!snap || !snap.doc) return false;
  const h = historyFor(book, snap.doc);
  h.past.push(snap);
  if (h.past.length > limit) h.past.shift();
  h.future = [];
  return true;
}

/** 撤销一步：返回要回放的快照（并把 current 压到 future）；无可撤销时返回 null。 */
export function undoSnapshot<T extends { doc: string }>(book: DocumentHistory<T>, current: T | null): T | null {
  if (!current || !current.doc) return null;
  const h = historyFor(book, current.doc);
  const prev = h.past.pop();
  if (!prev) return null;
  h.future.push(current);
  return prev;
}

/** 重做一步：返回要回放的快照（并把 current 压回 past）；无可重做时返回 null。 */
export function redoSnapshot<T extends { doc: string }>(book: DocumentHistory<T>, current: T | null): T | null {
  if (!current || !current.doc) return null;
  const h = historyFor(book, current.doc);
  const next = h.future.pop();
  if (!next) return null;
  h.past.push(current);
  return next;
}
