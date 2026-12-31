/** 导出谱面视频的对话框：分辨率、帧率、片头/片尾开关与时长、进度、取消。仅桌面端入口可见。 */
import "./videoExport.css";
import { profiles } from "../render/protocol";
import { createCardRenderer } from "../render/cards";
import { createPlayfieldRenderer } from "../render/maniaFrame";
import { useEffect, useRef, useState } from "react";
import { Button, NumberInput, SegmentedControl, Toggle } from "../components/ui/Controls";
import { Modal } from "../components/ui/Modal";
import { t } from "../i18n/core";
import { checkProfile, buildCardBackground, pickAccent, buildBodyBackground, loadBitmap, exportChartVideo, videoBitrateFor, type VideoExportControls, type VideoExportProgress, type VideoExportSource } from "../render/videoExport";

type Props = {
  open: boolean;
  onClose: () => void;
  source: VideoExportSource | null;
  /** 非空时禁用开始按钮并显示原因（已本地化的文案）。 */
  disabledReason: string | null;
  /** 保存成功后回调（由外层弹提示）。 */
  onDone: () => void;
};

const RESOLUTION_SIZES = { "720": { width: 1280, height: 720 }, "1080": { width: 1920, height: 1080 }, "1440": { width: 2560, height: 1440 } } as const;

function parseSeconds(text: string): number | null {
  if (!text.trim()) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0.5 || value > 6) return null;
  return Math.min(6, Math.max(0.5, Math.round(value * 10) / 10));
}

