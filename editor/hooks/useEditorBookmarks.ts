/** 编辑器书签状态：按 suite::难度 存本机（键形如 时间ms -> 名称），从 EditorShell 抽出的持久化小状态。 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { SongDiff, SongSet } from "../../app/contracts/model";
import { bookmarkKey, parseChartBookmarks, mergeBookmarks } from "../lib/bookmarks";
import { setKey } from "../../app/setIdentity";

export type BookmarkIO = {
  prefix: string;
  read: (key: string) => string | null;
  write: (key: string, value: unknown) => boolean;
};

export type EditorBookmarks = {
  bookmarks: number[];
  bookmarkLabels: Record<string, string>;
  commitBookmarks: (list: number[], labels: Record<string, string>) => void;
  addBookmark: (ms: number, label?: string) => void;
  renameBookmark: (ms: number, label: string) => void;
  removeBookmark: (ms: number) => void;
};

export function useEditorBookmarks(
  suite: SongSet | null,
  currentDiff: SongDiff | null,
  fallbackLabel: (n: number) => string,
  io: BookmarkIO,
  legacyAllowed: boolean,
  loadedText: string | null,
): EditorBookmarks {
  // 书签按集合身份（来源+曲库指纹+folder）分键；旧裸 folder 键仅在无同名歧义时只读兼容。
  const bookmarkStoreKey = suite && currentDiff ? io.prefix + setKey(suite) + "::" + currentDiff.file : null;
  const legacyKey = legacyAllowed && suite && currentDiff ? io.prefix + suite.folder + "::" + currentDiff.file : null;
  const source = useMemo(() => parseChartBookmarks(loadedText), [loadedText]);
  const [bookmarks, setBookmarks] = useState<number[]>([]);
  const [bookmarkLabels, setBookmarkLabels] = useState<Record<string, string>>({});
  const bookmarkRef = useRef({ list: bookmarks, labels: bookmarkLabels });
  bookmarkRef.current = { list: bookmarks, labels: bookmarkLabels };
  useEffect(() => {
    if (bookmarkStoreKey === null || loadedText === null) { setBookmarks([]); setBookmarkLabels({}); return; }
    try {
      let raw = io.read(bookmarkStoreKey);
      if (raw === null && legacyKey) raw = io.read(legacyKey);
      const parsed = raw ? JSON.parse(raw) as { source?: unknown; list?: unknown; labels?: unknown } : null;
      const list = Array.isArray(parsed?.list) ? parsed.list.filter((v): v is number => typeof v === "number" && Number.isFinite(v)) : [];
      const labels: Record<string, string> = {};
      if (parsed?.labels && typeof parsed.labels === "object") for (const [k, v] of Object.entries(parsed.labels as Record<string, unknown>)) if (typeof v === "string") labels[k] = v;
      setBookmarks(mergeBookmarks(source, list, parsed?.source)); setBookmarkLabels(labels);
    } catch { setBookmarks(source); setBookmarkLabels({}); }
  }, [bookmarkStoreKey, legacyKey, source, loadedText, io]);
  const commitBookmarks = (list: number[], labels: Record<string, string>) => {
    if (loadedText === null) return;
    bookmarkRef.current = { list, labels };
    setBookmarks(list); setBookmarkLabels(labels);
    if (bookmarkStoreKey !== null) io.write(bookmarkStoreKey, { list, labels, source });
  };
  const addBookmark = (ms: number, label?: string) => {
    const at = Math.max(0, Math.round(ms));
    const cur = bookmarkRef.current;
    if (cur.list.some((v) => Math.abs(v - at) < 1)) return;
    const name = (label ?? "").trim() || fallbackLabel(cur.list.length + 1);
    commitBookmarks([...cur.list, at].sort((a, b) => a - b), { ...cur.labels, [bookmarkKey(at)]: name });
  };
  const renameBookmark = (ms: number, label: string) => commitBookmarks(bookmarkRef.current.list, { ...bookmarkRef.current.labels, [bookmarkKey(ms)]: label });
  const removeBookmark = (ms: number) => {
    const labels = { ...bookmarkRef.current.labels }; delete labels[bookmarkKey(ms)];
    commitBookmarks(bookmarkRef.current.list.filter((v) => Math.abs(v - ms) >= 1), labels);
  };
  return { bookmarks, bookmarkLabels, commitBookmarks, addBookmark, renameBookmark, removeBookmark };
}
