function bounce(t: number): number {
  if (t < 1 / 2.75) return 7.5625 * t * t;
  if (t < 2 / 2.75) return 7.5625 * (t - 1.5 / 2.75) ** 2 + 0.75;
  if (t < 2.5 / 2.75) return 7.5625 * (t - 2.25 / 2.75) ** 2 + 0.9375;
  return 7.5625 * (t - 2.625 / 2.75) ** 2 + 0.984375;
}
function inward(group: number, t: number): number {
  if (group <= 3) return t ** (group + 2);
  if (group === 4) return 1 - Math.cos((t * Math.PI) / 2);
  if (group === 5) return 2 ** (10 * t - 10);
  if (group === 6) return 1 - Math.sqrt(1 - t * t);
  if (group === 7) return 2 ** (10 * t - 10) * Math.cos(((1 - t) * Math.PI * 2) / 0.3);
  if (group === 8) return t * t * (2.70158 * t - 1.70158);
  return 1 - bounce(1 - t);
}
export function ease(id: number, t: number): number {
  if (t <= 0 || t >= 1 || !Number.isInteger(id) || id <= 0 || id > 34) return t;
  if (id === 1) return t * (2 - t);
  if (id === 2) return t * t;
  if (id === 26 || id === 27) return 1 - 2 ** (-10 * t) * Math.cos((t * Math.PI) / (id === 26 ? 0.3 : 0.6));
  const code = id >= 28 ? id - 2 : id;
  const group = Math.floor(code / 3) - 1;
  if (code % 3 === 0) return inward(group, t);
  if (code % 3 === 1) return 1 - inward(group, 1 - t);
  return t < 0.5 ? inward(group, t * 2) / 2 : 1 - inward(group, 2 - t * 2) / 2;
}
