import { useEffect, useRef, useState } from "react";
import { MAX_SCROLL_SPEED, MIN_SCROLL_SPEED, SNAP_SLIDER_STOPS } from "./types";
import { isCustomSnap, nearestSliderIndex, parseSnapInput, sliderIndexForView, sliderStopAt, snapInputText } from "./lib/snapState";
import { formatOsuClock, osuEditLink } from "./lib/osuTimestamp";
import { formatTime, parseTimestamp } from "./lib/timing";
import { PauseIcon, PlayIcon } from "./components/ui/Icons";
import { t } from "./i18n/core";

export type TransportBarProps = {
  playing: boolean;
  currentMs: number;
  durationMs: number;
  onTogglePlay: () => void;
  onSeek: (ms: number) => void;
  snapDivisor: number;
  snapFree: boolean;
  snapGrid: boolean;
  onSnap: (divisor: number) => void;
  onSnapFreeChange: (free: boolean) => void;
  onSnapGridChange: (visible: boolean) => void;
  scrollSpeed: number;
  onScrollSpeed: (value: number) => void;
  jumpOpen: boolean;
  onJumpOpenChange: (open: boolean) => void;
  getSelectionTimestamp?: () => string | null;
  playDisabled?: boolean;
  playKey?: string;
  /** 播放中的平滑时钟（每帧读取），用于时间读数；缺省时用 currentMs。 */
  getCurrentMs?: () => number;
};

type CopyKind = "ms" | "timestamp";
const COPY_FEEDBACK_MS = 1000;

/** Clipboard write with a short "copied" flag; a refused clipboard silently does nothing. */
function useCopyFlag(): [CopyKind | null, (text: string, kind: CopyKind) => void] {
  const [flag, setFlag] = useState<CopyKind | null>(null);
  const timeoutRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
  }, []);
  const copy = (text: string, kind: CopyKind) => {
    void navigator.clipboard.writeText(text).then(() => {
      setFlag(kind);
      if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
      timeoutRef.current = window.setTimeout(() => setFlag(null), COPY_FEEDBACK_MS);
    }, () => {
      // Clipboard permission can be denied; leave the readout unchanged in that case.
    });
  };
  return [flag, copy];
}

function SpeedControl({ speed, onChange }: { speed: number; onChange: (value: number) => void }) {
  const nudge = (direction: -1 | 1) => onChange(direction < 0 ? Math.max(MIN_SCROLL_SPEED, speed - 1) : Math.min(MAX_SCROLL_SPEED, speed + 1));
  return (
    <div className="ce-chart-zoom flex items-center gap-1" role="group" aria-label={t("transport.timelineZoom")} title={t("transport.zoomHint")}>
      <span className="mr-1 shrink-0 whitespace-nowrap text-[11px] text-slate-500">{t("transport.timelineZoom")}</span>
      <button type="button" onClick={() => nudge(-1)} className="grid h-[22px] w-[22px] place-items-center rounded text-xs text-slate-500 transition duration-[var(--ce-motion-quick)] hover:bg-white/[0.06] hover:text-slate-200 focus-visible:outline-none" aria-label={t("transport.zoomOut")}>−</button>
      <input type="range" min={MIN_SCROLL_SPEED} max={MAX_SCROLL_SPEED} step={1} value={speed} aria-label={t("transport.timelineZoom")} onChange={(event) => onChange(Number(event.currentTarget.value))} className="w-16 accent-accent uixl:w-24" />
      <button type="button" onClick={() => nudge(1)} className="grid h-[22px] w-[22px] place-items-center rounded text-xs text-slate-500 transition duration-[var(--ce-motion-quick)] hover:bg-white/[0.06] hover:text-slate-200 focus-visible:outline-none" aria-label={t("transport.zoomIn")}>+</button>
      <span className="w-6 text-right font-mono text-[11px] tabular-nums text-slate-400">{speed}</span>
    </div>
  );
}

