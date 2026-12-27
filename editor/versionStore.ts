import { STORAGE_PREFIXES, readStorage, removeStorage, writeStorage } from "../app/storage";
import type { SongDiff } from "../app/contracts/model";
/** 浏览器端版本快照：存在本机存储，不写回原 .osu。项目级快照含项目内全部难度文档与本次创建的 Rate 定义；text 保留兼容旧单难度快照。 */
export type VersionProjectDocument = {
  /** 文档槽键：folder::file::orig / folder::file::mem-id，用于恢复到对应 EditStore 与编辑槽。 */
  doc: string;
  file: string;
  /** 完整 .osu 文本（含当前编辑后的 [HitObjects]）。 */
  text: string;
  createdId?: string | null;
};
export type VersionCreatedDiff = {
  id: string; file: string; diff: SongDiff; text: string; name: string; rate: number;
};
export type VersionProjectSnapshot = {
  folder: string;
  activeFile: string | null;
  documents: VersionProjectDocument[];
  createdDiffs?: VersionCreatedDiff[];
};
export type VersionSnapshot = {
  stamp: string;
  label?: string;
  savedAt: number;
  /** 旧单难度快照的完整 .osu 文本；项目级快照可省略。 */
  text?: string;
  /** 项目级快照：整个项目的各难度文档 + 会话内创建的 Rate 元数据。 */
  project?: VersionProjectSnapshot;
};

const PREFIX = STORAGE_PREFIXES.versions;
const MAX_SNAPSHOTS = 20;

function storageKey(key: string): string {
  return PREFIX + key;
}

function isProjectSnapshot(value: unknown): value is VersionProjectSnapshot {
  if (!value || typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  if (typeof p.folder !== "string" || !Array.isArray(p.documents)) return false;
  if (!p.documents.every((doc) => doc && typeof doc === "object" && typeof (doc as Record<string, unknown>).doc === "string" && typeof (doc as Record<string, unknown>).file === "string" && typeof (doc as Record<string, unknown>).text === "string")) return false;
  return p.createdDiffs === undefined || Array.isArray(p.createdDiffs);
}
function isSnapshot(value: unknown): value is VersionSnapshot {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  if (typeof v.stamp !== "string" || typeof v.savedAt !== "number" || !Number.isFinite(v.savedAt)) return false;
  return typeof v.text === "string" || isProjectSnapshot(v.project);
}

/** 读取快照，最新的在前；数据损坏或 localStorage 不可用时给空数组。 */
export function listVersions(key: string): VersionSnapshot[] {
  try {
    const raw = readStorage(storageKey(key));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isSnapshot).map((item) => ({ ...item, label: typeof item.label === "string" ? item.label : undefined })).sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

function writeAll(key: string, items: VersionSnapshot[]): boolean {
  try {
    return writeStorage(storageKey(key), JSON.stringify(items));
  } catch {
    return false;
  }
}

function appendSnapshot(key: string, entry: VersionSnapshot): VersionSnapshot | null {
  const next = [entry, ...listVersions(key)].slice(0, MAX_SNAPSHOTS);
  if (!writeAll(key, next)) {
    // 写满时尝试只保留新快照 + 最近几份旧快照，仍失败则放弃。
    if (!writeAll(key, next.slice(0, 5))) return null;
  }
  return entry;
}

/** 新建一份旧式单难度快照（保留给兼容与单元测试）。超出上限时丢掉最旧的。 */
export function createVersion(key: string, text: string, label?: string): VersionSnapshot | null {
  if (typeof localStorage === "undefined") return null;
  const savedAt = Date.now();
  const stamp = "v" + savedAt.toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  return appendSnapshot(key, { stamp, savedAt, label: label?.trim() || undefined, text });
}

/** 新建一份项目级快照（整个项目的各难度文档 + 创建的 Rate 定义）。 */
export function createProjectVersion(key: string, project: VersionProjectSnapshot, label?: string): VersionSnapshot | null {
  if (typeof localStorage === "undefined") return null;
  const savedAt = Date.now();
  const stamp = "v" + savedAt.toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  return appendSnapshot(key, { stamp, savedAt, label: label?.trim() || undefined, project });
}

export function findVersion(key: string, stamp: string): VersionSnapshot | null {
  return listVersions(key).find((item) => item.stamp === stamp) ?? null;
}

export function removeVersion(key: string, stamp: string): VersionSnapshot[] {
  const next = listVersions(key).filter((item) => item.stamp !== stamp);
  writeAll(key, next);
  return next;
}

/** 崩溃恢复标记：记录最近一次自动快照属于哪份文档，下次打开该文档时提示可恢复。 */
const RECOVERY_KEY = "ciel.editorRecovery";
export type RecoveryMarker = { key: string; stamp: string; savedAt: number };
export function markRecovery(key: string, stamp: string, savedAt: number = Date.now()): void {
  try { writeStorage(RECOVERY_KEY, JSON.stringify({ key, stamp, savedAt })); } catch { /* ignore */ }
}
export function readRecovery(): RecoveryMarker | null {
  try {
    const raw = readStorage(RECOVERY_KEY); if (!raw) return null;
    const p = JSON.parse(raw) as Partial<RecoveryMarker>;
    if (!p || typeof p.key !== "string" || typeof p.stamp !== "string" || typeof p.savedAt !== "number") return null;
    return { key: p.key, stamp: p.stamp, savedAt: p.savedAt };
  } catch { return null; }
}
export function clearRecovery(): void { try { removeStorage(RECOVERY_KEY); } catch { /* ignore */ } }
