export type JudgementWindows = {
  max: number; hit300: number; hit200: number; hit100: number; hit50: number; miss: number;
};

type Curve = { atZero: number; atFive: number; atTen: number };
function interpolate(od: number, curve: Curve): number {
  if (od >= 5) return curve.atFive + (curve.atTen - curve.atFive) * ((od - 5) / 5);
  return curve.atFive + (curve.atZero - curve.atFive) * ((od - 5) / 5);
}

const CURVES: Record<keyof JudgementWindows, Curve> = {
  max: { atZero: 22.4, atFive: 19.4, atTen: 13.9 },
  hit300: { atZero: 64, atFive: 49, atTen: 34 },
  hit200: { atZero: 97, atFive: 82, atTen: 67 },
  hit100: { atZero: 127, atFive: 112, atTen: 97 },
  hit50: { atZero: 151, atFive: 136, atTen: 121 },
  miss: { atZero: 188, atFive: 173, atTen: 158 },
};

/** Hit windows (ms at 1x) for osu!mania lazer given the map OD. */
export function maniaJudgementWindows(od: number): JudgementWindows {
  const value = Number.isFinite(od) ? Math.min(10, Math.max(0, od)) : 0;
  const out = {} as JudgementWindows;
  for (const name of Object.keys(CURVES) as (keyof JudgementWindows)[]) {
    out[name] = Math.round(interpolate(value, CURVES[name]) - 0.5) + 0.5;
  }
  return out;
}
