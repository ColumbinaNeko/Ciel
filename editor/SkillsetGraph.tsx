import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronDownIcon } from "./components/ui/Icons";
import { nextSkillsetBar } from "./lib/skillsetNav";
import { t } from "./i18n/core";
import { SKILLSET_KEYS, skillsetLabel, type SkillsetKey, type SkillsetPoint } from "./skillset";

/** Fixed category colours, keyed by skill (order follows SKILLSET_KEYS). */
export const SKILLSET_COLOURS: Record<SkillsetKey, string> = {
  stream: "#3987e5",
  jumpstream: "#d95926",
  handstream: "#199e70",
  jackspeed: "#c98500",
  chordjack: "#d55181",
  technical: "#008300",
};

const HEADER_HEIGHT = 22;
const BARS_HEIGHT = 30;
const GAP_PX = 2;
const CLOSE_ANIMATION_MS = 150;
const TOOLTIP_HALF_WIDTH = 90;

type Props = {
  updating?: boolean;
  open: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  points: SkillsetPoint[] | null;
  duration: number;
  keyCount: number;
  supported: boolean;
  onSeek: (ms: number) => void;
};

type Bar = { key: SkillsetKey; x: number; w: number; h: number; index: number };

function strongestSkill(point: SkillsetPoint): SkillsetKey {
  let top = SKILLSET_KEYS[0];
  for (const key of SKILLSET_KEYS) {
    if (point.values[key] > point.values[top]) top = key;
  }
  return top;
}

function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}

/** Layout the bars for the current pixel width; points are evenly spaced windows of the track. */
function layoutBars(points: SkillsetPoint[] | null, duration: number, width: number): Bar[] {
  if (!points?.length || !(duration > 0) || width <= 0) return [];
  let peak = 10;
  for (const point of points) peak = Math.max(peak, point.values[strongestSkill(point)]);
  const pixelsPerSecond = width / (duration / 1000);
  const bars: Bar[] = [];
  points.forEach((point, index) => {
    const key = strongestSkill(point);
    const x = point.startSec * pixelsPerSecond;
    const available = Math.min(width - x, (point.endSec - point.startSec) * pixelsPerSecond);
    const w = Math.max(1, available - GAP_PX);
    const ratio = Math.max(0, point.values[key]) / peak;
    const h = Math.max(3, Math.pow(ratio, 1.5) * (BARS_HEIGHT - 6) + 3);
    if (x < width) bars.push({ key, x, w, h, index });
  });
  return bars;
}

/** Height-animated host: mounts on demand and stays around briefly while collapsing away. */
export function SkillsetGraph({ updating, open, collapsed, onToggleCollapsed, points, duration, keyCount, supported, onSeek }: Props) {
  const [present, setPresent] = useState(open);
  useEffect(() => {
    if (open) {
      setPresent(true);
      return;
    }
    const timer = window.setTimeout(() => setPresent(false), CLOSE_ANIMATION_MS);
    return () => window.clearTimeout(timer);
  }, [open]);
  if (!present) return null;
  const height = open ? (collapsed ? HEADER_HEIGHT : HEADER_HEIGHT + BARS_HEIGHT) : 0;
  return (
    <div className="ce-skill-fold overflow-hidden" data-folded={collapsed || !open} style={{ height }}>
      <SkillsetStrip updating={updating} collapsed={collapsed} onToggleCollapsed={onToggleCollapsed} points={points} duration={duration} keyCount={keyCount} supported={supported} onSeek={onSeek} />
    </div>
  );
}

