/** 悬浮的整谱缩略图：点击/拖动跳转、拖标题移动、拖右下角改变大小；显示轨道配色、选区、红线与当前视口范围。 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { ManiaNote, TimingPoint } from "../types";
import { subscribeEditorViewport, type EditorViewportChannel } from "../lib/editorViewport";
import type { LaneColourScheme } from "../lib/laneColours";
import { t } from "../i18n/core";
import { STORAGE_KEYS, readStorage, writeJSON } from "../../app/storage";

const HEADER_H = 22;
const MIN_W = 160, MAX_W = 640, MIN_H = 64, MAX_H = 280;

type Rect = { x: number; y: number; w: number; h: number };

function clampRect(r: Rect): Rect {
  const w = Math.max(MIN_W, Math.min(MAX_W, Math.round(r.w)));
  const h = Math.max(MIN_H, Math.min(MAX_H, Math.round(r.h)));
  const maxX = typeof window === "undefined" ? r.x : Math.max(0, window.innerWidth - w);
  const maxY = typeof window === "undefined" ? r.y : Math.max(0, window.innerHeight - h);
  return { w, h, x: Math.max(0, Math.min(maxX, Math.round(r.x))), y: Math.max(0, Math.min(maxY, Math.round(r.y))) };
}

function readRect(): Rect {
  try {
    const raw = readStorage(STORAGE_KEYS.mapOverviewRect);
    if (raw) {
      const r = JSON.parse(raw) as Partial<Rect>;
      if ([r.x, r.y, r.w, r.h].every((v) => typeof v === "number" && Number.isFinite(v))) {
        return clampRect({ x: r.x!, y: r.y!, w: r.w!, h: r.h! });
      }
    }
  } catch { /* ignore */ }
  return { x: 56, y: 56, w: 300, h: 104 };
}

function clock(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const m = Math.floor(total / 60000);
  const s = Math.floor(total / 1000) % 60;
  return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}

const LANE_COLOURS: Record<LaneColourScheme, string[]> = {
  default: ["#8fa3ff", "#b4c0ff", "#b4c0ff", "#8fa3ff"],
  colourblind: ["#f2f2f2", "#e69f00", "#56b4e9", "#f2f2f2"],
};

export type MapOverviewProps = {
  notes: readonly ManiaNote[];
  keyCount: number;
  durationMs: number;
  currentMs: number;
  timingPoints?: readonly TimingPoint[];
  selectionIds?: ReadonlySet<string> | null;
  laneColourScheme?: LaneColourScheme;
  viewport?: EditorViewportChannel;
  onSeek: (ms: number) => void;
  onClose: () => void;
};

