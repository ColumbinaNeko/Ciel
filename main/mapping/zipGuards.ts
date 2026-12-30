/** 压缩包导入（.osz/.mcz/.qp/.zip）的防护与资源查找纯函数：限制解压规模，缺资源时绝不回退到“包内唯一资源”。 */

export type ZipGuardLimits = {
  /** 非目录条目数上限。 */
  entries: number;
  /** 单条解压后字节上限。 */
  entryBytes: number;
  /** 全部条目解压后总字节上限。 */
  totalBytes: number;
  /** 路径段（嵌套目录）上限。 */
  pathDepth: number;
  /** 条目名长度上限。 */
  nameLength: number;
};

export const ZIP_LIMITS: ZipGuardLimits = {
  entries: 2000,
  entryBytes: 64 * 1024 * 1024,
  totalBytes: 256 * 1024 * 1024,
  pathDepth: 16,
  nameLength: 1024,
};

type ZipEntryLike = { name?: unknown; dir?: unknown; _data?: unknown };

/** JSZip 读入的条目在 _data.uncompressedSize 里带解压后大小；内存构造的条目退而用 length / 字符串长度。 */
function declaredBytes(entry: ZipEntryLike): number {
  const data = entry._data as { uncompressedSize?: unknown; length?: unknown } | string | undefined;
  if (typeof data === "string") return data.length;
  if (data && typeof data.uncompressedSize === "number" && Number.isFinite(data.uncompressedSize)) return data.uncompressedSize;
  if (data && typeof data.length === "number" && Number.isFinite(data.length)) return data.length;
  return 0;
}

/** 在解压任何条目之前检查条目数、单条/总解压体积与路径嵌套；返回拒绝原因（通过时为 null）。 */
export function inspectZipArchive(entries: readonly ZipEntryLike[], limits: ZipGuardLimits = ZIP_LIMITS): { error: string | null; files: number; totalBytes: number } {
  let files = 0;
  let totalBytes = 0;
  for (const entry of entries) {
    if (!entry || entry.dir === true) continue;
    const name = typeof entry.name === "string" ? entry.name : "";
    if (name.length > limits.nameLength) return { error: "name-too-long", files, totalBytes };
    const depth = name.replace(/\\/g, "/").split("/").filter((part) => part !== "" && part !== "." && part !== "..").length;
    if (depth > limits.pathDepth) return { error: "path-too-deep", files, totalBytes };
    const size = declaredBytes(entry);
    if (size > limits.entryBytes) return { error: "entry-too-large", files, totalBytes };
    files += 1;
    totalBytes += size;
    if (files > limits.entries) return { error: "too-many-entries", files, totalBytes };
    if (totalBytes > limits.totalBytes) return { error: "too-large", files, totalBytes };
  }
  return { error: null, files, totalBytes };
}

/** 去掉资源名两端的引号与空白（Quaver 的 AudioFile/BackgroundFile 可能写成 "song.ogg"）。 */
export function unquoteAssetName(value: string): string {
  const trimmed = (value ?? "").trim();
  if (trimmed.length >= 2 && ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/** 统一取资源声明的基名（小写，兼容 / 与 \\）。 */
export function zipBaseName(name: string): string {
  return (name || "").split(/[\\/]/).pop()?.toLowerCase() ?? "";
}

/** 在压缩包里按谱面声明找资源：相对路径 → 全局唯一基名；找不到或基名有歧义时返回 undefined。
 *  不会回退到“包内唯一的音频/图片”，避免 A 谱面缺音频时错挂 B 的资源（A11）。 */
export function findZipAssetEntry<T extends { name: string }>(
  name: string,
  chartEntryName: string,
  byPath: ReadonlyMap<string, T>,
  uniqueByBase: (base: string) => T | undefined,
): T | undefined {
  const clean = unquoteAssetName(name).replace(/\\/g, "/").replace(/^\.\//, "");
  if (clean === "") return undefined;
  const dir = chartEntryName.includes("/") ? chartEntryName.slice(0, chartEntryName.lastIndexOf("/") + 1) : "";
  const rel = clean.startsWith("/") ? clean.slice(1).toLowerCase() : (dir + clean).toLowerCase();
  const direct = byPath.get(rel);
  if (direct) return direct;
  return uniqueByBase(zipBaseName(clean));
}
