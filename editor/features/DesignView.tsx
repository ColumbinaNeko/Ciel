import { useEffect, useRef, useState } from "react";
import { Button, TextInput } from "../components/ui/Controls";
import { useT } from "../state/index";
import { CoverBackdrop } from "./CoverBackdrop";

type FileView = { name: string; url: string } | null;
type Props = {
  onClose: () => void;
  audio?: { name: string } | null;
  onAudioFile?: (f: File) => void;
  onRevertAudio?: () => void;
  canRevertAudio?: boolean;
  background: FileView;
  onBackgroundFile: (f: File) => void;
  onClearBackground: () => void;
  onRevertBackground?: () => void;
  canRevertBackground?: boolean;
  onExportBackground?: () => void;
  storyboardState: ReturnType<typeof import("../storyboard/useStoryboard").useStoryboard>;
  storyboardTime: () => number;
  /** 只有播放中才持续逐帧推进故事板；暂停/空闲按需重绘（E8）。 */
  playing?: boolean;
  videoEnabled: boolean;
  onVideoEnabled: (enabled: boolean) => void;
  video: FileView;
  videoElement: HTMLVideoElement | null;
  videoFailed: boolean;
  originalVideo: boolean;
  videoOffsetMs: number;
  dimBackground?: number;
  backgroundBlur?: number;
  onVideoFile: (f: File) => void;
  onClearVideo: () => void;
  onRevertVideo?: () => void;
  canRevertVideo?: boolean;
  onVideoOffsetMs: (ms: number) => void;
};

function UploadButton({ label, accept, onFile }: { label: string; accept: string; onFile: (f: File) => void }) {
  return (
    <label className="inline-flex h-8 cursor-pointer items-center rounded-md border border-white/10 bg-white/[0.05] px-3 text-xs text-slate-100 transition hover:bg-white/[0.1]">
      {label}
      <input type="file" accept={accept} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
    </label>
  );
}

