/** 通用控件：按钮 / 输入框 / 滑块 / 开关 / 分段器的外观由 controls.css 的 ui-* 规则承载。 */
import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
export type ButtonVariant = "accent" | "primary" | "secondary" | "ghost" | "danger";
const VARIANTS: Record<ButtonVariant, string> = {
  accent: "border-transparent bg-white text-ink-950 hover:bg-slate-100",
  primary: "border-white/[0.08] bg-transparent text-slate-200 hover:border-white/[0.14] hover:bg-white/[0.06] hover:text-slate-50",
  secondary: "border-white/[0.08] bg-transparent text-slate-200 hover:border-white/[0.14] hover:bg-white/[0.06] hover:text-slate-50",
  ghost: "border-transparent bg-transparent text-slate-300 hover:bg-white/[0.06] hover:text-slate-100",
  danger: "border-transparent bg-transparent text-rose-300 hover:bg-white/[0.06] hover:text-rose-200",
};
export function Button({ variant = "secondary", size = "md", className = "", children, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: "sm" | "md" | "lg" }) {
  return <button type={type} className={["ui-btn", size === "sm" ? "ui-btn-sm" : size === "lg" ? "ui-btn-lg" : "", VARIANTS[variant], className].filter(Boolean).join(" ")} {...rest}>{children}</button>;
}

/** 开关：按 ui-switch 的 data-size / aria-checked 状态绘制（CSS 负责轨道和旋钮动画）。 */
export function Toggle({ checked, onChange, disabled = false, size = "md", id, "aria-label": ariaLabel }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; size?: "sm" | "md"; id?: string; "aria-label"?: string }) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      data-size={size}
      onClick={() => onChange(!checked)}
      className="ui-switch focus-visible:outline-none"
    >
      <span className="ui-switch-pill" />
    </button>
  );
}

export function Field({ label, children, hint, stack = false }: { label: string; children: ReactNode; hint?: string; stack?: boolean }) {
  if (!stack) return <label className="flex items-center justify-between gap-3 text-xs text-slate-300"><span>{label}</span>{children}</label>;
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-slate-300">{label}</span>
      {children}
      {hint && <span className="text-[11.5px] leading-snug text-slate-500">{hint}</span>}
    </label>
  );
}

/** 滑块旋钮占位（与 CSS 的 --thumb 对齐：sm 8px / md 10px）。 */
const THUMB_ROOM = { sm: 8, md: 10 } as const;

function decimalsOf(step: number): number {
  const text = String(step);
  const dot = text.indexOf(".");
  return dot < 0 ? 0 : text.length - dot - 1;
}

/** 滑块：拖动时旋钮跟手，上报值按 step 吸附；支持方向键/PageUp/PageDown/Home/End。 */
export function Slider({
  value,
  min,
  max,
  step = 1,
  onChange,
  onChangeEnd,
  disabled = false,
  size = "md",
  className = "",
  "aria-label": ariaLabel,
  "aria-valuetext": valueText,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  onChangeEnd?: (value: number) => void;
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
  "aria-label"?: string;
  "aria-valuetext"?: string;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);
  const lastReported = useRef(value);
  const [grabValue, setGrabValue] = useState<number | null>(null);
  const [tracking, setTracking] = useState(false);
  if (!dragging.current) lastReported.current = value;

  const span = max - min || 1;
  const places = decimalsOf(step);
  const bound = (n: number) => Math.min(max, Math.max(min, n));
  const snap = (raw: number) => {
    const steps = Math.round((bound(raw) - min) / step);
    return Number(bound(min + steps * step).toFixed(places));
  };
  const shown = grabValue ?? value;
  const ratio = (bound(shown) - min) / span;

  const rawAt = (clientX: number): number => {
    const box = trackRef.current?.getBoundingClientRect();
    if (!box || box.width <= THUMB_ROOM[size]) return value;
    const room = box.width - THUMB_ROOM[size];
    const offset = Math.min(room, Math.max(0, clientX - box.left - THUMB_ROOM[size] / 2));
    return min + (offset / room) * span;
  };
  const emit = (raw: number) => {
    const next = snap(raw);
    if (next === lastReported.current) return;
    lastReported.current = next;
    onChange(next);
  };
  const begin = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus({ preventScroll: true });
    dragging.current = true;
    lastReported.current = value;
    setTracking(false);
    const raw = rawAt(e.clientX);
    setGrabValue(raw);
    emit(raw);
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const raw = rawAt(e.clientX);
    setTracking(true);
    setGrabValue(raw);
    emit(raw);
  };
  const end = () => {
    if (!dragging.current) return;
    dragging.current = false;
    setGrabValue(null);
    setTracking(false);
    onChangeEnd?.(lastReported.current);
  };
  const keyStep = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const big = Math.max(step, span / 10);
    let raw: number;
    switch (e.key) {
      case "ArrowLeft": case "ArrowDown": raw = value - step; break;
      case "ArrowRight": case "ArrowUp": raw = value + step; break;
      case "PageDown": raw = value - big; break;
      case "PageUp": raw = value + big; break;
      case "Home": raw = min; break;
      case "End": raw = max; break;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
    const next = snap(raw);
    lastReported.current = next;
    if (next !== value) onChange(next);
    onChangeEnd?.(next);
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={valueText}
      aria-disabled={disabled || undefined}
      data-size={size}
      data-active={grabValue !== null ? "" : undefined}
      data-tracking={tracking ? "" : undefined}
      className={`ui-slider ${className}`}
      style={{ "--p": ratio } as CSSProperties}
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={keyStep}
    >
      <span className="ui-slider-track" />
      <span className="ui-slider-fill" />
      <span className="ui-slider-thumb" />
    </div>
  );
}

