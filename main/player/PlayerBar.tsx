import type { CSSProperties, PointerEvent } from "react";
import { useEffect, useRef, useState } from "react";
import { media } from "../../media";
import type { PlayMode } from "../../media/types";
import { useMedia } from "./useMedia";
import { Cover } from "../Cover";
import { translateApp, useAppLanguage } from "../../app/i18n";
import type { SongSet, Diff } from "../types";

// Only pointer interaction returns focus to the library. Tab keeps native range navigation.
function playerRange(fraction: number) {
  const release = (event: PointerEvent<HTMLInputElement>) => {
    if (event.isPrimary && document.activeElement === event.currentTarget) event.currentTarget.blur();
  };
  return {
    style: { "--played": Math.max(0, Math.min(1, fraction)) * 100 + "%" } as CSSProperties,
    onPointerUp: release,
    onPointerCancel: release,
    onLostPointerCapture: release,
  };
}

/** 播放模式图标：顺序=右箭头，列表循环=两箭头环，单曲循环=两箭头环中间一个 1。 */
function ModeIcon({ mode }: { mode: PlayMode }) {
  const common = { viewBox: "0 0 24 24", width: 16, height: 16, fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const, style: { display: "block" } };
  if (mode === "sequential") return <svg {...common}><path d="M5 12h14" /><path d="M13 6l6 6-6 6" /></svg>;
  return (
    <svg {...common}>
      <path d="M17 2l4 4-4 4" />
      <path d="M3 11V9a4 4 0 0 1 4-4h14" />
      <path d="M7 22l-4-4 4-4" />
      <path d="M21 13v2a4 4 0 0 1-4 4H3" />
      {mode === "repeatOne" && <path d="M11 10h1v4" />}
    </svg>
  );
}

function fmt(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

function TransportIcon({ kind }: { kind: "previous" | "next" | "play" | "pause" }) {
  const size = kind === "play" || kind === "pause" ? 18 : 16;
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      {kind === "play" ? <path d="M6 4a1 1 0 0 1 1.5-.86l14 8a1 1 0 0 1 0 1.72l-14 8A1 1 0 0 1 6 20Z" /> :
        kind === "pause" ? <><rect x="5" y="4" width="5" height="16" rx="1.5" /><rect x="14" y="4" width="5" height="16" rx="1.5" /></> :
        <path transform={kind === "previous" ? "translate(24 0) scale(-1 1)" : undefined}
          d="M4 5a1 1 0 0 1 1.5-.86l11 7a1 1 0 0 1 0 1.72l-11 7A1 1 0 0 1 4 19ZM18 5a1.5 1.5 0 0 1 3 0v14a1.5 1.5 0 0 1-3 0Z" />}
    </svg>
  );
}

