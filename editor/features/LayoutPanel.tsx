import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useT } from "../state/index";
import { Slider } from "../components/ui/Controls";
import {
  MAX_HIT_POSITION,
  MIN_HIT_POSITION,
  type PlayfieldBounds,
} from "../lib/playfieldGeometry";

const LAYOUT_PANEL_WIDTH = 380;

/**
 * 每帧读取画布上报的轨道位置；只有四个边值之一变化时才写进 state，
 * 因此通常一整段拖动只产生必要的重渲染。
 */
function useBoundsSnapshot(source: { current: PlayfieldBounds | null }) {
  const [snapshot, setSnapshot] = useState<PlayfieldBounds | null>(null);
  useEffect(() => {
    let frame = 0;
    const sample = () => {
      frame = requestAnimationFrame(sample);
      const live = source.current;
      if (!live) return;
      setSnapshot((previous) => {
        if (
          previous &&
          previous.left === live.left &&
          previous.width === live.width &&
          previous.hitY === live.hitY &&
          previous.height === live.height
        ) {
          return previous;
        }
        return { ...live };
      });
    };
    frame = requestAnimationFrame(sample);
    return () => cancelAnimationFrame(frame);
  }, [source]);
  return snapshot;
}

/**
 * 盖在轨道和判定线上的点按区域。拖动判定线会把横向位置实时写回，
 * 判定键素材跟着手指走。
 */
export function PlayfieldHandles({
  boundsRef,
  previewScale = 1,
  hitPosition,
  upscroll,
  selected,
  onSelect,
  onHitPosition,
}: {
  boundsRef: { current: PlayfieldBounds | null };
  previewScale?: number;
  hitPosition: number;
  upscroll: boolean;
  selected: string | null;
  onSelect: (target: string) => void;
  onHitPosition: (value: number) => void;
}) {
  const t = useT();
  const bounds = useBoundsSnapshot(boundsRef);
  const grab = useRef<{ pointerY: number; initialHit: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  if (!bounds) return null;

  const isReceptorTarget = selected === "receptor";
  const isPlayfieldTarget = selected === "playfield";
  const hot = isReceptorTarget || dragging;

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    grab.current = { pointerY: event.clientY, initialHit: hitPosition };
    setDragging(true);
    onSelect("receptor");
  };
  const dragTo = (event: React.PointerEvent<HTMLDivElement>) => {
    const held = grab.current;
    if (!held) return;
    const pixels = (event.clientY - held.pointerY) / previewScale;
    const desired = Math.round(held.initialHit + (upscroll ? pixels : -pixels));
    onHitPosition(Math.min(MAX_HIT_POSITION, Math.max(MIN_HIT_POSITION, desired)));
  };
  const endDrag = () => {
    grab.current = null;
    setDragging(false);
  };

  return (
    <>
      <div
        onPointerDown={(event) => {
          if (event.button === 0) onSelect("playfield");
        }}
        className={`pointer-events-auto absolute top-0 cursor-pointer rounded-lg outline-offset-2 transition-[outline-color,background-color] duration-150 ${
          isPlayfieldTarget
            ? "bg-white/[0.03] outline outline-2 outline-accent/70"
            : "outline outline-1 outline-transparent hover:bg-white/[0.02] hover:outline-white/25"
        }`}
        style={{ left: bounds.left, width: bounds.width, height: bounds.height }}
      />
      <div
        onPointerDown={startDrag}
        onPointerMove={dragTo}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="group pointer-events-auto absolute flex cursor-ns-resize touch-none items-center"
        style={{
          left: bounds.left - 12,
          width: bounds.width + 24,
          top: bounds.hitY - 14,
          height: 28,
        }}
      >
        <div
          className={`mx-3 h-[3px] w-full rounded-full transition-[background-color,box-shadow] duration-150 ${
            hot
              ? "bg-accent shadow-[0_0_14px_rgba(232,104,104,0.9)]"
              : "bg-transparent group-hover:bg-white/50"
          }`}
        />
        <span
          className={`pointer-events-none absolute right-full mr-2 whitespace-nowrap rounded-md px-2 py-0.5 text-[10px] font-semibold tabular-nums shadow-lg transition-opacity duration-150 ${
            hot
              ? "bg-accent text-accent-on opacity-100"
              : "bg-ink-900/85 text-slate-200 opacity-0 group-hover:opacity-100"
          }`}
        >
          {t("hud.receptor")} · {hitPosition} px
        </span>
        <span className="pointer-events-none absolute left-full ml-2 flex flex-col items-center text-[9px] leading-[9px] text-white/60 opacity-0 transition-opacity group-hover:opacity-100">
          ▲<br />▼
        </span>
      </div>
    </>
  );
}

/** 面板里的一行滑杆：左边标题，右边当前值，下面是一条小型滑杆。 */
export function SliderRow({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-sm text-slate-200">
        <span>{label}</span>
        <span className="font-medium tabular-nums text-slate-300">{display}</span>
      </div>
      <Slider
        size="sm"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={onChange}
        aria-label={label}
      />
    </div>
  );
}

