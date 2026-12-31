import { useEffect, useRef } from "react";
import { drawCover } from "./canvasDraw";
import { parallaxScale } from "../lib/interfaceFeel";

let lastPointer = { x: -1, y: -1 };
if (typeof window !== "undefined") {
  window.addEventListener("pointermove", (e) => { lastPointer = { x: e.clientX, y: e.clientY }; }, { passive: true, capture: true });
}

/** The cover canvas used behind the Design and Timing views: the same drawCover,
 *  scrim, blur and pointer parallax as the editor canvas. */
export function CoverBackdrop({ url, dimBackground = 0, backgroundBlur = 0, extraDim = 0.5, className }: { url?: string | null; dimBackground?: number; backgroundBlur?: number; extraDim?: number; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!url) { canvas.width = canvas.height = 0; return; }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let image: HTMLImageElement | null = null;
    let live = true;
    const img = new Image();
    img.onload = () => { if (live) image = img; };
    img.src = url;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
    }
    let x = 0, y = 0, tx = 0, ty = 0, raf = 0, last = performance.now();
    const targetFor = (px: number, py: number) => {
      const w = window.innerWidth, h = window.innerHeight;
      if (w < 1 || h < 1 || px < 0 || py < 0) return [0, 0] as const;
      const reach = 10 * parallaxScale();
      const clamp = (v: number) => Math.max(-reach, Math.min(reach, v));
      return [clamp((px / w - 0.5) * 2 * reach), clamp((py / h - 0.5) * 2 * reach)] as const;
    };
    [tx, ty] = targetFor(lastPointer.x, lastPointer.y);
    x = tx; y = ty;
    const move = (e: PointerEvent) => {
      if (reduce) return;
      [tx, ty] = targetFor(e.clientX, e.clientY);
    };
    window.addEventListener("pointermove", move, { passive: true, capture: true });
    let paintedX = NaN, paintedY = NaN, paintedDpr = 0;
    let paintedImage: HTMLImageElement | null = null;
    const tick = (now: number) => {
      if (!live) return;
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      if (!reduce) {
        const k = 1 - Math.exp(-7 * dt);
        x += (tx - x) * k;
        y += (ty - y) * k;
      }
      const dpr = window.devicePixelRatio || 1;
      // Sync the backing store inside the same frame as the draw: resizing in a
      // separate ResizeObserver callback left a painted frame of blank canvas
      // (a black flash) whenever the sidebar opened or closed.
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      const resized = canvas.width !== targetW || canvas.height !== targetH;
      if (!resized && paintedImage === image && paintedDpr === dpr &&
          Math.abs(x - paintedX) < 0.05 && Math.abs(y - paintedY) < 0.05) {
        raf = requestAnimationFrame(tick);
        return;
      }
      paintedImage = image;
      paintedDpr = dpr;
      paintedX = x;
      paintedY = y;
      if (resized) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const cssW = canvas.width / dpr, cssH = canvas.height / dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.globalAlpha = 1;
      const blur = Math.max(0, backgroundBlur);
      const spread = Math.ceil(10 * parallaxScale()) + 1 + blur * 2;
      if (image) {
        ctx.filter = blur > 0 ? `blur(${blur}px)` : "none";
        drawCover(ctx, image, x - spread, y - spread, cssW + spread * 2, cssH + spread * 2);
        ctx.filter = "none";
      }
      const dim = Math.min(1, Math.max(0, dimBackground / 100) + extraDim);
      if (dim > 0) {
        ctx.globalAlpha = dim;
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, cssW, cssH);
        ctx.globalAlpha = 1;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      live = false;
      img.onload = null;
      img.removeAttribute("src");
      image = null;
      canvas.width = canvas.height = 0;
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move, { capture: true });
    };
  }, [url, dimBackground, backgroundBlur, extraDim]);
  return <canvas ref={canvasRef} aria-hidden className={className} />;
}
