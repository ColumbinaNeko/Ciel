import { rateFileNameFromDraftId } from "../../shared/chartFile";

/** 生成跨重载唯一的 Rate 难度 ID：时间戳 base36 + 递增序号，并跳过已占用的名字。 */
export function makeRateId(taken: ReadonlySet<string>, seq: number, now: number = Date.now()): { id: string; seq: number } {
  let next = seq;
  let id = "";
  do { next += 1; id = "ciel-memory-" + now.toString(36) + "-" + next; } while (taken.has(id));
  return { id, seq: next };
}

/** 修复旧版本遗留的重复/冲突 Rate ID（含与已存在难度文件冲突的），其余字段原样保留。 */
export function repairRateDiffs<T extends { id: string; file: string; diff: { file: string } }>(items: readonly T[], taken: ReadonlySet<string>, now: number = Date.now()): T[] {
  const used = new Set(taken);
  let seq = 0;
  const out: T[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const originalId = typeof raw.id === "string" ? raw.id.trim() : "";
    const originalFile = typeof raw.file === "string" ? raw.file.trim() : "";
    const originalDiffFile = raw.diff && typeof raw.diff.file === "string" ? raw.diff.file : "";
    let id = originalId;
    if (!id || used.has(id) || (originalFile && used.has(originalFile)) || (originalFile && originalFile !== id) || (originalDiffFile && originalDiffFile !== id)) {
      const fresh = makeRateId(used, seq, now);
      id = fresh.id;
      seq = fresh.seq;
    }
    used.add(id);
    out.push({ ...raw, id, file: id, diff: { ...raw.diff, file: id } });
  }
  return out;
}

/** 过滤掉已随 suite 保存的 Rate 草稿：新数据按稳定的 draftId 去重（改名后仍能认出）；
 *  Rust 扫描得到的 SongDiff 不带 rate/draftId 时，用保存时保留的 ciel-rate-<后缀>.osu 文件名回认；
 *  只有没有 draftId 的旧 suite 难度才回退到 name+rate。 */
export function unsavedRateDrafts<T extends { id: string; name: string; rate: number }>(
  drafts: readonly T[],
  suiteDiffs: readonly { file?: string; name: string; rate?: number; draftId?: string }[],
): T[] {
  const savedDraftIds = new Set<string>();
  const savedFiles = new Set<string>();
  const legacy: { name: string; rate: number }[] = [];
  for (const diff of suiteDiffs) {
    if (typeof diff.file === "string" && diff.file) savedFiles.add(diff.file.toLowerCase());
    if (typeof diff.draftId === "string" && diff.draftId) savedDraftIds.add(diff.draftId);
    else legacy.push({ name: diff.name, rate: diff.rate ?? 1 });
  }
  return drafts.filter((draft) => {
    if (!draft || typeof draft !== "object") return false;
    if (savedDraftIds.has(draft.id)) return false;
    const savedFile = rateFileNameFromDraftId(draft.id);
    if (savedFile && savedFiles.has(savedFile.toLowerCase())) return false;
    return !legacy.some((diff) => diff.name === draft.name && diff.rate === draft.rate);
  });
}
