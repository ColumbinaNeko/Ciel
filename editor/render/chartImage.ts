import { activeTimingAt, beatLength, redPoints, noteSnapColour, noteSnapDivisor } from "../lib/timing";
import type { VideoExportSource } from "./videoExport";
import { drawCover } from "../features/canvasDraw";
import { fit } from "./cards";
import { FONT_STACK } from "../lib/fontStack";

type Source = Pick<VideoExportSource, "notes" | "keyCount" | "timingPoints" | "info">;
const width = 2700, margin = 30, header = 390, cell = 244;
type Bar = { start: number; end: number; beats: number };

// Retain only the banner pixels. The caller transfers ownership of the original.
export function compactBanner(image: ImageBitmap): ImageBitmap {
  if (typeof OffscreenCanvas === "undefined") return image;
  // Preserve the exact 90:13 aspect ratio without enlarging small covers.
  const units = Math.min(30, Math.floor(image.width / 90), Math.floor(image.height / 13));
  if (units < 1 || image.width * image.height <= 90 * 13 * units * units) return image;
  try {
    const strip = new OffscreenCanvas(90 * units, 13 * units);
    const ctx = strip.getContext("2d");
    if (!ctx) return image;
    ctx.imageSmoothingQuality = "high";
    drawCover(ctx, image, 0, 0, strip.width, strip.height);
    const banner = strip.transferToImageBitmap();
    image.close();
    return banner;
  } catch {
    return image;
  }
}

// Red points restart a measure. A partial measure ends exactly at the next red.
export function planImage(source: Source, perColumn: 2 | 4 | 8) {
  const { notes, timingPoints, keyCount } = source;
  let first = Infinity, lastHead = -Infinity, lastTail = -Infinity;
  for (const n of notes) {
    first = Math.min(first, n.startTime);
    lastHead = Math.max(lastHead, n.startTime);
    lastTail = Math.max(lastTail, n.endTime ?? n.startTime);
  }
  const reds = redPoints(timingPoints);
  let red = activeTimingAt(first, timingPoints);
  let index = reds.indexOf(red) + 1;
  const meter = () => Math.max(1, Math.round(red.meter || 4));
  const step = beatLength(red.bpm) * meter();
  let start = red.time + Math.floor((first - red.time + .5) / step) * step;
  const bars: Bar[] = [];
  while (start <= lastHead + .5 || start < lastTail - .5) {
    if (bars.length >= 65536) throw new Error("chart too long");
    while (index < reds.length && reds[index].time <= start + .001) red = reds[index++];
    const beat = beatLength(red.bpm);
    const end = Math.min(start + beat * meter(), reds[index]?.time ?? Infinity);
    if (!(end > start) || !Number.isFinite(end)) throw new Error("invalid timing");
    bars.push({ start, end, beats: (end - start) / beat });
    start = end;
  }
  if (!bars.length) throw new Error("empty chart");
  function position(ms: number) {
    let lo = 0, hi = bars.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (bars[mid].start <= ms + .5) lo = mid;
      else hi = mid;
    }
    const bar = bars[lo];
    return lo + Math.max(0, Math.min(1, (ms - bar.start) / (bar.end - bar.start)));
  }
  const columns = Math.max(1, Math.floor((width - margin*2) / (40 + keyCount*14)));
  // 2, 4 and 8 bars per column all cover the same eight bars per page slot.
  const capacity = columns * 8;
  const sheets = Math.ceil(bars.length / capacity);
  const objects = notes.map(n => {
    const head = position(n.startTime);
    return { lane: n.column, head, tail: n.endTime == null ? head : position(n.endTime),
      time: n.startTime, colour: "" };
  });
  const byPage = Array.from({ length: sheets }, (): typeof objects => []);
  for (const n of objects) {
    const firstPage = Math.floor(n.head / capacity);
    const lastPage = Math.max(firstPage, Math.ceil(n.tail / capacity) - 1);
    for (let page = firstPage; page <= lastPage; page++) byPage[page].push(n);
  }
  return { bars, columns, sheets, objects, byPage, perColumn,
    count: Math.ceil(bars.length / perColumn), rows: 8 / perColumn };
}

export function refoldImage(plan: ReturnType<typeof planImage>, perColumn: 2 | 4 | 8) {
  return { ...plan, perColumn, count: Math.ceil(plan.bars.length / perColumn), rows: 8 / perColumn };
}

