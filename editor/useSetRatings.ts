/** 谱面集内各难度的 SR：通过能力层逐个读取 .osu（Web 走 api/chart，桌面走 ciel_load_chart），再用 starRating 的 Mania 算法求星数。
 *  结果以 folder::file 为键缓存。 */
import { resourceStats as stats } from "../shared/resourceStats";
import { useEffect, useState } from "react";
import { loadChartFor } from "../app/capabilities";
import type { SongSet } from "../app/contracts/model";
import { setKey, sourceOf } from "../app/setIdentity";
import { parseOsu, type OsuChart } from "./osu";
import { computeStarRating } from "./lib/starRating";
import type { ManiaNote } from "./types";

const NO_NOTES: ManiaNote[] = [];
export function chartToManiaNotes(chart: OsuChart | null): ManiaNote[] {
  if (!chart) return NO_NOTES;
  return chart.notes.map((n) => {
    const endTime = n.isHold && n.endTime !== null && n.endTime > n.time ? n.endTime : undefined;
    return {
      id: "n" + n.index, column: n.column, startTime: n.time, endTime, hitSound: n.hitsound,
      sampleSet: n.sampleSet, additionSet: n.additionSet, sampleIndex: n.sampleIndex,
      sampleVolume: n.sampleVolume, sampleFile: n.sampleFile,
    };
  });
}

/** Only the active set owns ratings. Reopening it rereads saved edits. */
export function useSetRatings(suite: SongSet | null): Record<string, number> {
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const scope = suite ? setKey(suite) : "";
  const folder = suite?.folder;
  const signature = JSON.stringify(suite?.diffs.map(d => [d.file, d.keys]));
  useEffect(() => {
    setRatings({});
    // G7：cachedRatings 表示当前缓存里保留的星数（不是本次会话累计计算过的次数）。
    stats.cachedRatings = 0;
    if (!suite || !folder || !scope) return;
    const source = sourceOf(suite);
    const result: Record<string, number> = {};
    const queue = suite.diffs.values();
    let alive = true;
    async function run() {
      while (alive) {
        const d = queue.next().value;
        if (!d) return;
        stats.ratingJobs++;
        try {
          const text = await loadChartFor(source, folder!, d.file);
          if (!alive) return;
          const chart = parseOsu(text);
          result[scope + "::" + d.file] = computeStarRating(chartToManiaNotes(chart), chart.keys);
          stats.cachedRatings = Object.keys(result).length;
        } catch { /* Leave unreadable charts unrated. */ }
        finally { stats.ratingJobs--; }
      }
    }
    void Promise.all([run(), run(), run()]).then(() => { if (alive) setRatings(result); });
    return () => { alive = false; stats.cachedRatings = 0; };
  }, [folder, scope, signature, suite?.updated]);
  return ratings;
}
