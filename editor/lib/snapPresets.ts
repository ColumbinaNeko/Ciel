import { matchesBind } from "./editorKeybinds";
/** Beat-divisor presets (after osu!lazer): a short list to step through with one key, another key cycles presets. */
import { SNAP_DIVISORS } from "../types";

export type SnapPresetId = "common" | "triplets" | "custom";

const ORDER: SnapPresetId[] = ["common", "triplets", "custom"];
const BUILT_IN: Record<Exclude<SnapPresetId, "custom">, number[]> = {
  common: [1, 2, 4, 8, 16],
  triplets: [1, 3, 6, 12, 24],
};
const MAX_DIVISOR = SNAP_DIVISORS[SNAP_DIVISORS.length - 1];

/** Divisors that belong to a preset; custom list is filtered to whole divisors in 1..48. */
export function presetDivisors(id: SnapPresetId, custom: readonly number[]): number[] {
  if (id === "custom") return custom.filter((n) => Number.isInteger(n) && n >= 1 && n <= MAX_DIVISOR);
  return [...BUILT_IN[id]];
}

/** Next preset, skipping Custom while its list is empty. */
export function nextSnapPreset(id: SnapPresetId, custom: readonly number[]): SnapPresetId {
  const usable = ORDER.filter((p) => presetDivisors(p, custom).length > 0);
  const index = usable.indexOf(id);
  return usable[(index + 1) % usable.length];
}

/** Preset divisor nearest the current one (log distance), preferring the finer on a tie. */
export function closestDivisor(divisors: readonly number[], current: number): number {
  if (!divisors.length) return current;
  if (current <= 0) return divisors[0];
  let best = divisors[0];
  for (const d of divisors) {
    if (!(d > 0)) continue;
    const gap = Math.abs(Math.log2(d) - Math.log2(current));
    const bestGap = Math.abs(Math.log2(best) - Math.log2(current));
    if (gap < bestGap || (gap === bestGap && d > best)) best = d;
  }
  return best;
}

/** One step finer (1) or coarser (-1) inside the preset list; ends hold. */
export function stepDivisor(divisors: readonly number[], current: number, direction: 1 | -1): number {
  if (!divisors.length) return current;
  const sorted = [...divisors].sort((a, b) => a - b);
  if (current <= 0) return direction === 1 ? sorted[0] : sorted[sorted.length - 1];
  if (direction === 1) return sorted.find((d) => d > current) ?? sorted[sorted.length - 1];
  return [...sorted].reverse().find((d) => d < current) ?? sorted[0];
}

/** Direct snap keys: snap1..snap8 -> that divisor; null when the key is not a direct snap bind. Free is an independent toggle. */
export function snapDivisorForCode(code: string, binds: Record<string, string>): number | null {
  for (let n = 1; n <= 8; n++) {
    const bound = binds["snap" + n];
    if (matchesBind(code, bound)) return n;
  }
  return null;
}