/** In-app design view: background image and video beside a live preview. */
export function DesignView({ onClose: _onClose, audio, onAudioFile, onRevertAudio, canRevertAudio = false, dimBackground = 0, backgroundBlur = 0, background, onBackgroundFile, onClearBackground, onRevertBackground, canRevertBackground = false, onExportBackground, storyboardState, storyboardTime, playing = false, videoEnabled, onVideoEnabled, video, videoElement, videoFailed, originalVideo, videoOffsetMs, onVideoFile, onClearVideo, onRevertVideo, canRevertVideo = false, onVideoOffsetMs }: Props) {
  const t = useT();
  const [panelOpen, setPanelOpen] = useState(true);
  const boardCanvas = useRef<HTMLCanvasElement>(null);
  const clock = useRef(storyboardTime);
  clock.current = storyboardTime;
  const { scene, count, enabled, setEnabled, partial } = storyboardState;
  /** 让任意一次 React 提交都能按需请求一帧；不排永久轮询（E8）。 */
  const paintRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const canvas = boardCanvas.current;
    const ctx = canvas?.getContext("2d");
    if (!scene || !canvas || !ctx) return;
    let frame = 0, last = NaN, dirty = true;
    const paint = () => {
      frame = 0;
      const time = clock.current();
      const width = Math.round(canvas.clientWidth * devicePixelRatio);
      const height = Math.round(canvas.clientHeight * devicePixelRatio);
      if (!dirty && last === time && width === canvas.width && height === canvas.height) return;
      dirty = false;
      if (width !== canvas.width) canvas.width = width;
      if (height !== canvas.height) canvas.height = height;
      last = time;
      ctx.clearRect(0, 0, width, height);
      scene.draw(ctx, time, width, height);
    };
    const tick = () => {
      paint();
      // 只有播放中才继续逐帧推进故事板；暂停/空闲画完这一帧就停。
      if (playing) frame = requestAnimationFrame(tick);
    };
    const requestPaint = () => { if (!frame) frame = requestAnimationFrame(tick); };
    const unsubscribe = scene.subscribe(() => { dirty = true; requestPaint(); });
    paintRef.current = requestPaint;
    requestPaint();
    return () => { paintRef.current = null; cancelAnimationFrame(frame); unsubscribe(); };
  }, [scene, playing]);
  // 任意 prop/state 提交（时间、背景、尺寸、播放状态）后按需补画一帧；没有变化就不排帧。
  useEffect(() => { paintRef.current?.(); });
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!stage.current || !videoElement) return;
    videoElement.className = "h-full w-full object-cover";
    stage.current.appendChild(videoElement);
    return () => videoElement.remove();
  }, [videoElement]);
  const bgUrl = background?.url;
  return (
    <div className="design-view view-enter absolute inset-0 z-40 flex flex-col overflow-hidden bg-ink-950 text-slate-100">
      {/* 设计页是背景图的预览，不再叠加 CoverBackdrop 默认的 extraDim 0.5（会把背景压掉一半亮度）。 */}
      {bgUrl && <CoverBackdrop url={bgUrl} dimBackground={dimBackground} backgroundBlur={backgroundBlur} extraDim={0} className="pointer-events-none absolute inset-0 h-full w-full" />}
      <div ref={stage} className="design-video-stage pointer-events-none absolute inset-0" style={backgroundBlur > 0 ? { filter: "blur(" + backgroundBlur + "px)" } : undefined} />
      {videoElement && <div className="design-video-shade pointer-events-none absolute inset-0"
        style={{ background: "rgba(0,0,0," + dimBackground / 100 + ")" }} />}
      {scene && <canvas ref={boardCanvas} className="pointer-events-none absolute inset-0 h-full w-full"
        style={{ filter: "brightness(" + (1 - dimBackground / 100) + ")" }} />}
      <div className="relative flex min-h-0 flex-1">
        {panelOpen && <aside className="app-card-rail relative z-10 m-3 flex w-[22rem] shrink-0 flex-col gap-4 overflow-y-auto p-4">
          <p className="text-[11px] leading-snug text-slate-300">{t("design.setWideScope")}</p>
          {(video || count > 0 || partial) && (
            <section className="rounded-2xl border border-white/[0.07] bg-white/[0.04] px-4 py-3">
              {video && (
                <label className="flex items-center justify-between gap-2 text-[13px] font-medium">
                  {t("design.showVideo")}
                  <input type="checkbox" checked={videoEnabled} onChange={e => onVideoEnabled(e.target.checked)} />
                </label>
              )}
              {(count > 0 || partial) && <label className="flex items-center gap-2 text-[13px] font-medium" style={{ marginTop: video ? 10 : 0 }}>
                {t("design.storyboard")}
                <span className="flex-1 text-xs text-slate-400">{count}</span>
                <input type="checkbox" checked={enabled} disabled={!count} onChange={e => setEnabled(e.target.checked)} />
              </label>}
              {partial && <p className="mt-2 text-xs text-slate-400">{t("design.storyboardPartial")}</p>}
            </section>
          )}
          {onAudioFile && (
            <section className="overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.04]">
              <div className="flex items-center gap-2 px-4 py-2.5">
                <span className="shrink-0 text-[11px] text-slate-400">{t("mapSettings.audio")}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-slate-200" title={audio?.name}>{audio?.name ?? t("mapSettings.noFileYet")}</span>
                {canRevertAudio && onRevertAudio && <button type="button" onClick={onRevertAudio} className="shrink-0 text-xs text-slate-300 hover:text-slate-100">{t("common.revert")}</button>}
                <UploadButton label={audio ? t("mapSettings.replaceAudio") : t("mapSettings.uploadAudio")} accept="audio/mpeg,audio/ogg,.mp3,.ogg" onFile={onAudioFile} />
              </div>
            </section>
          )}
          <section className="overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.04]">
            <h2 className="border-b border-white/[0.06] px-4 py-2.5 text-[13px] font-medium text-slate-100">{t("design.backgroundImage")}</h2>
            <div className="flex items-center gap-3 px-4 py-3">
              <div className="h-14 w-24 shrink-0 overflow-hidden rounded-lg bg-ink-800 ring-1 ring-inset ring-white/[0.06]">
                {background ? <img src={background.url} alt="" className="h-full w-full object-cover" /> : <div className="grid h-full w-full place-items-center text-[11px] text-slate-600">{t("mapSettings.noFileYet")}</div>}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs text-slate-200">{t("mapSettings.background")}</div>
                <div className="truncate text-[11px] text-slate-400">{background?.name ?? t("mapSettings.noFileYet")}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] px-4 py-3">
              {background && <button type="button" onClick={onClearBackground} className="text-xs text-rose-300 hover:text-rose-200">{t("common.remove")}</button>}
              {canRevertBackground && onRevertBackground && <button type="button" onClick={onRevertBackground} className="text-xs text-slate-300 hover:text-slate-100">{t("common.revert")}</button>}
              <span className="ml-auto"><UploadButton label={background ? t("mapSettings.replaceImage") : t("mapSettings.uploadImage")} accept="image/*" onFile={onBackgroundFile} /></span>
            </div>
            <div className="flex items-center justify-between border-t border-white/[0.06] px-4 py-3">
              <span className="text-xs text-slate-400">{t("file.exportBackground")}</span>
              <Button variant="secondary" size="sm" disabled={!background || !onExportBackground} onClick={onExportBackground}>{t("common.export")}</Button>
            </div>
          </section>
          <section className="overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.04]">
            <h2 className="border-b border-white/[0.06] px-4 py-2.5 text-[13px] font-medium text-slate-100">{t("design.backgroundVideo")}</h2>
            <div className="flex flex-col gap-2 px-4 py-3">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1 truncate text-[11px] text-slate-400" title={video?.name}>{video?.name ?? t("design.noVideo")}</div>
                {video && <button type="button" onClick={onClearVideo} className="shrink-0 text-xs text-rose-300 hover:text-rose-200">{t("common.remove")}</button>}
                {canRevertVideo && onRevertVideo && <button type="button" onClick={onRevertVideo} className="shrink-0 text-xs text-slate-300 hover:text-slate-100">{t("common.revert")}</button>}
              </div>
              {videoFailed && <p role="status" className="text-xs text-slate-400">{t("design.videoFailed")}</p>}
              <UploadButton label={video ? t("mapSettings.replaceVideo") : t("mapSettings.uploadVideo")} accept="video/*,.mp4,.webm,.avi,.flv,.mov,.wmv,.m4v" onFile={onVideoFile} />
            </div>
            {video && (
              <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] px-4 py-3 text-xs text-slate-400">
                <span>{t("mapSettings.startsAt")}</span>
                <TextInput readOnly={originalVideo} type="number" value={videoOffsetMs} onChange={(e) => { const v = Math.round(Number(e.target.value)); onVideoOffsetMs(Number.isFinite(v) ? v : 0); }} className="w-24 px-2 text-xs" />
                <span>{t("mapSettings.msIntoSong")}</span>
              </div>
            )}
          </section>
        </aside>}
        <button
          type="button"
          onClick={() => setPanelOpen((v) => !v)}
          aria-label={panelOpen ? t("design.hidePanel") : t("design.showPanel")}
          title={panelOpen ? t("design.hidePanel") : t("design.showPanel")}
          className="relative z-10 m-3 ml-0 self-start rounded-lg border border-white/[0.08] bg-ink-800/80 px-2 py-1 text-[11px] text-slate-300 transition hover:text-slate-100"
        >
          {panelOpen ? "‹" : "›"}
        </button>
      </div>
    </div>
  );
}
