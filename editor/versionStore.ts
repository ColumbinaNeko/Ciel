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
  /** 设计页的 set 级资源状态（旧快照可能没有）：音频/背景/视频替换与移除标记。 */
  assets?: {
    audio?: { name: string; url: string } | null;
    background?: { name: string; url: string } | null;
    video?: { name: string; url: string; offsetMs?: number } | null;
    backgroundRemoved?: boolean;
    videoRemoved?: boolean;
  };
};
export type VersionSnapshot = {
  stamp: string;
  label?: string;
  savedAt: number;
  /** 自动快照：超过上限或存储吃紧时优先淘汰。 */
  auto?: boolean;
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

/** 截到 max 份：优先淘汰最旧的自动快照，手动快照保留；全是手动时才淘汰最旧的。 */
export function trimSnapshots(items: readonly VersionSnapshot[], max: number): VersionSnapshot[] {
  const out = items.slice();
  while (out.length > max) {
    let removeIndex = -1;
    for (let i = out.length - 1; i >= 0; i--) { if (out[i].auto) { removeIndex = i; break; } }
    if (removeIndex < 0) removeIndex = out.length - 1;
    out.splice(removeIndex, 1);
  }
  return out;
}

function appendSnapshot(key: string, entry: VersionSnapshot): VersionSnapshot | null {
  const all = [entry, ...listVersions(key)];
  const next = trimSnapshots(all, MAX_SNAPSHOTS);
  if (!writeAll(key, next)) {
    // 写满时退回只保留 5 份（仍优先淘汰自动快照），仍失败则放弃。
    if (!writeAll(key, trimSnapshots(all, 5))) return null;
  }
  return entry;
}

/** 新建一份旧式单难度快照（保留给兼容与单元测试）。超出上限时丢掉最旧的。 */
export function createVersion(key: string, text: string, label?: string, auto = false): VersionSnapshot | null {
  if (typeof localStorage === "undefined") return null;
  const savedAt = Date.now();
  const stamp = "v" + savedAt.toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  return appendSnapshot(key, { stamp, savedAt, label: label?.trim() || undefined, text, ...(auto ? { auto: true } : {}) });
}

/** 新建一份项目级快照（整个项目的各难度文档 + 创建的 Rate 定义）。 */
export function createProjectVersion(key: string, project: VersionProjectSnapshot, label?: string, auto = false): VersionSnapshot | null {
  if (typeof localStorage === "undefined") return null;
  const savedAt = Date.now();
  const stamp = "v" + savedAt.toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  return appendSnapshot(key, { stamp, savedAt, label: label?.trim() || undefined, project, ...(auto ? { auto: true } : {}) });
}

export function findVersion(key: string, stamp: string): VersionSnapshot | null {
  return listVersions(key).find((item) => item.stamp === stamp) ?? null;
}

/** 删除快照；写失败返回 null 并保留原列表（调用方据此提示失败而不是假装成功）。 */
export function removeVersion(key: string, stamp: string): VersionSnapshot[] | null {
  const current = listVersions(key);
  const next = current.filter((item) => item.stamp !== stamp);
  if (next.length === current.length) return current;
  return writeAll(key, next) ? next : null;
}

/** 崩溃恢复标记：按项目（身份键）保存最近一次自动快照，互不清除；兼容旧的单标记格式。 */
const RECOVERY_KEY = "ciel.editorRecovery";
export type RecoveryMarker = { key: string; stamp: string; savedAt: number };
function readRecoveryMap(): Record<string, RecoveryMarker> {
  try {
    const raw = readStorage(RECOVERY_KEY); if (!raw) return {};
    const p = JSON.parse(raw) as unknown;
    if (!p || typeof p !== "object" || Array.isArray(p)) return {};
    const rec = p as Record<string, unknown>;
    if (typeof rec.key === "string" && typeof rec.stamp === "string" && typeof rec.savedAt === "number") {
      return { [rec.key]: { key: rec.key, stamp: rec.stamp, savedAt: rec.savedAt } };
    }
    const out: Record<string, RecoveryMarker> = {};
    for (const [k, v] of Object.entries(rec)) {
      if (!v || typeof v !== "object") continue;
      const m = v as Partial<RecoveryMarker>;
      if (typeof m.stamp === "string" && typeof m.savedAt === "number") out[k] = { key: k, stamp: m.stamp, savedAt: m.savedAt };
    }
    return out;
  } catch { return {}; }
}
export function markRecovery(key: string, stamp: string, savedAt: number = Date.now()): void {
  try {
    const map = readRecoveryMap();
    map[key] = { key, stamp, savedAt };
    writeStorage(RECOVERY_KEY, JSON.stringify(map));
  } catch { /* ignore */ }
}
export function readRecovery(key?: string): RecoveryMarker | null {
  const map = readRecoveryMap();
  if (key === undefined) {
    const all = Object.values(map).sort((a, b) => b.savedAt - a.savedAt);
    return all[0] ?? null;
  }
  return map[key] ?? null;
}
export function clearRecovery(key?: string): void {
  try {
    if (key === undefined) { removeStorage(RECOVERY_KEY); return; }
    const map = readRecoveryMap();
    if (!(key in map)) return;
    delete map[key];
    if (Object.keys(map).length === 0) removeStorage(RECOVERY_KEY);
    else writeStorage(RECOVERY_KEY, JSON.stringify(map));
  } catch { /* ignore */ }
}