/** Playback transport: play/pause, copyable osu! clock, jump input, snap choice and timeline zoom. */
export function TransportBar({
  playing,
  currentMs,
  durationMs,
  onTogglePlay,
  onSeek,
  snapDivisor,
  snapFree,
  snapGrid,
  onSnap,
  onSnapFreeChange,
  onSnapGridChange,
  scrollSpeed,
  onScrollSpeed,
  jumpOpen,
  onJumpOpenChange,
  getSelectionTimestamp,
  playDisabled = false,
  playKey,
  getCurrentMs,
}: TransportBarProps) {
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [copied, copyValue] = useCopyFlag();
  const [liveMs, setLiveMs] = useState(currentMs);
  useEffect(() => {
    if (!playing || !getCurrentMs) { setLiveMs(currentMs); return; }
    let frame = 0;
    const tick = () => { setLiveMs(getCurrentMs()); frame = requestAnimationFrame(tick); };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [playing, getCurrentMs, currentMs]);
  const shownMs = playing && getCurrentMs ? liveMs : currentMs;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [snapText, setSnapText] = useState(snapInputText({ snapDivisor, snapGrid }));
  useEffect(() => { setSnapText(snapInputText({ snapDivisor, snapGrid })); }, [snapDivisor, snapGrid]);
  const sliderIndex = sliderIndexForView({ snapDivisor, snapGrid });
  const customSnap = isCustomSnap({ snapDivisor, snapGrid });
  const sliderValue = sliderIndex >= 0 ? sliderIndex : nearestSliderIndex(snapDivisor);
  const commitSnapText = () => {
    const n = parseSnapInput(snapText);
    if (n === null) setSnapText(snapInputText({ snapDivisor, snapGrid }));
    else if (n === 0) onSnapGridChange(false);
    else onSnap(n);
  };

  useEffect(() => {
    if (!jumpOpen) return;
    setDraft(formatTime(shownMs));
    setInvalid(false);
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [jumpOpen]);

  const commitJump = () => {
    const target = parseTimestamp(draft);
    if (target === null) {
      setInvalid(true);
      return;
    }
    onSeek(Math.max(0, target));
    onJumpOpenChange(false);
  };

  const copyClock = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (event.shiftKey) {
      copyValue(String(Math.round(shownMs)), "ms");
      return;
    }
    const stamp = getSelectionTimestamp?.();
    copyValue(stamp ? osuEditLink(stamp) : formatOsuClock(shownMs), "timestamp");
  };

  const playTitle = playDisabled
    ? t("transport.noAudio")
    : (playing ? t("transport.pause") : t("transport.play")) + (playKey ? " (" + playKey + ")" : "");

  return (
    <div className="ce-transport flex shrink-0 items-center gap-2.5 rounded-xl border border-white/[0.08] bg-ink-800 px-2.5 text-xs text-slate-400">
      <button
        type="button"
        onClick={onTogglePlay}
        disabled={playDisabled}
        aria-label={playing ? t("transport.pause") : t("transport.play")}
        title={playTitle}
        className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full bg-accent text-accent-on transition duration-[var(--ce-motion-quick)] hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40"
      >
        {playing ? <PauseIcon className="h-3.5 w-3.5" /> : <PlayIcon className="h-3.5 w-3.5" />}
      </button>
      {jumpOpen ? (
        <input
          ref={inputRef}
          value={draft}
          onChange={(event) => { setDraft(event.target.value); setInvalid(false); }}
          onKeyDown={(event) => {
            if (event.key === "Enter") commitJump();
            else if (event.key === "Escape") onJumpOpenChange(false);
          }}
          onBlur={() => onJumpOpenChange(false)}
          onFocus={(event) => event.currentTarget.select()}
          placeholder="mm:ss.ms"
          spellCheck={false}
          title={t("transport.jumpTitle")}
          className={"h-[26px] w-40 rounded-md bg-black/30 px-2 font-mono text-xs text-slate-100 outline-none ring-1 ring-inset transition-colors " + (invalid ? "ring-rose-400/80" : "ring-accent")}
        />
      ) : (
        <span className="flex items-baseline gap-1.5 font-mono text-[12.5px] tabular-nums">
          <button
            type="button"
            onClick={copyClock}
            className={"cursor-pointer rounded-md px-1 font-semibold transition duration-[var(--ce-motion-quick)] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent " + (copied ? "text-accent" : "text-slate-100")}
            title={getSelectionTimestamp ? t("transport.copySelTimestamp") : t("transport.copyTimestamp")}
          >
            {formatOsuClock(shownMs)}
          </button>
          <span className="text-[11px] text-slate-400">/ {formatOsuClock(durationMs)}</span>
        </span>
      )}
      {!jumpOpen && (
        <button type="button" onClick={() => onJumpOpenChange(true)} className="flex h-[26px] cursor-pointer items-center gap-1.5 rounded-md px-2 text-[11px] text-slate-500 transition duration-[var(--ce-motion-quick)] hover:bg-white/[0.06] hover:text-slate-200 focus-visible:outline-none" title={t("transport.jump")}>
          {t("transport.goTo")}<kbd className="rounded bg-white/[0.07] px-1 text-[10px] text-slate-500">Ctrl G</kbd>
        </button>
      )}
      <div className="ce-transport-tools ml-auto flex items-center gap-2 uixl:gap-3">
        <div className="ce-grid-tools flex shrink-0 items-center gap-1.5" title={t("transport.gridHint")}>
          {/* Reserve both label widths so a captured pointer stays over the same stop. */}
          <span className="ce-grid-label text-[11px] text-slate-500">
            <span style={{ visibility: snapGrid ? "visible" : "hidden" }}>{t("transport.snap")}</span>
            <span style={{ visibility: snapGrid ? "hidden" : "visible" }}>{t("transport.gridOff")}</span>
          </span>
          <div className={"ce-snap-slider " + (customSnap ? "is-custom" : "")}>
            <input
              type="range"
              min={0}
              max={SNAP_SLIDER_STOPS.length}
              step={1}
              value={sliderValue}
              aria-label={t("transport.snap")}
              aria-valuetext={snapGrid ? "1/" + snapDivisor : t("transport.gridOff")}
              onChange={(event) => {
                const index = Number(event.currentTarget.value);
                if (index === 0) onSnapGridChange(false);
                else { const divisor = sliderStopAt(index); if (divisor !== null) onSnap(divisor); }
              }}
              className="w-16 accent-accent uixl:w-24"
            />
          </div>
          <span className="flex shrink-0 items-center gap-0.5 text-[11px] text-slate-400">
            <span style={{ visibility: snapGrid ? "visible" : "hidden" }}>1/</span>
            <input
              style={{ width: 30 }}
              className="ui-input ui-input-sm h-[26px] px-1 text-center text-xs tabular-nums"
              inputMode="numeric"
              aria-label={t("transport.snapCustom")}
              aria-invalid={parseSnapInput(snapText) === null || undefined}
              value={snapText}
              onChange={(e) => {
                const raw = e.currentTarget.value.replace(/[^\d]/g, "").slice(0, 2);
                setSnapText(raw);
                const n = parseSnapInput(raw);
                if (n === 0) onSnapGridChange(false);
                else if (n !== null) onSnap(n);
              }}
              onKeyDown={(e) => {
                // 不截断冒泡：数值框里空格仍映射播放/暂停，Ctrl+S/G 也照常生效；输入字符由全局热键的文字框判断让路。
                if (e.key === "Enter") { commitSnapText(); e.currentTarget.blur(); }
                else if (e.key === "Escape") { setSnapText(snapInputText({ snapDivisor, snapGrid })); e.currentTarget.blur(); }
              }}
              onBlur={commitSnapText}
            />
          </span>
        </div>
        <div className="ce-placement" role="group" aria-label={t("transport.placement")} data-free={snapFree}>
          <button type="button" aria-pressed={!snapFree} title={t("transport.snapHint")} onClick={() => onSnapFreeChange(false)}>
            {t("transport.alignSnap")}
            {!snapGrid && !snapFree && <span className="ce-active-step">1/{snapDivisor}</span>}
          </button>
          <button type="button" aria-pressed={snapFree} title={t("transport.freeHint")} onClick={() => onSnapFreeChange(true)}>
            {t("transport.freeSnap")}
          </button>
        </div>
        <SpeedControl speed={scrollSpeed} onChange={onScrollSpeed} />
      </div>
    </div>
  );
}