function DisclosureChevron({ expanded }: { expanded: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform duration-[var(--ce-motion-enter)] ease-[var(--ce-ease-emphasized)] motion-reduce:transition-none ${
        expanded ? "rotate-90" : ""
      }`}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

/** 布局面板里的一个可展开项。 */
export type LayoutTarget = {
  id: string;
  name: string;
  description: string;
  illustration: ReactNode;
  /** 折叠时右侧显示的简短当前值。 */
  summary?: string;
  /** 该项还能在画面上直接拖动时，追在说明后面的提示。 */
  dragHint?: string;
  controls: () => ReactNode;
};

export type LayoutGroup = { label: string; targets: LayoutTarget[] };

function TargetRow({
  target,
  expanded,
  onToggle,
  registerRow,
}: {
  target: LayoutTarget;
  expanded: boolean;
  onToggle: () => void;
  registerRow: (id: string, element: HTMLDivElement | null) => void;
}) {
  return (
    <div
      ref={(element) => registerRow(target.id, element)}
      className={`rounded-xl border transition-colors duration-150 ${
        expanded
          ? "border-white/10 bg-white/[0.04]"
          : "border-transparent hover:bg-white/[0.03]"
      }`}
    >
      <div className="flex items-center gap-1 pr-1">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl py-1.5 pl-2 pr-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          <span className="h-7 w-9 shrink-0 overflow-hidden rounded-md border border-white/10 bg-ink-900/70">
            <span className="block h-full w-full scale-[1.35]">{target.illustration}</span>
          </span>
          <span
            title={target.name}
            className={`min-w-0 flex-1 truncate text-sm text-slate-100 ${
              expanded ? "font-semibold" : "font-medium"
            }`}
          >
            {target.name}
          </span>
          <span
            title={target.summary}
            className="min-w-0 max-w-[45%] shrink truncate text-right text-[11px] tabular-nums text-slate-500"
          >
            {target.summary}
          </span>
          <DisclosureChevron expanded={expanded} />
        </button>
      </div>
      {expanded && (
        <div className="layout-page-in flex flex-col gap-4 px-3 pb-3 pt-1">
          <p className="text-[11px] leading-snug text-slate-500">
            {target.description}
            {target.dragHint && ` ${target.dragHint}`}
          </p>
          {target.controls()}
        </div>
      )}
    </div>
  );
}

/**
 * 布局浮层的侧面板：按组列出可调整项，点一项展开它的滑杆。
 * 从画面句柄选中某项时，对应行会自动滚进视野。渲染到 `#ce-portal-host`（没有就用 body）。
 */
export function LayoutPanel({
  title,
  overline,
  groups,
  selected,
  onSelect,
  onDone,
  hint,
}: {
  title: string;
  overline: string;
  groups: LayoutGroup[];
  selected: string | null;
  onSelect: (id: string | null) => void;
  onDone: () => void;
  hint: string;
}) {
  const t = useT();
  const rowElements = useRef(new Map<string, HTMLDivElement>());
  const registerRow = (id: string, element: HTMLDivElement | null) => {
    if (element) rowElements.current.set(id, element);
    else rowElements.current.delete(id);
  };

  // 在画面上点中一个元素 → 展开对应行，并让它留在滚动视野里。
  useEffect(() => {
    if (!selected) return;
    rowElements.current.get(selected)?.scrollIntoView({
      block: "nearest",
      behavior: "smooth",
    });
  }, [selected]);

  const portalHost = document.getElementById("ce-portal-host") ?? document.body;

  return createPortal(
    <aside
      aria-label={title}
      className="layout-editor-panel layout-panel-in fixed inset-y-0 left-0 z-[120] flex flex-col border-r border-white/10 bg-ink-900 shadow-[12px_0_40px_-12px_rgba(0,0,0,0.7)]"
      style={{ width: LAYOUT_PANEL_WIDTH }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <header className="flex items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-accent-soft">
            {overline}
          </div>
          <h2 className="mt-0.5 text-lg font-semibold text-slate-50">{title}</h2>
        </div>
        <button
          type="button"
          onClick={onDone}
          className="shrink-0 rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-accent-on shadow-sm transition hover:bg-accent-soft active:scale-[0.97]"
        >
          {t("common.done")}
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 [scrollbar-gutter:stable]">
        <div className="flex flex-col gap-4">
          {groups.map((group) => (
            <div key={group.label} className="flex flex-col gap-0.5">
              <span className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                {group.label}
              </span>
              {group.targets.map((target) => {
                const expanded = selected === target.id;
                return (
                  <TargetRow
                    key={target.id}
                    target={target}
                    expanded={expanded}
                    onToggle={() => onSelect(expanded ? null : target.id)}
                    registerRow={registerRow}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <footer className="flex items-center justify-between gap-3 border-t border-white/[0.07] px-5 py-3">
        <p className="min-w-0 text-[11px] leading-snug text-slate-500">{hint}</p>
      </footer>
    </aside>,
    portalHost,
  );
}
