import { useEffect, useRef, useState } from "react";
import type { TimingPoint } from "../types";
import { comparisonRows, windowPeaks } from "../lib/waveformComparison";
import { accentRgbCss } from "../lib/accentColor";
import { useT } from "../state/index";

/** 从 Cascadia 移植：波形校对（osu!lazer 式每拍一行）。 */
const ROWS_BEFORE = 5;
const ROWS_AFTER = 6;
const ROW_HEIGHT = 22;
const LABEL_WIDTH = 34;
const ZOOMS = [0.5, 0.25, 0.125] as const;

/**
 * 波形校对：播放头附近每一拍一行，每行以红线定的拍点为中心。
 * 鼓点排在红中线上 = 拍点对；整列偏向一侧 = 偏移不对；逐行倾斜 = BPM 不对。
 */
export function WaveformComparison({
  audioBuffer,
  timeScale,
  timingPoints,
  getCurrentTime,
  playing = false,
}: {
  audioBuffer: AudioBuffer | null;
  /** 谱面时间 → 音频时间：音频以这个倍率播放（Rate 难度 >1）。 */
  timeScale: number;
  timingPoints: TimingPoint[];
  getCurrentTime: () => number;
  /** 只有播放中才持续逐帧重绘；暂停/空闲时按需画一帧（E6）。 */
  playing?: boolean;
}) {
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState<(typeof ZOOMS)[number]>(0.25);
  const [width, setWidth] = useState(0);
  const [boxHeight, setBoxHeight] = useState(0);
  const [hasRed, setHasRed] = useState(true);
  const inputsRef = useRef({ audioBuffer, timeScale, timingPoints, getCurrentTime, zoom });
  inputsRef.current = { audioBuffer, timeScale, timingPoints, getCurrentTime, zoom };
  /** 让任意一次 React 提交都能按需请求一帧（不轮询）。 */
  const requestPaintRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.floor(entry.contentRect.width));
      setBoxHeight(Math.floor(entry.contentRect.height));
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !audioBuffer || width <= 0) return;
    const channels = Array.from({ length: audioBuffer.numberOfChannels }, (_, i) =>
      audioBuffer.getChannelData(i),
    );
    const rowsTotal = ROWS_BEFORE + ROWS_AFTER + 1;
    // 波形区填满右列剩余高度：可用高度高时行距随之变大，避免下方留一大片空白。
    const rowHeight = Math.max(ROW_HEIGHT, Math.floor((boxHeight > 0 ? boxHeight : rowsTotal * ROW_HEIGHT) / rowsTotal));
    const height = rowsTotal * rowHeight;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let lastKey = "";
    const draw = () => {
      const input = inputsRef.current;
      const layout = comparisonRows(input.timingPoints, input.getCurrentTime(), ROWS_BEFORE, ROWS_AFTER);
      // E7：key 覆盖整组行（拍/时间/标签/重拍）、beatMs 与红线；下一红线改变行集合（rows.length / 下一行）也会重绘。
      const rowSig = layout ? layout.rows.map((r) => `${r.beat}:${r.time}:${r.label}:${r.downbeat ? 1 : 0}`).join("|") : "";
      const key = layout
        ? `${layout.red.id}:${layout.red.time}:${layout.red.bpm}:${layout.red.meter}:${layout.beatMs}:${rowSig}:${input.zoom}:${input.timeScale}`
        : "none";
      if (key === lastKey) return;
      lastKey = key;
      setHasRed(layout !== null);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (!layout) return;
      const plot = width - LABEL_WIDTH;
      const centre = LABEL_WIDTH + plot / 2;
      const halfMs = layout.beatMs * input.zoom;
      const sampleRate = audioBuffer.sampleRate;

      layout.rows.forEach((row, i) => {
        const top = i * rowHeight;
        const mid = top + rowHeight / 2;
        if (row.downbeat) {
          ctx.fillStyle = "rgba(255,255,255,0.04)";
          ctx.fillRect(0, top, width, rowHeight);
        }
        ctx.fillStyle = row.downbeat ? "rgba(226,232,240,0.9)" : "rgba(148,163,184,0.7)";
        ctx.font = "10px ui-monospace, monospace";
        ctx.textBaseline = "middle";
        ctx.fillText(row.label, 4, mid);

        const startSec = ((row.time - halfMs) * input.timeScale) / 1000;
        const endSec = ((row.time + halfMs) * input.timeScale) / 1000;
        const peaks = windowPeaks(channels, sampleRate, startSec, endSec, Math.floor(plot));
        ctx.fillStyle = "rgba(148,163,184,0.85)";
        const amp = rowHeight / 2 - 2;
        for (let x = 0; x < peaks.length / 2; x++) {
          const lo = peaks[x * 2];
          const hi = peaks[x * 2 + 1];
          const y1 = mid - hi * amp;
          const y2 = mid - lo * amp;
          ctx.fillRect(LABEL_WIDTH + x, y1, 1, Math.max(1, y2 - y1));
        }
        ctx.fillStyle = "rgba(255,255,255,0.05)";
        ctx.fillRect(LABEL_WIDTH, top + rowHeight - 1, plot, 1);
      });

      ctx.fillStyle = accentRgbCss();
      ctx.fillRect(Math.round(centre), 0, 1, layout.rows.length * rowHeight);
    };
    const frame = () => {
      raf = 0;
      draw();
      // E6：只有播放中才继续逐帧；暂停/空闲画完这一帧就停，不再永久 rAF 轮询。
      if (playing) raf = requestAnimationFrame(frame);
    };
    const requestPaint = () => { if (!raf) raf = requestAnimationFrame(frame); };
    requestPaintRef.current = requestPaint;
    requestPaint();
    return () => { requestPaintRef.current = null; cancelAnimationFrame(raf); };
  }, [audioBuffer, width, boxHeight, playing]);
  // 任意 prop/state 变化（时序点、缩放、时间、播放状态）提交后按需请求一帧；没有变化就不排帧。
  useEffect(() => { requestPaintRef.current?.(); });

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] leading-snug text-slate-400">
          {!audioBuffer
            ? t("timing.loadAudioFirst")
            : hasRed
              ? t("waveCompare.hint")
              : t("waveCompare.noRed")}
        </p>
        <div className="flex shrink-0 gap-1" role="group" aria-label={t("waveCompare.zoom")}>
          {ZOOMS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={zoom === value}
              onClick={() => setZoom(value)}
              className={"rounded-lg border px-2 py-1 text-[11px] tabular-nums transition-colors duration-[var(--ce-motion-quick)] " + (
                zoom === value
                  ? "border-accent/50 bg-accent/15 text-slate-100"
                  : "border-white/10 bg-white/[0.04] text-slate-300"
              )}
            >
              ±1/{Math.round(1 / value)}
            </button>
          ))}
        </div>
      </div>
      <div ref={boxRef} className="min-h-0 w-full flex-1 overflow-hidden rounded-lg bg-white/[0.03]">
        <canvas ref={canvasRef} className="block" aria-label={t("waveCompare.title")} role="img" />
      </div>
    </div>
  );
}
