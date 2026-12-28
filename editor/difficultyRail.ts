/** 难度栏的行排序（星级升序，同星保持谱面原顺序）与名称尾缀拆分。 */
export type RailNameParts = { name: string; suffix: string };
const RATE_SUFFIX = /(?:^|\s+)((?:\[[^\]\s]+x Rate\]|\d+(?:\.\d+)?[x×])(?:\s+\(\d+\))?)$/i;
export function railDifficultyLabelParts(fullName: string): RailNameParts {
  const trimmed = fullName.trim();
  const match = trimmed.match(RATE_SUFFIX);
  if (!match || match.index === undefined) return { name: trimmed, suffix: "" };
  return { name: trimmed.slice(0, match.index).trimEnd(), suffix: match[1] };
}
export function sortRailItems<T extends { star?: number }>(items: readonly T[]): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => (a.item.star ?? 0) - (b.item.star ?? 0) || a.index - b.index)
    .map((entry) => entry.item);
}