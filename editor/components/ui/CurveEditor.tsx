/** SV 曲线编辑器：拖动关键帧与选中关键帧的控制柄，双击曲线插入关键帧，方向键微调，Delete 删除。 */
import { useCallback, useMemo, useRef, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { clampCurveHandles, svCurveValueAt, type SvKeyframe } from "../../lib/sv";
import { MAX_SV, MIN_SV } from "../../types";
import { t } from "../../i18n/core";

const PAD_X = 16;
const PAD_Y = 14;
const W = 300;
const H = 132;
type Drag = { kind: "kf" | "in" | "out"; index: number } | null;

export function CurveEditor({ keyframes, onChange, selected, onSelect, disabled }: {
  keyframes: SvKeyframe[];
  onChange: (kfs: SvKeyframe[]) => void;
  selected: number;
  onSelect: (index: number) => void;
  disabled?: boolean;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<Drag>(null);
  const curve = useMemo(() => clampCurveHandles(keyframes), [keyframes]);

  const [loSv, hiSv] = useMemo(() => {
    let lo = 1;
    let hi = 1;
    for (let i = 0; i <= 60; i++) {
      const v = svCurveValueAt(curve, i / 60);
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    for (const kf of curve) {
      lo = Math.min(lo, kf.sv, kf.sv + kf.in.y, kf.sv + kf.out.y);
      hi = Math.max(hi, kf.sv, kf.sv + kf.in.y, kf.sv + kf.out.y);
    }
    const pad = Math.max(0.15, (hi - lo) * 0.15);
    return [lo - pad, hi + pad];
  }, [curve]);

  const vx = useCallback((x: number) => PAD_X + x * W, []);
  const vy = useCallback((sv: number) => PAD_Y + H - ((sv - loSv) / (hiSv - loSv || 1)) * H, [loSv, hiSv]);

  const pointAt = useCallback((e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const px = (e.clientX - rect.left) * ((W + PAD_X * 2) / rect.width) - PAD_X;
    const py = (e.clientY - rect.top) * ((H + PAD_Y * 2) / rect.height) - PAD_Y;
    return { x: Math.max(0, Math.min(1, px / W)), sv: loSv + ((H - py) / H) * (hiSv - loSv) };
  }, [loSv, hiSv]);

  const commit = (next: SvKeyframe[]) => onChange(clampCurveHandles(next));

  const grab = (kind: "kf" | "in" | "out", index: number) => (e: ReactPointerEvent) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    svgRef.current?.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { kind, index };
    onSelect(index);
  };

  const move = (e: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag || disabled) return;
    const p = pointAt(e);
    if (!p) return;
    const next = curve.map((kf) => ({ ...kf }));
    const kf = next[drag.index];
    if (!kf) return;
    if (drag.kind === "kf") {
      const first = drag.index === 0;
      const last = drag.index === next.length - 1;
      if (!first && !last) kf.x = Math.max(next[drag.index - 1].x + 0.005, Math.min(next[drag.index + 1].x - 0.005, p.x));
      kf.sv = Math.max(MIN_SV, Math.min(MAX_SV, p.sv));
    } else if (drag.kind === "out") kf.out = { x: p.x - kf.x, y: p.sv - kf.sv };
    else kf.in = { x: p.x - kf.x, y: p.sv - kf.sv };
    commit(next);
  };

  const release = (e: ReactPointerEvent) => {
    if (!dragRef.current) return;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* 指针可能已经离开窗口 */ }
    dragRef.current = null;
  };

  const insert = (e: ReactMouseEvent) => {
    if (disabled) return;
    const p = pointAt(e);
    if (!p || p.x <= curve[0].x || p.x >= curve[curve.length - 1].x) return;
    const next = [...curve];
    let at = next.findIndex((kf) => kf.x > p.x);
    if (at < 0) at = next.length - 1;
    const gap = Math.min(p.x - next[at - 1].x, next[at].x - p.x) * 0.4;
    next.splice(at, 0, { x: p.x, sv: svCurveValueAt(curve, p.x), in: { x: -gap, y: 0 }, out: { x: gap, y: 0 } });
    commit(next);
    onSelect(at);
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (disabled) return;
    const kf = curve[selected];
    if (!kf) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      if (selected === 0 || selected === curve.length - 1) return;
      e.preventDefault();
      commit(curve.filter((_, i) => i !== selected));
      onSelect(Math.max(0, selected - 1));
      return;
    }
    const step = e.shiftKey ? 0.1 : 0.02;
    const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
    const dy = (e.key === "ArrowUp" ? step : e.key === "ArrowDown" ? -step : 0) * (hiSv - loSv);
    if (!dx && !dy) return;
    e.preventDefault();
    e.stopPropagation();
    const next = curve.map((k) => ({ ...k }));
    const target = next[selected];
    const edge = selected === 0 || selected === next.length - 1;
    if (dx && !edge) target.x = Math.max(next[selected - 1].x + 0.005, Math.min(next[selected + 1].x - 0.005, target.x + dx));
    if (dy) target.sv = Math.max(MIN_SV, Math.min(MAX_SV, target.sv + dy));
    commit(next);
  };

  const path = curve.slice(0, -1).map((a, i) => {
    const b = curve[i + 1];
    return "M " + vx(a.x) + " " + vy(a.sv) + " C " + vx(a.x + a.out.x) + " " + vy(a.sv + a.out.y) + ", " + vx(b.x + b.in.x) + " " + vy(b.sv + b.in.y) + ", " + vx(b.x) + " " + vy(b.sv);
  }).join(" ");
  const sel = curve[selected];
  const accent = "rgb(var(--ce-accent-rgb))";

  return (
    <svg
      ref={svgRef}
      viewBox={"0 0 " + (W + PAD_X * 2) + " " + (H + PAD_Y * 2)}
      className={"h-[150px] w-full touch-none select-none rounded-lg border border-white/[0.08] bg-white/[0.03] outline-none " + (disabled ? "opacity-50" : "")}
      tabIndex={disabled ? -1 : 0}
      role="application" data-sv-curve=""
      aria-label={t("curveEditor.aria")}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={release}
      onDoubleClick={insert}
      onKeyDown={onKeyDown}
    >
      <rect x={PAD_X} y={PAD_Y} width={W} height={H} fill="rgba(255,255,255,0.03)" stroke="rgba(148,163,184,0.18)" strokeWidth={0.6} />
      {loSv < 1 && hiSv > 1 && (
        <>
          <line x1={PAD_X} y1={vy(1)} x2={PAD_X + W} y2={vy(1)} stroke="rgba(148,163,184,0.35)" strokeWidth={0.6} strokeDasharray="3 3" />
          <text x={PAD_X + 3} y={vy(1) - 2} fontSize={7} fill="rgba(148,163,184,0.65)">1×</text>
        </>
      )}
      <path d={path} fill="none" stroke={accent} strokeWidth={1.8} strokeLinecap="round" />
      {sel && !disabled && (
        <>
          {selected > 0 && (
            <>
              <line x1={vx(sel.x)} y1={vy(sel.sv)} x2={vx(sel.x + sel.in.x)} y2={vy(sel.sv + sel.in.y)} stroke="rgba(255,255,255,0.4)" strokeWidth={0.8} />
              <rect x={vx(sel.x + sel.in.x) - 3} y={vy(sel.sv + sel.in.y) - 3} width={6} height={6} fill="#fff" stroke={accent} strokeWidth={1} className="cursor-grab" onPointerDown={grab("in", selected)} />
            </>
          )}
          {selected < curve.length - 1 && (
            <>
              <line x1={vx(sel.x)} y1={vy(sel.sv)} x2={vx(sel.x + sel.out.x)} y2={vy(sel.sv + sel.out.y)} stroke="rgba(255,255,255,0.4)" strokeWidth={0.8} />
              <rect x={vx(sel.x + sel.out.x) - 3} y={vy(sel.sv + sel.out.y) - 3} width={6} height={6} fill="#fff" stroke={accent} strokeWidth={1} className="cursor-grab" onPointerDown={grab("out", selected)} />
            </>
          )}
        </>
      )}
      {curve.map((kf, i) => (
        <circle
          key={i}
          cx={vx(kf.x)}
          cy={vy(kf.sv)}
          r={i === selected ? 5 : 4}
          fill={i === selected ? accent : "#fff"}
          stroke={i === selected ? "#fff" : accent}
          strokeWidth={1.2}
          className={disabled ? "" : "cursor-grab"}
          onPointerDown={grab("kf", i)}
        />
      ))}
    </svg>
  );
}
