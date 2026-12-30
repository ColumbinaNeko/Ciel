/** 谱面目标文件名工具：内存 ID 与可落盘的 .osu 文件名分开；新建 Rate 生成合法且唯一的 .osu 名。 */

/** 是否为可安全落盘/写回的单段 .osu 文件名（不含路径分隔、保留字符；与 Rust is_segment 校验一致）。 */
export function isTargetOsuFile(name: string): boolean {
  if (typeof name !== "string" || name.length <= 4 || !/\.osu$/i.test(name)) return false;
  if (name.trim() !== name || name === "." || name === ".." || name.startsWith(".")) return false;
  return !/[\\/:*?"<>|\0\r\n]/.test(name);
}

/** 编辑器内存中的 Rate ID（不是文件名，绝不能作为 .osu 目标直接落盘）。 */
export function isMemoryRateId(name: string): boolean {
  return typeof name === "string" && name.startsWith("ciel-memory-");
}

/** 草稿 id（ciel-memory-<suffix>）对应的保存文件名（ciel-rate-<suffix>.osu）；非标准旧 id 返回 null。
 *  保存后曲库扫描得到的 SongDiff 不带 rate/draftId，仍可用这个文件名回认草稿（C8）。 */
export function rateFileNameFromDraftId(id: string): string | null {
  if (typeof id !== "string" || !/^ciel-memory-[0-9a-z]+-\d+$/.test(id)) return null;
  return "ciel-rate-" + id.slice("ciel-memory-".length) + ".osu";
}

/** 为新建 Rate 生成合法且不与 taken（大小写不敏感）冲突的目标文件名。 */
export function makeRateFileName(taken: ReadonlySet<string>, seq: number, now: number = Date.now()): { file: string; seq: number } {
  const lower = new Set<string>();
  for (const n of taken) lower.add(n.toLowerCase());
  let next = seq;
  let file = "";
  do {
    next += 1;
    file = "ciel-rate-" + now.toString(36) + "-" + next + ".osu";
  } while (lower.has(file.toLowerCase()));
  return { file, seq: next };
}
