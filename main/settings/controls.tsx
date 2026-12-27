import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { playUiFeedback } from "./store";
import type { CielSettings } from "./schema";
import { useAppLanguage } from "../../app/i18n";
import { translateSettings } from "./i18n";

export type SectionProps = {
  settings: CielSettings;
  update: (patch: Partial<CielSettings>) => void;
};

/* ------------------------------------------------------------------ */
/* 搜索                                                                */
/* ------------------------------------------------------------------ */

/** 当前搜索词；为空表示不筛选。由设置页放在整棵树上。 */
export const SettingsQueryContext = createContext("");

export function matchesSetting(query: string, parts: readonly (string | undefined)[]): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = parts.filter((part): part is string => typeof part === "string").join(" ").toLowerCase();
  return words.every((word) => haystack.includes(word));
}

/* ------------------------------------------------------------------ */
/* 卡片与行                                                            */
/* ------------------------------------------------------------------ */

export function SettingsSection(props: {
  title: string;
  description?: string;
  note?: string;
  badge?: string;
  desktopOnly?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="cs-card" data-desktop-only={props.desktopOnly ? "true" : undefined}>
      <header className="cs-card-head">
        <div className="cs-card-title-row">
          <h3 className="cs-card-title">{props.title}</h3>
          {props.badge ? <span className="cs-chip">{props.badge}</span> : null}
        </div>
        {props.description ? <p className="cs-card-desc">{props.description}</p> : null}
      </header>
      <div className="cs-card-rows">{props.children}</div>
      {props.note ? <p className="cs-card-note">{props.note}</p> : null}
    </section>
  );
}

export function SettingRow(props: {
  label: string;
  hint?: ReactNode;
  /** 额外搜索词，帮助用英文或别名找到这一行。 */
  keywords?: readonly string[];
  children?: ReactNode;
  indent?: boolean;
  disabled?: boolean;
  htmlFor?: string;
  stacked?: boolean;
}) {
  const lang = useAppLanguage();
  const query = useContext(SettingsQueryContext);
  const hintText = typeof props.hint === "string" ? props.hint : undefined;
  const searchable = [props.label, hintText, ...(props.keywords ?? [])];
  if (!matchesSetting(query, searchable)) return null;
  const hint = props.hint;
  return (
    <div
      className={"cs-row" + (props.indent ? " is-indented" : "") + (props.stacked ? " is-stacked" : "")}
      data-setting=""
      data-disabled={props.disabled ? "true" : undefined}
    >
      <div className="cs-row-copy">
        <div className="cs-row-label">
          {props.htmlFor ? <label htmlFor={props.htmlFor}>{props.label}</label> : props.label}
          {props.disabled ? <span className="cs-mini">{translateSettings(lang, "common.disabled")}</span> : null}
        </div>
        {hint !== undefined && hint !== "" ? <div className="cs-row-hint">{hint}</div> : null}
      </div>
      {props.children !== undefined ? <div className="cs-row-control">{props.children}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 基础控件                                                            */
/* ------------------------------------------------------------------ */

export function Toggle(props: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  const lang = useAppLanguage();
  const title = props.disabled
    ? translateSettings(lang, "common.toggleDisabled")
    : props.checked
      ? translateSettings(lang, "common.toggleOn")
      : translateSettings(lang, "common.toggleOff");
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.label}
      title={title}
      className={"cs-switch" + (props.checked ? " is-on" : "")}
      disabled={props.disabled}
      onClick={() => {
        if (props.disabled) return;
        props.onChange(!props.checked);
        playUiFeedback("switch");
      }}
    >
      <span className="cs-switch-thumb" aria-hidden="true" />
    </button>
  );
}

export function RangeSlider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (next: number) => void;
  format: (value: number) => string;
  disabled?: boolean;
  id?: string;
  /** 拖动经过中间值时是否给一声轻反馈（默认关闭，避免连续响）。 */
  tickFeedback?: boolean;
}) {
  const span = props.max - props.min;
  const ratio = span > 0 ? Math.min(1, Math.max(0, (props.value - props.min) / span)) : 0;
  const fillStyle = { "--cs-fill": Math.round(ratio * 1000) / 10 + "%" } as CSSProperties;
  return (
    <div className="cs-range-wrap" data-disabled={props.disabled ? "true" : undefined}>
      <input
        id={props.id}
        className="cs-range"
        type="range"
        aria-label={props.label}
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        disabled={props.disabled}
        style={fillStyle}
        onChange={(event) => {
          if (props.disabled) return;
          const next = Number(event.target.value);
          if (!Number.isFinite(next)) return;
          props.onChange(next);
          if (props.tickFeedback) playUiFeedback("tap");
        }}
      />
      <output className="cs-range-value" htmlFor={props.id}>{props.format(props.value)}</output>
    </div>
  );
}

