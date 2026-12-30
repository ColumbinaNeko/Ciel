import { isCielStorageKey } from "./storageKeys";
import { commitEntries, isFileStorageEnabled, isWebStorageEnabled } from "./storage";
import type { SongSet } from "./contracts/model";
import { STORAGE_KEYS, flushStorage, listStorageEntries, readJSON, readStorage, removeStorage, writeJSON, writeStorage } from "./storage";

export const LOCAL_PROJECTS_KEY = STORAGE_KEYS.localProjects;
export const LOCAL_CHARTS_KEY = STORAGE_KEYS.localCharts;

/** 读取本地项目；数据损坏或不可用时返回空数组。 */
export function loadLocalProjects(): SongSet[] {
  try {
    const raw = readStorage(LOCAL_PROJECTS_KEY);
    const list = raw ? (JSON.parse(raw) as SongSet[]) : [];
    return Array.isArray(list) ? list.filter((x) => x && Array.isArray(x.diffs) && x.diffs.length > 0) : [];
  } catch {
    return [];
  }
}

/** 写入全部本地项目；存储不可用或超限时返回 false（内容仍留在内存）。 */
export function saveLocalProjects(sets: readonly SongSet[]): boolean {
  return writeStorage(LOCAL_PROJECTS_KEY, JSON.stringify(sets));
}

export type ChartWrite = {folder:string; file:string; text:string};

/** Commit the entire project, including new chart bodies, in one generation. */
export async function commitLocalProjects(sets: readonly SongSet[], writes: readonly ChartWrite[] = []): Promise<boolean> {
  try {
    const charts = readJSON<Record<string,string>>(LOCAL_CHARTS_KEY, {});
    for (const w of writes) charts[w.folder + "::" + w.file] = w.text;
    return await commitEntries([[LOCAL_CHARTS_KEY, JSON.stringify(charts)], [LOCAL_PROJECTS_KEY, JSON.stringify(sets)]]);
  } catch { return false; }
}

/** 读取已保存的本地难度正文（未找到返回 null，再由调用方回退曲库/网络）。 */
export function readLocalChartText(folder: string, file: string): string | null {
  const map = readJSON<Record<string, string>>(LOCAL_CHARTS_KEY, {});
  return map[folder + "::" + file] ?? null;
}

/** 写入/覆盖一个本地难度正文；存储不可用时抛错（调用方决定失败处理）。 */
export function writeLocalChartText(folder: string, file: string, text: string): void {
  const map: Record<string, string> = { ...readJSON<Record<string, string>>(LOCAL_CHARTS_KEY, {}) };
  map[folder + "::" + file] = text;
  if (!writeJSON(LOCAL_CHARTS_KEY, map)) throw new Error("storage unavailable");
}

/** 备份需要打包的 storage 条目（只收给定前缀）。 */
export function collectBackupEntries(prefix?: string): { key: string; value: string }[] {
  return listStorageEntries().filter(({ key }) => prefix ? key.startsWith(prefix) : isCielStorageKey(key));
}

/** 恢复一批 storage 条目：先快照旧值，写失败/回读不一致/落盘失败时全部回滚并等回滚落盘。 */
export async function restoreStorageEntries(entries: readonly (readonly [string, string])[], removeKeys: readonly string[] = []): Promise<number> {
  if (!entries.length) throw new Error("empty backup");
  // 只允许删除备份域内的 Ciel 键；与写入的键重叠时以写入为准。
  const written = new Set(entries.map(([key]) => key));
  const removed = [...new Set(removeKeys)].filter((key) => isCielStorageKey(key) && !written.has(key));
  if (isWebStorageEnabled() || isFileStorageEnabled()) {
    if (!await commitEntries(entries.map(([k,v]) => [k,v]), removed)) throw new Error("restore failed: storage flush");
    return entries.length;
  }
  const previous = new Map<string, string | null>();
  for (const [key] of entries) previous.set(key, readStorage(key));
  for (const key of removed) previous.set(key, readStorage(key));
  let rollbackDone = false;
  const rollback = async (): Promise<void> => {
    if (rollbackDone) return;
    rollbackDone = true;
    for (const [key, old] of previous) {
      if (old === null) removeStorage(key); else writeStorage(key, old);
    }
    try { await flushStorage(); } catch { /* 回滚落盘尽力而为，原数据仍在磁盘旧代 */ }
  };
  for (const [key, value] of entries) {
    if (!writeStorage(key, value)) { await rollback(); throw new Error("restore failed at " + key); }
    if (readStorage(key) !== value) { await rollback(); throw new Error("restore verify failed at " + key); }
  }
  for (const key of removed) {
    removeStorage(key);
    if (readStorage(key) !== null) { await rollback(); throw new Error("restore failed: could not remove " + key); }
  }
  let durable = false;
  try { durable = await flushStorage(); } catch { durable = false; }
  if (!durable) { await rollback(); throw new Error("restore failed: storage flush"); }
  return entries.length;
}
