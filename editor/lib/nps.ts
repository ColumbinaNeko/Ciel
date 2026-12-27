/** The density curve is a sum of gaussians rather than integer buckets, so a steady rhythm reads as a flat line. */
export const NPS_SMOOTHING_MS = 500;

export function noteDensity(
  times: readonly number[],
  startMs: number,
  stepMs: number,
  count: number,
  smoothingMs = Math.max(NPS_SMOOTHING_MS, stepMs * 0.6),
): number[] {
  if (count <= 0 || !(stepMs > 0)) return [];
  const sigma = Math.max(1, smoothingMs);
  const subdivisions = Math.max(1, Math.ceil((8 * stepMs) / sigma));
  const cell = stepMs / subdivisions;
  const reach = Math.ceil((3 * sigma) / cell);
  const origin = startMs + stepMs / 2 - reach * cell;
  const cells = (count - 1) * subdivisions + 2 * reach + 1;

  const histogram = new Float64Array(cells);
  for (const t of times) {
    const at = Math.round((t - origin) / cell);
    if (at >= 0 && at < cells) histogram[at] += 1;
  }

  const amplitude = 1000 / (sigma * Math.sqrt(2 * Math.PI));
  const kernel = new Float64Array(2 * reach + 1);
  for (let k = -reach; k <= reach; k++) {
    const d = k * cell;
    kernel[k + reach] = Math.exp(-(d * d) / (2 * sigma * sigma)) * amplitude;
  }
  const floor = amplitude / 20;
  const values: number[] = new Array(count);
  for (let j = 0; j < count; j++) {
    const base = j * subdivisions;
    let total = 0;
    for (let k = 0; k < kernel.length; k++) {
      const hits = histogram[base + k];
      if (hits) total += hits * kernel[k];
    }
    values[j] = total < floor ? 0 : total;
  }
  return values;
}