/** Global player bar UI: subscribes to the shared media state, owns no audio element. */
export function PlayerBar({ set, diff, onPrev, onNext, onEnterEditor }: {
  set: SongSet | null;
  diff?: Diff;
  onPrev: () => void;
  onNext: () => void;
  onEnterEditor: () => void;
}) {
  const snap = useMedia();
  const [mode, setModeState] = useState<PlayMode>(() => media.getPlayMode());
  const [rate, setRateState] = useState(() => media.getSnapshot().playbackRate || 1);
  // 主界面试听：开始/切歌淡入，暂停前淡出（只改淡入淡出系数，不动用户音量）。
  // 从编辑器带过来的播放状态：直接以满音量接续，不要再从 0 淡入（否则会“吨”一下）。
  const fadeRef = useRef(media.getSnapshot().playing ? 1 : 0);
  const lastTrackRef = useRef<string | null>(media.getSnapshot().track?.id ?? null);
  const fadeRafRef = useRef(0);
  const fadingOutRef = useRef(false);
  const fadeOutTrackRef = useRef<string | null>(null);
  const startFade = (to: number, ms: number, done?: () => void) => {
    cancelAnimationFrame(fadeRafRef.current);
    const from = fadeRef.current; const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      const eased = t * t * (3 - 2 * t);
      fadeRef.current = from + (to - from) * eased;
      media.setFadeLevel(fadeRef.current);
      if (t < 1) fadeRafRef.current = requestAnimationFrame(step); else done?.();
    };
    fadeRafRef.current = requestAnimationFrame(step);
  };
  const toggleWithFade = () => {
    const s = media.getSnapshot();
    if (s.playing) {
      if (fadingOutRef.current) { fadingOutRef.current = false; startFade(1, 140); return; }
      fadingOutRef.current = true;
      fadeOutTrackRef.current = s.track?.id ?? null;
      startFade(0, 200, () => {
        if (!fadingOutRef.current) return; // 期间已取消（重新点击/外部暂停/切歌）
        fadingOutRef.current = false;
        const now = media.getSnapshot();
        // 只在仍是同一曲目且仍在播放时明确暂停；淡出期间切歌/空间键换歌不会误停新歌。
        if (now.playing && (now.track?.id ?? null) === fadeOutTrackRef.current) media.pause();
      });
    } else {
      fadingOutRef.current = false;
      fadeRef.current = 0; media.setFadeLevel(0);
      media.toggle();
    }
  };
  useEffect(() => {
    const id = snap.track?.id ?? null;
    const changed = lastTrackRef.current !== id;
    lastTrackRef.current = id;
    if (changed && fadingOutRef.current) {
      cancelAnimationFrame(fadeRafRef.current);
      fadingOutRef.current = false;
    }
    if (snap.playing && snap.track) {
      if (changed || (fadeRef.current < 0.999 && !changed && media.getSnapshot().playing)) {
        // 只有切歌或从暂停重新开始才淡入；继承自编辑器的播放不重来。
        if (changed) { fadeRef.current = 0; media.setFadeLevel(0); }
        if (fadeRef.current < 0.999) startFade(1, 320);
      }
    } else if (!snap.playing) {
      cancelAnimationFrame(fadeRafRef.current);
      fadingOutRef.current = false;
      fadeRef.current = 0; media.setFadeLevel(0);
    }
  }, [snap.playing, snap.track?.id]);
  useEffect(() => () => { cancelAnimationFrame(fadeRafRef.current); media.setFadeLevel(1); }, []);
  // 主界面的倍速是临时的：离开主界面（播放器卸载）就还原为 1x，不写设置。
  // 曲库滑条只支持 0.5–2；从编辑器带回的 0.25× 等 PP 速度不进曲库显示，统一回到 1x 后由滑条重新选择。
  useEffect(() => {
    const raw = media.getSnapshot().playbackRate;
    if (typeof raw === "number" && (raw < 0.5 || raw > 2)) {
      setRateState(1);
      media.setPlaybackRate(1);
    }
    return () => { media.setPlaybackRate(1); };
  }, []);
  const MODE_ORDER: PlayMode[] = ["sequential", "repeatAll", "repeatOne"];
  const modeKey = (m: PlayMode) => (m === "sequential" ? "player.modeSequential" : m === "repeatAll" ? "player.modeRepeatAll" : "player.modeRepeatOne") as Parameters<typeof translateApp>[1];
  const cycleMode = () => { const next = MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length]; setModeState(next); media.setPlayMode(next); };
  const lang = useAppLanguage();
  const tr = (key: Parameters<typeof translateApp>[1]) => translateApp(lang, key);
  const { playing, positionMs: pos, durationMs: dur, volume } = snap;
  const loaded = dur > 0;
  if (!set) {
    return <footer className="cm-player"><div className="cm-now-empty">{tr("player.loading")}</div></footer>;
  }
  return (
    <footer className="cm-player">
      <div className="cm-now">
        <Cover set={set} size={46} src={diff?.bg ?? set.cover} />
        <div className="cm-now-copy">
          <div className="cm-now-title">{set.title}{diff ? " · " + diff.name : ""}</div>
          <div className="cm-sub">{set.artist}</div>
          {snap.error === "no-audio" && <div className="cm-now-note" role="status" title={tr("player.noAudioTitle")}>{tr("player.noAudioNote")}</div>}
        </div>
      </div>
      <div className="cm-center">
        <div className="cm-controls">
          <button className="cm-ctrl" onClick={onPrev} aria-label={tr("player.previous")}><TransportIcon kind="previous" /></button>
          <button className="cm-ctrl play" onClick={toggleWithFade} aria-label={playing ? tr("player.pause") : tr("player.play")}><TransportIcon kind={playing ? "pause" : "play"} /></button>
          <button className="cm-ctrl" onClick={onNext} aria-label={tr("player.next")}><TransportIcon kind="next" /></button>
          <button className="cm-ctrl cm-mode" onClick={cycleMode} aria-label={tr(modeKey(mode))} title={tr(modeKey(mode))} aria-pressed={mode !== "sequential"}><ModeIcon mode={mode} /></button>
          <label className="cm-rate" title={tr("player.rate")}>
            <input type="range" {...playerRange((rate - 0.5) / 1.5)} min={0.5} max={2} step={0.05} value={rate} aria-label={tr("player.rate")} onChange={(e) => { const v = Number(e.target.value); setRateState(v); media.setPlaybackRate(v); }} />
            <span>{rate.toFixed(2)}x</span>
          </label>
        </div>
        <div className="cm-progress">
          <span>{fmt(pos)}</span>
          <input type="range" {...playerRange(dur ? pos / dur : 0)} aria-label={tr("player.progress")} aria-valuetext={fmt(pos)} min={0} max={Math.max(1, dur)} value={Math.min(pos, dur || 1)} onChange={(e) => media.seek(Number(e.target.value))} />
          <span>{loaded ? fmt(dur) : "--:--"}</span>
        </div>
      </div>
      <label className="cm-vol" title={tr("player.volume")}><span>♪</span><input type="range" {...playerRange(volume)} aria-label={tr("player.volume")} min={0} max={1} step={0.01} value={volume} onChange={(e) => media.setVolume(Number(e.target.value))} /></label>
      <button className="cm-enter" disabled={!set} onClick={onEnterEditor}>
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
        <span>{tr("player.enterEditor")}</span>
      </button>
    </footer>
  );
}
