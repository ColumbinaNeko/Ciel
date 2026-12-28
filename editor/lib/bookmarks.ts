export type BookmarkLoopRange = { startMs: number; endMs: number };
export const bookmarkKey = (ms: number): string => String(Math.round(ms));
export function bookmarkLabel(labels: Record<string, string> | undefined, ms: number): string {
  return labels?.[bookmarkKey(ms)]?.trim() ?? "";
}
export function sortedBookmarks(bookmarks: number[] | undefined): number[] {
  return [...(bookmarks ?? [])].filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
}
/** 跳到播放头之前/之后最近的书签；到头后回绕到另一端。 */
export function bookmarkInDirection(bookmarks: number[] | undefined, currentMs: number, direction: "previous" | "next"): number | null {
  const list = sortedBookmarks(bookmarks);
  if (!list.length) return null;
  const margin = 1;
  if (direction === "previous") {
    for (let i = list.length - 1; i >= 0; i--) if (list[i] < currentMs - margin) return list[i];
    return list[list.length - 1];
  }
  for (const v of list) if (v > currentMs + margin) return v;
  return list[0];
}

export function parseChartBookmarks(text: string | null): number[] {
  const times = new Set<number>();
  let editor = false;
  for (const row of (text ?? "").split(/\r?\n/)) {
    const line = row.trim();
    if (line.startsWith("[")) editor = line.toLowerCase() === "[editor]";
    if (!editor) continue;
    const match = /^Bookmarks\s*:(.*)$/i.exec(line);
    if (!match) continue;
    for (const token of match[1].split(",")) {
      if (/^\d+$/.test(token.trim()) && Number.isSafeInteger(Number(token))) times.add(Number(token));
    }
  }
  return sortedBookmarks([...times]);
}

// Previously imported markers absent from the local list were deliberately removed.
export function mergeBookmarks(source: number[], local: number[], previous: unknown): number[] {
  const known = new Set(Array.isArray(previous) ? previous : []);
  return sortedBookmarks([...new Set([...local, ...source.filter(ms => !known.has(ms))])]);
}