export type Option<T extends string> = { value: T; label: string; disabled?: boolean };

export function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (next: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="cs-seg" role="group" aria-label={props.label} data-disabled={props.disabled ? "true" : undefined}>
      {props.options.map((option) => {
        const active = option.value === props.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            className={"cs-seg-item" + (active ? " is-on" : "")}
            disabled={props.disabled || option.disabled}
            onClick={() => {
              if (props.disabled || option.disabled || active) return;
              props.onChange(option.value);
              playUiFeedback("tap");
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function Select<T extends string>(props: {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (next: T) => void;
  disabled?: boolean;
  id?: string;
  title?: string;
}) {
  return (
    <span className="cs-select-wrap" data-disabled={props.disabled ? "true" : undefined}>
      <select
        id={props.id}
        className="cs-select"
        aria-label={props.label}
        title={props.title}
        value={props.value}
        disabled={props.disabled}
        onChange={(event) => {
          const next = event.target.value as T;
          if (next === props.value) return;
          props.onChange(next);
          playUiFeedback("tap");
        }}
      >
        {props.options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
      <span className="cs-select-caret" aria-hidden="true">▾</span>
    </span>
  );
}

/** 需要按住一段时间才触发的危险按钮（恢复默认设置）。 */
export function HoldButton(props: {
  label: string;
  ariaLabel?: string;
  holdMs: number;
  onConfirm: () => void;
  disabled?: boolean;
  variant?: "danger" | "ghost";
}) {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const frame = useRef(0);
  const state = useRef({ holding: false, start: 0 });
  const hold = useRef(props.holdMs);
  hold.current = props.holdMs;
  const confirm = useRef(props.onConfirm);
  confirm.current = props.onConfirm;
  const lang = useAppLanguage();

  const cancel = useCallback(() => {
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = 0;
    state.current.holding = false;
    setHolding(false);
    setProgress(0);
  }, []);

  const step = useCallback(function tick(now: number) {
    if (!state.current.holding) return;
    const duration = Math.max(1, hold.current);
    const next = Math.min(1, (now - state.current.start) / duration);
    setProgress(next);
    if (next >= 1) {
      state.current.holding = false;
      frame.current = 0;
      setHolding(false);
      setProgress(0);
      confirm.current();
      playUiFeedback("confirm");
      return;
    }
    frame.current = requestAnimationFrame(tick);
  }, []);

  const start = useCallback(() => {
    if (props.disabled || state.current.holding) return;
    state.current.holding = true;
    state.current.start = performance.now();
    setHolding(true);
    setProgress(0);
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(step);
  }, [props.disabled, step]);

  useEffect(() => {
    return () => {
      if (frame.current) cancelAnimationFrame(frame.current);
      state.current.holding = false;
    };
  }, []);

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    start();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* 某些浏览器不支持捕获，后面的 pointerleave 仍会取消 */
    }
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    if (!event.repeat) start();
  };
  const onKeyUp = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    cancel();
  };

  const seconds = Math.max(0.1, hold.current / 1000);
  return (
    <button
      type="button"
      className={"cs-hold" + (props.variant === "ghost" ? " is-ghost" : "") + (holding ? " is-holding" : "")}
      aria-label={props.ariaLabel ?? translateSettings(lang, "common.holdAria", { label: props.label, seconds: seconds.toFixed(1) })}
      title={translateSettings(lang, "common.holdTitle", { seconds: seconds.toFixed(1) })}
      disabled={props.disabled}
      onPointerDown={onPointerDown}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={cancel}
      onContextMenu={(event) => event.preventDefault()}
    >
      <span className="cs-hold-fill" aria-hidden="true" style={{ width: (progress * 100).toFixed(1) + "%" }} />
      <span className="cs-hold-label">{holding ? translateSettings(lang, "common.holdRelease") : props.label}</span>
    </button>
  );
}

/** 按钮本体的小圆角样式，给“恢复默认”等普通按钮复用。 */
export function ActionButton(props: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  ghost?: boolean;
}) {
  return (
    <button
      type="button"
      className={"cs-action" + (props.ghost ? " is-ghost" : "")}
      disabled={props.disabled}
      title={props.title}
      onClick={() => {
        if (props.disabled) return;
        props.onClick();
        playUiFeedback("tap");
      }}
    >
      {props.children}
    </button>
  );
}