export const INPUT_CLASS =
  "ui-input text-sm text-slate-100 placeholder:text-slate-500 transition duration-[var(--ce-motion-quick)] disabled:cursor-not-allowed disabled:opacity-45";

export function TextInput({ className = "", ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={INPUT_CLASS + " " + className} />;
}
export function NumberInput({ className = "", ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="number" {...rest} className={INPUT_CLASS + " " + className} />;
}

/** 精确数值输入：聚焦时保留用户输入的原始草稿，失焦后再按小数位回写。 */
export function PrecisionNumberInput({ value, onValueChange, maximumFractionDigits = 3, onFocus, onBlur, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: number; onValueChange: (value: number) => void; maximumFractionDigits?: number }) {
  const digits = Math.max(0, Math.min(3, Math.trunc(maximumFractionDigits)));
  const shown = Number.isFinite(value) ? String(Math.round(value * 10 ** digits) / 10 ** digits) : "—";
  const [draft, setDraft] = useState(shown);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setDraft(shown); }, [shown]);
  return (
    <NumberInput
      {...props}
      value={draft}
      onFocus={(e) => { focused.current = true; onFocus?.(e); }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === "") return;
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) onValueChange(parsed);
      }}
      onBlur={(e) => {
        // 只把显示四舍五入到 3 位，状态与导出保留原始精度。
        focused.current = false;
        setDraft(shown);
        onBlur?.(e);
      }}
    />
  );
}

/** 数值输入草稿：聚焦时保留用户原始文本；清空或只输入 "-" 等瞬时态不回调（避免清空瞬间写入 0/1），失焦后恢复规范化显示。 */
export function DraftNumberInput({ value, onValueChange, onFocus, onBlur, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { value: number; onValueChange: (value: number) => void }) {
  const shown = Number.isFinite(value) ? String(value) : "";
  const [draft, setDraft] = useState<string | null>(null);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setDraft(null); }, [shown]);
  return (
    <NumberInput
      {...props}
      value={draft ?? shown}
      onFocus={(e) => { focused.current = true; setDraft(shown); onFocus?.(e); }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === "") return;
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) onValueChange(parsed);
      }}
      onBlur={(e) => {
        focused.current = false;
        setDraft(null);
        onBlur?.(e);
      }}
    />
  );
}

export function Surface({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={"ui-surface " + className}>{children}</div>;
}

export function Chip({ selected = false, className = "", type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean }) {
  return <button type={type} {...props} aria-pressed={selected} className={"ui-chip " + className} />;
}

export function SegmentedControl<T extends string>({ value, onChange, options, size = "md", className = "", variant = "segmented" }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; size?: "sm" | "md"; className?: string; variant?: "segmented" | "tabs" }) {
  if (variant === "tabs") {
    return (
      <div className={"ui-tabs " + className} role="tablist">
        {options.map((o) => (
          <button key={o.value} type="button" role="tab" aria-selected={o.value === value} onClick={() => onChange(o.value)} className={"ui-tab" + (size === "sm" ? " ui-tab-sm" : "")}>{o.label}</button>
        ))}
      </div>
    );
  }
  return <div className={("ui-segmented " + (size === "sm" ? "ui-segmented-sm " : "") + className).trim()} role="tablist">{options.map((o) => <button key={o.value} type="button" role="tab" aria-selected={o.value === value} onClick={() => onChange(o.value)} className={"ui-segment " + (size === "sm" ? "ui-segment-sm" : "") + (o.value === value ? " bg-white/10 text-white" : "")}>{o.label}</button>)}</div>;
}
