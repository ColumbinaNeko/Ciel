export const LANE_WHITE = "#e9e9f0";
export const LANE_BLUE = "#5bc0ff";
export const LANE_GOLD = "#fbbf24";

export type LaneColourScheme = "default" | "colourblind";

type Palette = readonly [neutral: string, vivid: string, centre: string];

const PALETTES: Record<LaneColourScheme, Palette> = {
  default: [LANE_WHITE, LANE_BLUE, LANE_GOLD],
  colourblind: ["#f2f2f2", "#e69f00", "#56b4e9"],
};

let currentScheme: LaneColourScheme = "default";

export function setLaneColourScheme(next: LaneColourScheme): void {
  currentScheme = next;
}

/** Even key counts alternate neutral/vivid from the left; odd counts add a centre lane and mirror. */
export function defaultLaneColour(column: number, keyCount: number, current: LaneColourScheme = currentScheme): string {
  const [neutral, vivid, centre] = PALETTES[current] ?? PALETTES.default;
  if (keyCount % 2 === 0) return column % 2 === 0 ? neutral : vivid;
  if (column * 2 === keyCount - 1) return centre;
  return column % 2 === 0 ? vivid : neutral;
}
