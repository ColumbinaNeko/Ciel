import type { ManiaNote, TimingPoint } from "../types";
/** 选中图案导出图片：Ciel 编辑器目前只读，这里保留一个最小渲染入口（PNG 预览用）。 */
export function renderPatternCard(info: { notes: ManiaNote[]; keyCount: number; timingPoints: TimingPoint[]; title?: string; difficulty?: string; upscroll?: boolean }): Promise<Blob | null> {
  if (typeof document === "undefined") return Promise.resolve(null);
  try {
    const canvas = document.createElement("canvas");
    const w = 720, h = Math.max(240, 48 + info.notes.length * 8);
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return Promise.resolve(null);
    ctx.fillStyle = "#14151d"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#e8ecff"; ctx.font = "600 16px sans-serif";
    ctx.fillText(info.title ?? "Pattern", 16, 28);
    ctx.fillStyle = "#7c93e8";
    ctx.fillText((info.difficulty ?? "") + " · " + info.keyCount + "K", 16, 50);
    const t0 = info.notes.reduce((m, n) => Math.min(m, n.startTime), Infinity);
    const t1 = info.notes.reduce((m, n) => Math.max(m, n.endTime ?? n.startTime), t0);
    const span = Math.max(1, t1 - t0);
    const laneW = 56, x0 = w - 20 - laneW * info.keyCount;
    info.notes.forEach((n) => {
      const y = 64 + ((n.startTime - t0) / span) * (h - 80);
      ctx.fillRect(x0 + n.column * laneW + 4, y, laneW - 8, 6);
    });
    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
  } catch { return Promise.resolve(null); }
}
