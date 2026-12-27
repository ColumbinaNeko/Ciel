import { patternSnap } from "../../lib/patterns";
import type { PatternNote } from "../../lib/patterns";
/** 剪贴板图案是否落在 1/n 节拍网格上的小徽标。 */
export function SnapBadge({ pattern }: { pattern: PatternNote[] }) {
  const snap = patternSnap(pattern);
  if (snap === null) return null;
  return <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-accent">1/{snap}</span>;
}
