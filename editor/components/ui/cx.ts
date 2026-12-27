/** 拼接类名：调用方覆盖 base 时，去掉 base 里同组的度量类。 */
const GROUPS: [string, RegExp][] = [
  ["px", /^-?px-/], ["py", /^(-?py-|h-|min-h-)/], ["p", /^p-/],
  ["text-size", /^text-(2xs|xs|sm|base|lg|xl|2xl|3xl|\[\d)/],
  ["rounded", /^rounded(-(none|sm|md|lg|xl|2xl|3xl|full))?$/],
  ["weight", /^font-(normal|medium|semibold|bold)$/], ["width", /^w-/],
];
function groupOf(token: string): string | null {
  if (token.includes(":")) return null;
  const bare = token.replace(/^!/, "");
  for (const [g, re] of GROUPS) if (re.test(bare)) return g;
  return null;
}
export function mergeClasses(base: string, extra = ""): string {
  if (!extra.trim()) return base;
  const taken = new Set<string>();
  for (const token of extra.split(/\s+/)) { const g = groupOf(token); if (g) { taken.add(g); if (g === "p") { taken.add("px"); taken.add("py"); } } }
  if (!taken.size) return base + " " + extra;
  const kept = base.split(/\s+/).filter((token) => { const g = groupOf(token); if (!g) return true; if (taken.has(g)) return false; return !(g === "p" && (taken.has("px") || taken.has("py"))); }).join(" ");
  return kept + " " + extra;
}