function SkillsetStrip({ updating, collapsed, onToggleCollapsed, points, duration, keyCount, supported, onSeek }: Omit<Props, "open">) {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const [stripWidth, setStripWidth] = useState(0);
  const [cursor, setCursor] = useState<{ fraction: number; points: Props["points"] } | null>(null);

  useEffect(() => {
    const node = stripRef.current;
    if (!node) return;
    const observer = new ResizeObserver((entries) => setStripWidth(entries[0].contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (collapsed) setCursor(null);
  }, [collapsed]);

  const bars = useMemo(() => layoutBars(points, duration, stripWidth), [points, duration, stripWidth]);
  const shares = useMemo(() => {
    const times = new Map<SkillsetKey, number>();
    let total = 0;
    for (const point of points ?? []) {
      const key = strongestSkill(point);
      const seconds = Math.min(duration / 1000, point.endSec) - Math.max(0, point.startSec);
      if (seconds <= 0 || !(point.values[key] > 0)) continue;
      total += seconds;
      times.set(key, (times.get(key) ?? 0) + seconds);
    }
    return SKILLSET_KEYS.filter(key => times.has(key)).map(key => ({
      key, percent: (times.get(key)! * 100 / total).toFixed(1),
    }));
  }, [points, duration]);
  const fractionAt = (clientX: number) => {
    const rect = stripRef.current?.getBoundingClientRect();
    return rect?.width ? (clientX - rect.left) / rect.width : -1;
  };
  const barAt = (fraction: number) => {
    const seconds = fraction * duration / 1000;
    return points?.findIndex(point => seconds >= point.startSec && seconds < point.endSec) ?? -1;
  };
  const hover = cursor && cursor.points === points && !collapsed
    ? { index: barAt(cursor.fraction), x: cursor.fraction * stripWidth } : null;
  const hovered = hover && points ? points[hover.index] : null;
  const hoveredBar = hover ? bars.find((bar) => bar.index === hover.index) : undefined;
  const pressLabel = collapsed ? t("skillset.expand") : t("skillset.collapse");
  const focusBar = (bar: Bar) => {
    const point = points?.[bar.index];
    if (!point) return;
    const middle = (point.startSec * 1000 + Math.min(duration, point.endSec * 1000)) / 2;
    setCursor({ fraction: middle / duration, points });
  };

  const onStripKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (collapsed || !supported || !points || bars.length === 0) return;
    // 空格保留给编辑器播放/暂停；技能条只接管 Enter 跳转。
    if (event.key === "Enter") {
      const target = hovered;
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      onSeek(target.startSec * 1000);
      return;
    }
    if (event.key === "Escape") {
      setCursor(null);
      return;
    }
    const from = hover ? bars.findIndex((bar) => bar.index === hover.index) : -1;
    const next = nextSkillsetBar(from, event.key, bars.length);
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    focusBar(bars[next]);
  };

  const portal = typeof document !== "undefined" ? document.getElementById("ce-portal-host") : null;
  const tooltipLeft = stripRef.current && hover
    ? stripRef.current.getBoundingClientRect().left + Math.min(Math.max(TOOLTIP_HALF_WIDTH, hover.x), stripWidth - TOOLTIP_HALF_WIDTH)
    : 0;
  const tooltipTop = stripRef.current ? stripRef.current.getBoundingClientRect().top - HEADER_HEIGHT - 6 : 0;
  const orderedSkills = hovered ? [...SKILLSET_KEYS].sort((a, b) => hovered.values[b] - hovered.values[a]) : [];

  return (
    <div className="w-full select-none">
      <div className="flex items-center gap-2.5 overflow-hidden whitespace-nowrap pl-1.5 pr-2 text-2xs leading-none text-slate-400" style={{ height: HEADER_HEIGHT }}>
        <button type="button" onClick={onToggleCollapsed} aria-expanded={!collapsed} aria-label={pressLabel} title={pressLabel} className="flex items-center gap-1 rounded px-1 py-px text-2xs leading-none font-medium text-slate-400 transition duration-[var(--ce-motion-quick)] hover:bg-white/[0.06] hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
          <ChevronDownIcon className={"h-3 w-3 transition-transform duration-[var(--ce-motion-enter)] ease-[var(--ce-ease-emphasized)] " + (collapsed ? "rotate-180" : "")} />
          {t("skillset.title")}
        </button>
        <div className="ce-skill-legend" hidden={collapsed}>
        {updating && <span>{t("skillset.estimating")}</span>}
        {supported ? (
          <>
            {shares.map(({ key, percent }) => (
              <span key={key} title={t("skillset.share")} className={"flex items-center gap-1 transition-opacity duration-[var(--ce-motion-quick)] " + (collapsed ? "opacity-0" : "opacity-100")}>
                <span className="inline-block h-2 w-2 shrink-0 rounded-sm" style={{ background: SKILLSET_COLOURS[key] }} />
                {skillsetLabel(key, keyCount)} <span className="tabular-nums text-slate-200">{percent}%</span>
              </span>
            ))}
            {!collapsed && points?.length === 0 && <span>{t("skillset.empty")}</span>}
            {!collapsed && !points && <span className="text-slate-500">{t("skillset.estimating")}</span>}
          </>
        ) : (
          <span className="text-slate-500">{t("skillset.unsupported")}</span>
        )}
        </div>
      </div>
      <div
        ref={stripRef}
        data-skill-bars=""
        className="relative w-full rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60"
        style={{ height: BARS_HEIGHT }}
        data-editor-keys="own"
        tabIndex={!collapsed && supported && bars.length > 0 ? 0 : -1}
        role={supported && bars.length > 0 ? "slider" : undefined}
        aria-label={t("skillset.aria")}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, bars.length - 1)}
        aria-valuenow={hoveredBar ? bars.indexOf(hoveredBar) : 0}
        aria-valuetext={hovered ? clock(hovered.startSec) + " – " + clock(hovered.endSec) : undefined}
        onKeyDown={onStripKey}
        onFocus={() => { if (supported && bars.length > 0 && !hover) focusBar(bars[0]); }}
        onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setCursor(null); }}
        onMouseMove={(event) => {
          if (collapsed || !supported) return;
          const fraction = fractionAt(event.clientX);
          setCursor(barAt(fraction) >= 0 ? { fraction, points } : null);
        }}
        onMouseLeave={() => setCursor(null)}
        onClick={(event) => {
          const index = barAt(fractionAt(event.clientX));
          if (index >= 0 && points) onSeek(points[index].startSec * 1000);
        }}
      >
        {supported && (
          <svg width={stripWidth} height={BARS_HEIGHT} className={bars.length ? "block cursor-pointer" : "block"}>
            {bars.map((bar) => (
              <rect
                key={bar.index}
                x={bar.x + GAP_PX / 2}
                y={BARS_HEIGHT - bar.h}
                width={bar.w}
                height={bar.h}
                rx={Math.min(2, bar.w / 2)}
                fill={SKILLSET_COLOURS[bar.key]}
                opacity={hover ? (hover.index === bar.index ? 0.95 : 0.4) : 0.72}
              />
            ))}
          </svg>
        )}
      </div>
      {hover && hovered && portal && createPortal(
        <div
          role="tooltip"
          className="pointer-events-none fixed z-50 w-44 -translate-x-1/2 -translate-y-full rounded-xl border border-white/[0.08] bg-ink-800 px-2.5 py-1.5 text-2xs shadow-[var(--ce-shadow-float)]"
          style={{ left: tooltipLeft, top: tooltipTop }}
        >
          <div className="mb-1 whitespace-nowrap tabular-nums text-slate-400">{clock(hovered.startSec)} – {clock(hovered.endSec)} · MSD</div>
          {orderedSkills.map((key, rank) => (
            <div key={key} style={{ opacity: rank < 2 ? 1 : .72, fontWeight: rank < 2 ? 600 : 400 }} className="flex items-center gap-1.5 text-2xs leading-5 text-slate-300">
              <span className="inline-block h-2 w-2 shrink-0 rounded-sm" style={{ background: SKILLSET_COLOURS[key] }} />
              {rank < 2 && hovered.values[key] > 0 && <span>{t(rank === 0 ? "skillset.primary" : "skillset.secondary")}</span>}
              <span className="min-w-0 flex-1 truncate">{skillsetLabel(key, keyCount)}</span>
              <span className="w-9 shrink-0 text-right tabular-nums text-slate-200">{hovered.values[key].toFixed(1)}</span>
            </div>
          ))}
        </div>,
        portal,
      )}
    </div>
  );
}
