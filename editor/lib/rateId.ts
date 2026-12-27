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
