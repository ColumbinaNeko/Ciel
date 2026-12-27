const LEFT_KEYS = new Set(["ArrowLeft", "Left"]);
const RIGHT_KEYS = new Set(["ArrowRight", "Right"]);

/** Move the focused bar of the skillset strip; returns null for keys it does not handle. */
export function nextSkillsetBar(current: number, key: string, count: number): number | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  const finalIndex = count - 1;
  const from = Number.isFinite(current) ? Math.max(-1, Math.min(finalIndex, Math.trunc(current))) : -1;
  if (LEFT_KEYS.has(key)) return from > 0 ? from - 1 : 0;
  if (RIGHT_KEYS.has(key)) return Math.min(finalIndex, from + 1);
  if (key === "Home") return 0;
  if (key === "End") return finalIndex;
  return null;
}
