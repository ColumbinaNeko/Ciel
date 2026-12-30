// Ciel publishes vX.Y.Z and numbered alpha/beta/rc builds.
function versionParts(tag: string) {
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(alpha|beta|rc)\.(0|[1-9]\d*))?$/.exec(tag);
  if (!match) return null;
  const parts = [Number(match[1]), Number(match[2]), Number(match[3]),
    ["alpha", "beta", "rc", undefined].indexOf(match[4]), Number(match[5] ?? 0)];
  return parts.every(Number.isSafeInteger) ? parts : null;
}

export function newerRelease(current: string, releases: unknown): string | null {
  let best = versionParts(current);
  if (!best || !Array.isArray(releases)) throw new Error("Invalid release data");
  let tag: string | null = null;
  for (const release of releases) {
    if (release?.draft || typeof release?.tag_name !== "string" ||
        !Array.isArray(release.assets) || !release.assets.some((a: {name?: string}) =>
          a?.name === "Ciel-Setup.exe" || a?.name === "Ciel.exe")) continue;
    const next = versionParts(release.tag_name);
    if (!next) continue;
    const at = next.findIndex((part, i) => part !== best![i]);
    if (at >= 0 && next[at] > best[at]) {
      best = next;
      tag = release.tag_name;
    }
  }
  return tag;
}