export function VideoExportModal({ open, onClose, source, disabledReason, onDone }: Props) {
  const [resolution, setResolution] = useState<"720" | "1080" | "1440">("1080");
  const [codec, setCodec] = useState<keyof typeof profiles>("avc");
  const [fast, setFast] = useState(false);
  const [fps, setFps] = useState<"30" | "60" | "90" | "120">("60");
  const [introOn, setIntroOn] = useState(true);
  const [outroOn, setOutroOn] = useState(true);
  const [introSeconds, setIntroSeconds] = useState("2.5");
  const [outroSeconds, setOutroSeconds] = useState("2");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<VideoExportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controlsRef = useRef<VideoExportControls | null>(null);

  const preview = useRef<HTMLCanvasElement>(null);
  useEffect(() => () => {
    controlsRef.current?.cancel();
    controlsRef.current = null;
  }, []);
  const [clip, setClip] = useState<"intro" | "outro" | null>(null);
  const intro = introOn ? parseSeconds(introSeconds) ?? 0 : 0;
  const outro = outroOn ? parseSeconds(outroSeconds) ?? 0 : 0;
  const clipMs = Math.round(1000 * (clip === "intro" ? intro : outro));
  const notes = source?.notes;
  const url = source?.backgroundUrl;
  const blur = source?.backgroundBlur;
  const dim = source?.dimBackground;
  type PreviewArt = { accent: string; body: ImageBitmap | null; card: ImageBitmap | null };
  const artwork = useRef<Promise<PreviewArt | null> | null>(null);
  useEffect(() => {
    if (!open || busy || !notes) return;
    const pending = new AbortController();
    let body: ImageBitmap | null = null;
    let card: ImageBitmap | null = null;
    const release = () => {
      body?.close();
      card?.close();
      body = card = null;
    };
    // Keep only the two preview-sized plates across clip changes.
    artwork.current = (async () => {
      const cover = url ? await loadBitmap(url, pending.signal) : null;
      try {
        if (pending.signal.aborted) return null;
        const accent = pickAccent(cover);
        body = await buildBodyBackground(cover, 640, 360, blur ?? 0, dim ?? 100);
        if (pending.signal.aborted) { release(); return null; }
        card = await buildCardBackground(cover, 640, 360, accent);
        if (pending.signal.aborted) { release(); return null; }
        return { accent, body, card };
      } finally { cover?.close(); }
    })().catch(() => { release(); return null; });
    return () => {
      pending.abort();
      artwork.current = null;
      release();
    };
  }, [open, busy, !!notes, url, blur, dim]);
  useEffect(() => {
    if (!open || busy || !source || !preview.current || !artwork.current) return;
    const ctx = preview.current.getContext("2d");
    if (!ctx) return;
    let alive = true;
    let animation = 0;
    void artwork.current.then(art => {
      if (!alive || !art) return;
      const { accent, body, card } = art;
      const field = createPlayfieldRenderer({ ...source, accent, fast, width: 640, height: 360,
        endMs: source.startMs + source.bodyMs, showKeys: true, background: body });
      field.draw(ctx, source.startMs - 180);
      if (!clip || !clipMs) return;
      const paint = createCardRenderer(ctx, 640, 360, card, source.info, accent, source.keyCount);
      const tail = clip === "outro";
      const end = source.startMs + source.bodyMs;
      const padding = Math.min(tail ? 1100 : 600, source.bodyMs);
      const start = performance.now();
      const tick = (now: number) => {
        const local = Math.max(0, now - start) - (tail ? padding : 0);
        if (local < 0) field.draw(ctx, end + local);
        else if (local < clipMs) {
          paint(tail, local, clipMs, () => field.draw(ctx, tail ? end : source.startMs + local - clipMs));
        } else if (!tail && local < clipMs + padding) field.draw(ctx, source.startMs + local - clipMs);
        else { setClip(null); return; }
        animation = requestAnimationFrame(tick);
      };
      animation = requestAnimationFrame(tick);
    }).catch(() => { if (alive) setClip(null); });
    return () => {
      alive = false;
      cancelAnimationFrame(animation);
    };
  }, [open, busy, notes, url, blur, dim, clip, clipMs, fast]);
  useEffect(() => {
    if (!open || busy || !clipMs) setClip(null);
  }, [open, busy, clipMs]);

  const [profileError, setProfileError] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    setProfileError(undefined);
    if (!open) return;
    setError(null);
    const { width, height } = RESOLUTION_SIZES[resolution];
    return checkProfile(width, height, Number(fps), codec, setProfileError);
  }, [open, resolution, fps, codec]);

  const close = () => {
    if (busy) { controlsRef.current?.cancel(); return; }
    setError(null);
    setProgress(null);
    onClose();
  };

  const start = async () => {
    if (!source || busy || controlsRef.current || disabledReason || profileError !== null) return;
    const introSec = introOn ? parseSeconds(introSeconds) : 0;
    const outroSec = outroOn ? parseSeconds(outroSeconds) : 0;
    if (introSec === null || outroSec === null) { setError(t("video.durationRange")); return; }
    setError(null);
    setBusy(true);
    setProgress({ stage: "prepare" });
    const controls: VideoExportControls = {
      cancel() {},
      preview(image) { preview.current?.getContext("2d")?.drawImage(image, 0, 0, 640, 360); },
    };
    controlsRef.current = controls;
    try {
      const result = await exportChartVideo(
        source,
        {
          width: RESOLUTION_SIZES[resolution].width,
          height: RESOLUTION_SIZES[resolution].height,
          fps: Number(fps), codec, fast,
          introMs: Math.round(introSec * 1000),
          outroMs: Math.round(outroSec * 1000),
        },
        (p) => { if (controlsRef.current === controls) setProgress(p); },
        controls,
      );
      if (controlsRef.current !== controls) return;
      setBusy(false);
      setProgress(null);
      controlsRef.current = null;
      if (result === "saved") {
        onDone();
        onClose();
      }
    } catch (err) {
      if (controlsRef.current !== controls) return;
      setBusy(false);
      setProgress(null);
      controlsRef.current = null;
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (!open) return null;
  const playable = (source?.bodyMs ?? 0) / 1000;
  const seconds = playable + intro + outro;
  const bitrate = videoBitrateFor(Number(resolution), Number(fps)) / 1e6;
  const frame = progress?.stage === "encode" ? progress : null;
  const finalizing = progress?.stage === "save";
  const percent = finalizing ? 100 : frame ? Math.min(99.9, 100 * frame.frame / frame.total) : 0;
  const clock = (s: number) => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
  const status = frame ? t("video.encoding", { frame: frame.frame, total: frame.total })
    : finalizing ? t("video.finalizing") : progress?.stage === "prepare" && progress.retry
      ? t("video.retry") : t("video.preparing");
  return (
    <Modal open={open} onClose={close} title={t("video.title")} width="ce-video-export"
      footer={busy ? (
        <Button variant="secondary" disabled={finalizing} onClick={close}>{t("video.cancel")}</Button>
      ) : <>
        <Button variant="secondary" onClick={close}>{t("video.close")}</Button>
        <Button variant="accent" disabled={!source || !!disabledReason || profileError !== null} onClick={() => void start()}>{t("video.start")}</Button>
      </>}>
      <div className="ve-layout">
        <section className="ve-preview">
          <canvas ref={preview} width="640" height="360" aria-label={t("video.preview")} />
          <strong>{source?.info.title}</strong>
          <small>{source?.info.difficulty}</small>
          {!busy && <div className="ve-clips">
            <small>{t("video.body")} {clock(playable)}</small>
            {(["intro", "outro"] as const).map(kind => (
              <button key={kind} type="button" aria-pressed={clip === kind}
                disabled={!(kind === "intro" ? intro : outro)}
                onClick={() => setClip(clip === kind ? null : kind)}>
                {clip === kind ? "■ " : "▶ "}{kind === "intro" ? t("video.previewIntro") : t("video.previewOutro")}
              </button>
            ))}
          </div>}
        </section>
        {busy ? <section className="ve-job">
          <div className="ve-line"><small>MP4 · {resolution}p · {fps} fps</small>
            <small>{frame && t(frame.hardware ? "video.hardware" : frame.software ? "video.software" : "video.auto")}</small>
          </div>
          <div className="ve-line"><strong>{percent.toFixed(1)}%</strong>
            <span>{frame && frame.frame >= 10 && frame.speed.toFixed(1) + " fps"}</span>
          </div>
          <div role="progressbar" aria-label={status} aria-valuenow={Math.floor(percent)} className="ve-meter">
            <div style={{ width: percent + "%" }} />
          </div>
          <span>{status}</span>
          <div className="ve-line ve-summary">
            <span>{t("video.written")} {frame ? (frame.written / 1e6).toFixed(1) + " MB" : "—"}</span>
            <span>{t("video.remaining")} {!frame || frame.frame < 10 ? "—" : clock(Math.ceil((frame.total - frame.frame) / frame.speed))}</span>
          </div>
        </section> : <section className="ve-options">
        <div className="flex items-center justify-between gap-3 text-xs text-slate-300">
          <span>{t("video.resolution")}</span>
          <SegmentedControl
            value={resolution}
            onChange={setResolution}
            options={[
              { value: "720", label: t("video.resolution720") },
              { value: "1080", label: t("video.resolution1080") },
              { value: "1440", label: t("video.resolution1440") },
            ]}
          />
        </div>
        <div className="flex items-center justify-between gap-3 text-xs text-slate-300">
          <span>{t("video.fps")}</span>
          <SegmentedControl
            value={fps}
            onChange={setFps}
            options={[
              { value: "30", label: t("video.fps30") },
              { value: "60", label: t("video.fps60") },
              { value: "90", label: t("video.fps90") },
              { value: "120", label: t("video.fps120") },
            ]}
          />
        </div>
        <div className="flex items-center justify-between gap-3 text-xs text-slate-300">
          <span>{t("video.codec")}</span>
          <SegmentedControl value={codec} onChange={setCodec} options={[
            { value: "avc", label: "H.264" },
            { value: "hevc", label: "H.265" },
            { value: "vp9", label: "VP9" },
          ]} />
        </div>
        <div className="flex items-center justify-between gap-3 text-xs text-slate-300">
          <span>{t("video.fast")}</span>
          <Toggle checked={fast} onChange={setFast} aria-label={t("video.fast")} />
        </div>
        <div className="flex items-center justify-between gap-3 text-xs text-slate-300">
          <span>{t("video.intro")}</span>
          <div className="flex items-center gap-2">
            {introOn && (
              <NumberInput
                aria-label={t("video.introSeconds")}
                value={introSeconds}
                min={0.5}
                max={6}
                step={0.5}
                disabled={busy}
                onChange={(e) => setIntroSeconds((e.target as HTMLInputElement).value)}
                className="w-16 text-right"
              />
            )}
            {introOn && <span className="text-slate-500">s</span>}
            <Toggle checked={introOn} onChange={setIntroOn} disabled={busy} aria-label={t("video.intro")} />
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 text-xs text-slate-300">
          <span>{t("video.outro")}</span>
          <div className="flex items-center gap-2">
            {outroOn && (
              <NumberInput
                aria-label={t("video.outroSeconds")}
                value={outroSeconds}
                min={0.5}
                max={6}
                step={0.5}
                disabled={busy}
                onChange={(e) => setOutroSeconds((e.target as HTMLInputElement).value)}
                className="w-16 text-right"
              />
            )}
            {outroOn && <span className="text-slate-500">s</span>}
            <Toggle checked={outroOn} onChange={setOutroOn} disabled={busy} aria-label={t("video.outro")} />
          </div>
        </div>
          <div className="ve-summary"><span>{profiles[codec].label} · {t("video.total")} {clock(seconds)}</span><span>{t("video.bitrate")} {bitrate} Mbps</span></div>
        </section>}
      </div>
      <p className="ve-hint">{t("video.offlineHint")}</p>
      {(disabledReason || error || profileError) && <div className="ve-warning" role="alert">{error || disabledReason || profileError}</div>}
    </Modal>
  );
}
