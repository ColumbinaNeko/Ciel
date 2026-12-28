/** 谱面集的来源身份：来源（曲库/本地）+ 曲库根指纹 + 曲目 folder。
 * 收藏、歌单、版本快照和星数缓存统一使用这里的身份键，避免同名目录在不同曲库/本地项目之间串数据。 */
import type { SetSource, SongSet } from "./contracts/model";

/** 曲库根的规范化路径（Windows 盘符/大小写不敏感；去掉尾部分隔符）。 */
export function normalizeLibraryRoot(root: string): string {
  let s = (root ?? "").trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (/^[A-Za-z]:/.test(s)) s = s.toLowerCase();
  return s;
}

/** 曲库根的稳定指纹（FNV-1a 32 位十六进制）；空根返回空串（无法识别来源）。 */
export function hashLibraryRoot(root: string): string {
  const s = normalizeLibraryRoot(root);
  if (!s) return "";
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return "lib-" + (h >>> 0).toString(16).padStart(8, "0");
}

/** 读取来源；未标注的来源按 local 处理。library 来源即使指纹为空（根未知）也保留 library 身份：
 *  键为 `library::::<folder>`，仍从曲库读取、但与真实 local 项目不冲突，且 canWriteBack 永不通过（不写回）。 */
export function sourceOf(set: Pick<SongSet, "source"> | null | undefined): SetSource {
  const src = set?.source;
  if (src && src.kind === "library") {
    return { kind: "library", libraryId: typeof src.libraryId === "string" ? src.libraryId : "" };
  }
  return { kind: "local" };
}

/** 给扫描得到的一批曲库谱面集标注来源。 */
export function tagLibrarySets(sets: readonly SongSet[], libraryId: string): SongSet[] {
  return sets.map((set) => ({ ...set, source: { kind: "library" as const, libraryId } }));
}

/** 谱面集身份键：library::<libraryId>::<folder> 或 local::<folder>。 */
export function setKey(set: Pick<SongSet, "folder" | "source">): string {
  const src = sourceOf(set);
  return src.kind === "library" ? `library::${src.libraryId}::${set.folder}` : `local::${set.folder}`;
}

/** 单个难度在身份下的缓存键（版本、星数等使用）。 */
export function chartKey(set: Pick<SongSet, "folder" | "source">, file: string): string {
  return setKey(set) + "::" + file;
}

/** 是否为带来源前缀的身份键（旧记录只有裸 folder）。 */
export function isScopedKey(key: string): boolean {
  return key.startsWith("library::") || key.startsWith("local::");
}

/** 保存前核验：只有来源是「当前这个曲库根」的 library 谱面集才允许原地写回。 */
export function canWriteBack(source: SetSource, currentLibraryId: string): boolean {
  return source.kind === "library" && currentLibraryId.length > 0 && source.libraryId === currentLibraryId;
}

/** 在当前已加载集合里查找与旧裸 folder 记录匹配的集合；多于一个视为有歧义（调用方保留待确认，不自动套用）。 */
export function legacyFolderMatches(folder: string, sets: readonly SongSet[]): SongSet[] {
  return sets.filter((set) => set.folder === folder);
}

/** 给本地项目（含从旧存储读出的无 source 记录）统一标注 local 来源。 */
export function tagLocalSets(sets: readonly SongSet[]): SongSet[] {
  return sets.map((set) => ({ ...set, source: { kind: "local" as const } }));
}

/**
 * 把旧记录里的裸 folder 迁移为身份键：
 * - 已是身份键的原样保留；
 * - 唯一匹配到当前已加载集合时迁移为该集合的 setKey；
 * - 0 个匹配（曲库尚未扫描/曲目缺失）或多个匹配（同名歧义）时保留原样，等下次再试，不猜测。
 */
export function migrateLegacyKeys(keys: readonly string[], sets: readonly SongSet[]): { keys: string[]; changed: boolean } {
  let changed = false;
  const out = keys.map((key) => {
    if (isScopedKey(key)) return key;
    const matches = legacyFolderMatches(key, sets);
    if (matches.length !== 1) return key;
    changed = true;
    return setKey(matches[0]);
  });
  return { keys: out, changed };
}

/**
 * 保存前核验原地写回目标：仅当打开的集合来源是 library、指纹等于当前曲库根，
 * 且当前曲库扫描结果里存在同一身份（且 folder 一致）的项时才允许写回；否则返回 null（调用方另存本地副本）。
 */
export function resolveWriteBackTarget(
  set: Pick<SongSet, "folder" | "source"> | null | undefined,
  currentLibraryId: string,
  remoteSets: readonly SongSet[],
): SongSet | null {
  if (!set) return null;
  const src = sourceOf(set);
  if (!canWriteBack(src, currentLibraryId)) return null;
  const key = setKey(set);
  const target = remoteSets.find((item) => item.folder === set.folder && setKey(item) === key);
  if (!target || !canWriteBack(sourceOf(target), currentLibraryId)) return null;
  return target;
}
