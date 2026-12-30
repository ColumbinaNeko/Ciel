// Ciel publishes vX.Y.Z and numbered alpha/beta/rc builds.
function versionParts(tag: string) {
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.(0|[1-9]\d*))?$/.exec(tag);
  if (!match) return null;
  const parts = [Number(match[1]), Number(match[2]), Number(match[3]),
    ["alpha", "beta", "rc", undefined].indexOf(match[4]), Number(match[5] ?? 0)];
  return parts.every(Number.isSafeInteger) ? parts : null;
}

export type ReleaseCheckResult =
  | { status: "available"; tag: string }
  | { status: "current" }
  | { status: "unparsed" };

/** 资产名宽容匹配：去空白、忽略大小写，接受 Ciel-Setup.exe / Ciel.exe。 */
function isReleaseExecutable(name: unknown): boolean {
  if (typeof name !== "string") return false;
  const lower = name.trim().toLowerCase();
  return lower === "ciel-setup.exe" || lower === "ciel.exe";
}

/** 检查发布列表：区分有新版本 / 确实无更新 / 没有可解析的发布信息（全部被过滤、空列表或格式不对）。 */
export function checkRelease(current: string, releases: unknown): ReleaseCheckResult {
  if (!Array.isArray(releases)) return { status: "unparsed" };
  const currentParts = versionParts(current);
  if (!currentParts) throw new Error("Invalid current version");
  let best = currentParts;
  let tag: string | null = null;
  let usable = 0;
  for (const raw of releases) {
    if (!raw || typeof raw !== "object") continue;
    const release = raw as { draft?: unknown; tag_name?: unknown; assets?: unknown };
    if (release.draft) continue;
    if (typeof release.tag_name !== "string" || !Array.isArray(release.assets)) continue;
    if (!release.assets.some((a: { name?: unknown } | null) => a && isReleaseExecutable(a.name))) continue;
    const next = versionParts(release.tag_name);
    if (!next) continue;
    usable += 1;
    const at = next.findIndex((part, i) => part !== best[i]);
    if (at >= 0 && next[at] > best[at]) {
      best = next;
      tag = release.tag_name;
    }
  }
  if (usable === 0) return { status: "unparsed" };
  return tag ? { status: "available", tag } : { status: "current" };
}

/** 兼容旧调用：有新版本时返回 tag，否则 null（需要区分“无更新/无法解析”请用 checkRelease）。 */
export function newerRelease(current: string, releases: unknown): string | null {
  const result = checkRelease(current, releases);
  return result.status === "available" ? result.tag : null;
}
