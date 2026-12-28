/** 谱面集内各难度的 SR：通过能力层逐个读取 .osu（Web 走 api/chart，桌面走 ciel_load_chart），再用 starRating 的 Mania 算法求星数。
 *  结果以 folder::file 为键缓存。 */
import { useEffect, useState } from "react";
import { loadChartFor } from "../app/capabilities";
import type { SetSource, SongSet } from "../app/contracts/model";
import { setKey, sourceOf } from "../app/setIdentity";
import { parseOsu, type OsuChart } from "./osu";
import { computeStarRating } from "./lib/starRating";
import type { ManiaNote } from "./types";

const NO_NOTES: ManiaNote[] = [];
export function chartToManiaNotes(chart: OsuChart | null): ManiaNote[] {
  if (!chart) return NO_NOTES;
  return chart.notes.map((n) => {
    const endTime = n.isHold && n.endTime !== null && n.endTime > n.time ? n.endTime : undefined;
    return { id: "n" + n.index, column: n.column, startTime: n.time, endTime, hitSound: n.hitsound };
  });
}

const cache = new Map<string, number>();
const inflight = new Map<string, Promise<number>>();

async function fetchStar(folder: string, file: string, key: string, source: SetSource): Promise<number> {
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  let pending = inflight.get(key);
  if (!pending) {
    pending = loadChartFor(source, folder, file)
      .then((text) => {
        const chart = parseOsu(text);
        const star = computeStarRating(chartToManiaNotes(chart), chart.keys);
        cache.set(key, star);
        inflight.delete(key);
        return star;
      })
      .catch(() => {
        inflight.delete(key);
        // 读取失败的难度不写缓存（下次进入可重试）；先按 0 显示，不阻塞其它行。
        return 0;
      });
    inflight.set(key, pending);
  }
  return pending;
}

/** 返回「集合身份::file」-> 星数；尚未算出的难度不在表中（行内显示占位）。不同曲库/本地项目里的同名 set 不串缓存。 */
export function useSetRatings(suite: SongSet | null): Record<string, number> {
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const folder = suite?.folder ?? "";
  const scope = suite ? setKey(suite) : "";
  const source = sourceOf(suite);
  const diffs = suite?.diffs ?? [];
  const signature = diffs.map((d) => d.file + "|" + d.keys).join(",");
  useEffect(() => {
    if (!folder || !scope || diffs.length === 0) { setRatings({}); return; }
    let alive = true;
    const keys = diffs.map((d) => scope + "::" + d.file);
    const initial: Record<string, number> = {};
    for (const key of keys) { const star = cache.get(key); if (star !== undefined) initial[key] = star; }
    setRatings(initial);
    const missing = diffs.filter((d) => !cache.has(scope + "::" + d.file));
    if (missing.length === 0) return;
    let remaining = missing.length;
    for (const d of missing) {
      const key = scope + "::" + d.file;
      void fetchStar(folder, d.file, key, source).then((star) => {
        if (!alive) return;
        remaining -= 1;
        if (remaining === 0) {
          const next: Record<string, number> = {};
          for (const k of keys) { const s = cache.get(k); if (s !== undefined) next[k] = s; }
          setRatings(next);
        }
      });
    }
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, folder, signature]);
  return ratings;
}