export function MapOverview({ notes, keyCount, durationMs, currentMs, timingPoints, selectionIds, laneColourScheme = "default", viewport, onSeek, onClose }: MapOverviewProps) {
  const [rect, setRect] = useState<Rect>(readRect);
  const [, setViewportTick] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ kind: "move" | "resize"; px: number; py: number; rect: Rect } | null>(null);

  useEffect(() => { writeJSON(STORAGE_KEYS.mapOverviewRect, rect); }, [rect]);
  useEffect(() => {
    if (!viewport) return;
    return subscribeEditorViewport(viewport, () => setViewportTick((n) => n + 1));
  }, [viewport]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const W = Math.max(40, canvas.clientWidth), H = Math.max(20, canvas.clientHeight);
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "rgb(20, 21, 29)";
    ctx.fillRect(0, 0, W, H);

    const total = Math.max(1, durationMs);
    const cols = Math.max(1, Math.min(18, Math.round(keyCount)));
    const laneW = W / cols;

    // 红线（非继承时间点）标记
    for (const tp of timingPoints ?? []) {
      if (!tp.uninherited || !Number.isFinite(tp.time) || tp.time < 0 || tp.time > total) continue;
      const x = (tp.time / total) * W;
      ctx.fillStyle = "rgba(248, 113, 113, 0.5)";
      ctx.fillRect(x, 0, 1, H);
    }

    // 音符：每个音符按所在列与时间画竖条（LN 画整段）。
    const palette = (LANE_COLOURS[laneColourScheme] ?? LANE_COLOURS.default);
    for (const n of notes) {
      if (n.column < 0 || n.column >= cols) continue;
      const startT = Number.isFinite(n.startTime) ? Math.max(0, n.startTime) : 0;
      const endT = n.endTime !== undefined && n.endTime > startT ? n.endTime : startT;
      const y0 = Math.max(0, Math.min(H, (startT / total) * H));
      const y1 = Math.max(y0, Math.min(H, (endT / total) * H));
      const selected = selectionIds?.has(n.id) === true;
      const colour = selected ? "rgb(var(--ce-accent-rgb))" : palette[n.column % palette.length];
      ctx.globalAlpha = selected ? 0.95 : 0.72;
      ctx.fillStyle = selected ? "#cbd5ff" : colour;
      ctx.fillRect(n.column * laneW + 0.5, y0, Math.max(1, laneW - 1), Math.max(1.5, y1 - y0));
    }
    ctx.globalAlpha = 1;

    // 当前可见范围（若画布已上报视口）
    const visible = viewport?.current;
    if (visible && Number.isFinite(visible.from) && Number.isFinite(visible.to) && visible.to > visible.from) {
      const yTop = Math.max(0, Math.min(H, (visible.from / total) * H));
      const yBottom = Math.max(yTop, Math.min(H, (visible.to / total) * H));
      ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
      ctx.fillRect(0, yTop, W, Math.max(2, yBottom - yTop));
      ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, yTop + 0.5, W - 1, Math.max(1, yBottom - yTop - 1));
    }

    // 播放头
    const y = Math.max(0, Math.min(H, (Math.max(0, currentMs) / total) * H));
    ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
    ctx.fillRect(0, Math.min(H - 1.5, Math.max(0, y - 1)), W, 2);
  }, [notes, keyCount, durationMs, currentMs, timingPoints, selectionIds, laneColourScheme, viewport, rect.w, rect.h]);

  const seekAt = (clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const box = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientY - box.top) / Math.max(1, box.height)));
    onSeek(ratio * Math.max(1, durationMs));
  };

  const beginDrag = (kind: "move" | "resize") => (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    dragRef.current = { kind, px: event.clientX, py: event.clientY, rect };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onDragMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.px, dy = event.clientY - drag.py;
    if (drag.kind === "move") setRect(clampRect({ ...drag.rect, x: drag.rect.x + dx, y: drag.rect.y + dy }));
    else setRect(clampRect({ ...drag.rect, w: drag.rect.w + dx, h: drag.rect.h + dy }));
  };
  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
  };

  return (
    <div className="ce-map-overview" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} data-map-overview="">
      <div
        className="ce-map-overview-head"
        style={{ height: HEADER_H, touchAction: "none" }}
        onPointerDown={beginDrag("move")}
        onPointerMove={onDragMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        title={t("overview.title")}
      >
        <span className="ce-map-overview-title">{t("overview.title")}</span>
        <span className="ce-map-overview-actions">
          <span className="ce-map-overview-time">{clock(currentMs)} / {clock(durationMs)}</span>
          <button
            type="button"
            className="ce-map-overview-close"
            aria-label={t("overview.close")}
            title={t("overview.close")}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onClose}
          >×</button>
        </span>
      </div>
      <canvas
        ref={canvasRef}
        className="ce-map-overview-canvas"
        style={{ height: rect.h - HEADER_H, touchAction: "none" }}
        aria-label={t("overview.aria")}
        onPointerDown={(event) => { if (event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); seekAt(event.clientY); }}
        onPointerMove={(event) => { if (event.buttons & 1) seekAt(event.clientY); }}
        onPointerUp={(event) => { try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ } }}
      />
      <div
        className="ce-map-overview-resize"
        style={{ touchAction: "none" }}
        role="button"
        tabIndex={-1}
        aria-label={t("overview.resize")}
        title={t("overview.resize")}
        onPointerDown={beginDrag("resize")}
        onPointerMove={onDragMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.2"><path d="M11 4 4 11M11 8 8 11" /></svg>
      </div>
    </div>
  );
}