export function drawImagePage(canvas: HTMLCanvasElement, src: Source, plan: ReturnType<typeof planImage>,
  cover: ImageBitmap | null, rgb: string, page: number, snap: boolean, scale = 1) {
  const { columns, rows, count, perColumn, bars, sheets } = plan;
  const objects = plan.byPage[page];
  if (snap) {
    for (const n of objects) n.colour ||= noteSnapColour(noteSnapDivisor(n.time, src.timingPoints));
  }
  const from = page * columns * rows;
  const to = Math.min(count, from + columns * rows);
  const rowH = perColumn * cell + 58;
  const height = header + Math.ceil((to-from)/columns)*rowH + 58;
  if (canvas.width !== width * scale) canvas.width = width * scale;
  if (canvas.height !== height * scale) canvas.height = height * scale;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("canvas");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.textAlign = "left";
  const accent = "rgb(" + rgb + ")";
  const tint = (alpha: number) => "rgba(" + rgb + "," + alpha + ")";
  const { info, keyCount } = src;
  ctx.fillStyle = "#101119";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = tint(.09);
  ctx.fillRect(0, 0, width, height);
  if (cover) drawCover(ctx, cover, 0, 0, width, header);
  else {
    ctx.fillStyle = tint(.55);
    ctx.fillRect(0, 0, width, header);
  }
  const shade = ctx.createLinearGradient(0, 0, width, 0);
  shade.addColorStop(0, "rgba(9,11,21,.96)");
  shade.addColorStop(.46, "rgba(9,11,21,.77)");
  shade.addColorStop(.8, "rgba(9,11,21,.15)");
  shade.addColorStop(1, "rgba(9,11,21,.5)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, header);
  const label = (s: string, y: number, size: number, colour: string, weight = 600) => {
    const l = fit(ctx, s, weight, size, Math.min(32,size), 1380);
    ctx.font = l.font;
    ctx.fillStyle = colour;
    ctx.fillText(l.text, 62, y);
  };
  label(info.artist, 78, 34, "#dce0ed");
  label(info.title, 169, 76, "#ffffff", 750);
  label([info.difficulty,info.credit].filter(Boolean).join("   /   "), 242, 40, "#eef0fb");
  label(info.sub, 332, 33, "#f9faff");
  ctx.fillStyle = accent;
  ctx.fillRect(62, 274, 92, 6);
  ctx.fillRect(0, header-3, width, 3);
  const pitch = (width - margin*2) / columns;
  const lane = (pitch-38)/keyCount;
  const x = (col: number) => margin + 30 + (col-from)%columns * pitch;
  const bottom = (col: number) => header + Math.floor((col-from)/columns)*rowH + rowH - 26;
  ctx.font = "500 15px " + FONT_STACK;
  ctx.textAlign = "right";
  for (let c = from; c < to; c++) {
    const left = x(c), base = bottom(c);
    for (let k = 0; k < keyCount; k++) {
      ctx.fillStyle = k%2 ? "rgba(0,0,0,.22)" : "rgba(0,0,0,.33)";
      ctx.fillRect(left+k*lane, base-cell*perColumn, lane-1, cell*perColumn);
    }
    for (let j = 0; j < perColumn; j++) {
      const id = c*perColumn+j;
      if (!bars[id]) break;
      const y = base-j*cell;
      ctx.fillStyle = "#b7bbc9";
      ctx.fillText(String(id+1), left-4, y+4);
      ctx.fillStyle = "rgba(255,255,255,.35)";
      ctx.fillRect(left, y, lane*keyCount, 2);
      const beats = bars[id].beats;
      ctx.fillStyle = "rgba(255,255,255,.09)";
      for (let b=1; b<Math.min(beats,32); b++) ctx.fillRect(left, y-cell*b/beats, lane*keyCount, 1);
    }
  }
  // Split bodies at folds, drawing heads only once and above all bodies.
  ctx.globalAlpha = .62;
  for (const n of objects) {
    if (n.tail <= n.head) continue;
    const end = Math.min(to, Math.ceil(n.tail/perColumn));
    ctx.fillStyle = snap ? n.colour : accent;
    for (let c=Math.max(from,Math.floor(n.head/perColumn)); c<end; c++) {
      const low = Math.max(0,n.head-c*perColumn), high = Math.min(perColumn,n.tail-c*perColumn);
      if (high > low) ctx.fillRect(x(c)+(n.lane+.13)*lane, bottom(c)-high*cell, lane*.74, (high-low)*cell);
    }
  }
  ctx.globalAlpha = 1;
  for (const n of objects) {
    const c = Math.floor(n.head/perColumn);
    if (c<from || c>=to) continue;
    ctx.fillStyle = snap ? n.colour : n.lane%2 ? "#ffcadf" : "#f5f5fc";
    ctx.fillRect(x(c)+n.lane*lane, bottom(c)-(n.head%perColumn)*cell-5, lane-1, 6);
  }
  ctx.font = "600 22px " + FONT_STACK;
  ctx.fillStyle = "#bec2d4";
  ctx.textAlign = "left";
  ctx.fillText("C I E L    /    CHART PREVIEW", margin, height-20);
  ctx.textAlign = "right";
  ctx.fillText((page+1)+"  /  "+sheets, width-margin, height-20);
}
