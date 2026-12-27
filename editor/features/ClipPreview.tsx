import { memo, useEffect, useRef } from "react";
import type { NoteClip } from "../state/clipboardStore";
import { defaultLaneColour } from "../lib/laneColours";
/** 剪贴板图案缩略图：列宽随键数、按相对时间从下往上排。 */
export const ClipThumb = memo(function ClipThumb({ clip, keyCount, small = false }: { clip: NoteClip; keyCount: number; small?: boolean }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const cellW = small ? 5 : 8;
  const w = Math.max(1, keyCount) * cellW;
  const h = small ? 22 : 44;
  useEffect(() => {
    const canvas = ref.current; const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.ceil(w * dpr); canvas.height = Math.ceil(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const maxTime = Math.max(1, ...clip.notes.map((n) => n.endTime ?? n.startTime));
    const pad = 3;
    const ty = (t: number) => h - pad - (t / maxTime) * (h - pad * 2);
    for (const n of clip.notes) {
      ctx.fillStyle = defaultLaneColour(n.column, keyCount);
      const x = n.column * cellW + 1;
      const y = ty(n.startTime);
      if (n.endTime !== undefined && n.endTime > n.startTime) { const y2 = ty(n.endTime); ctx.fillRect(x, y2, cellW - 2, Math.max(1, y - y2)); ctx.fillRect(x, y - 1.5, cellW - 2, 3); ctx.fillRect(x, y2 - 1.5, cellW - 2, 3); }
      else ctx.fillRect(x, y - 1.5, cellW - 2, 3);
    }
  }, [clip, keyCount, cellW, w, h]);
  return <canvas ref={ref} style={{ width: w, height: h }} className="block shrink-0 rounded bg-black/25" aria-hidden />;
});
