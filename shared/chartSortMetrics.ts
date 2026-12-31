// Scan only timing and object rows, without materialising an editor document.
export function chartSortMetrics(text: string) {
  let section = "", peak = 0, first = Infinity, last = -Infinity;
  for (const [raw] of text.matchAll(/[^\r\n]+/g)) {
    const line = raw.trim();
    if (line.startsWith("[")) { section = line.toLowerCase(); continue; }
    if (!line || line.startsWith("//")) continue;
    if (section === "[timingpoints]") {
      const cols = line.split(",", 7);
      const beat = Number(cols[1]);
      if (beat > 0 && Number.isFinite(beat) && cols[6]?.trim() !== "0")
        peak = Math.max(peak, 60000 / beat);
    } else if (section === "[hitobjects]") {
      const cols = line.split(",", 6);
      const start = Number(cols[2]), type = Number(cols[3]);
      if (!cols[2]?.trim() || !Number.isFinite(start) || !(type & 129)) continue;
      const tail = type & 128 ? Number(cols[5]?.split(":", 1)[0]) : start;
      first = Math.min(first, start);
      last = Math.max(last, start, Number.isFinite(tail) ? tail : start);
    }
  }
  return {
    peakBpm: peak > 0 && Number.isFinite(peak) ? Math.round(peak * 100) / 100 : null,
    spanMs: first <= last ? last - first : null,
  };
}
