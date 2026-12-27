import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import type { SongDiff, SongSet } from "../library";
import { translateApp, useAppLanguage, type AppMessageKey } from "../../app/i18n";
import "./inspector.css";

export type InspectorMode = "closed" | "docked" | "overlay";

export type InspectorProps = {
  set: SongSet | null;
  diff?: SongDiff | null;
  mode: InspectorMode;
  onModeChange: (mode: InspectorMode) => void;
  onClose: () => void;
};

export type InspectorToggleProps = {
  /** 当前面板状态；用于显示开关与停靠/悬浮状态。 */
  mode: InspectorMode;
  onModeChange: (mode: InspectorMode) => void;
  /** 从关闭状态打开时使用的模式，默认停靠。 */
  openMode?: "docked" | "overlay";
  /** 打开时是否显示「停靠 / 悬浮」状态徽章，默认显示。 */
  showStatus?: boolean;
  className?: string;
};

/** 内部查看目标：记录用户点选时的曲目与外部 diff，一旦外部 diff 或曲目切换就自动回到外部值。 */
type InspectorSelection = { set: SongSet; baseFile: string | null; file: string };
type ResourceOrigin = "diff" | "set" | null;
type ResolvedResources = {
  audioUrl: string | null;
  coverUrl: string | null;
  audioFrom: ResourceOrigin;
  coverFrom: ResourceOrigin;
};

const MODE_OPTIONS: ReadonlyArray<"docked" | "overlay"> = ["docked", "overlay"];

function nonEmpty(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length > 0 ? text : null;
}

/**
 * 与曲库播放使用的取值规则保持一致：
 * 音频 = diff.audio || set.audio；封面 = diff.bg ?? set.cover（空白字符串按缺失处理）。
 */
function resolveResources(set: SongSet, diff: SongDiff | null): ResolvedResources {
  const diffAudio = diff ? nonEmpty(diff.audio) : null;
  const setAudio = nonEmpty(set.audio);
  const diffCover = diff ? nonEmpty(diff.bg) : null;
  const setCover = nonEmpty(set.cover);
  return {
    audioUrl: diffAudio ?? setAudio,
    coverUrl: diffCover ?? setCover,
    audioFrom: diffAudio !== null ? "diff" : setAudio !== null ? "set" : null,
    coverFrom: diffCover !== null ? "diff" : setCover !== null ? "set" : null,
  };
}

/** updated 通常来自 mtimeMs（毫秒）；兼容秒级时间戳，无效值返回 null。 */
function toUpdatedDate(value: number): Date | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const ms = value < 100_000_000_000 ? value * 1000 : value;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatUpdated(date: Date): string {
  return date.toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

function formatKeys(keys: number): string {
  return Number.isFinite(keys) && keys > 0 ? formatNumber(keys) + "K" : "—";
}

function Icon({ size = 16, children }: { size?: number; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

function IconPanel({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <rect x="3" y="4" width="14" height="12" rx="2.4" />
      <path d="M12.4 4v12" />
      <path d="M5.6 7.6h4.1M5.6 10h2.7" />
    </Icon>
  );
}

function IconDock({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <rect x="3" y="4" width="14" height="12" rx="2.4" />
      <path d="M12.4 4v12" />
      <path d="M14.5 7.2h.9M14.5 9.7h.9" strokeWidth={2} />
    </Icon>
  );
}

function IconOverlay({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <rect x="2.6" y="5" width="12.2" height="10.2" rx="2.2" />
      <rect x="8.2" y="2.8" width="9" height="8.4" rx="2" fill="currentColor" fillOpacity="0.2" />
      <path d="M10.4 5.4h4.6" />
    </Icon>
  );
}

function IconClose({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M5 5l10 10M15 5L5 15" />
    </Icon>
  );
}

function IconNote({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M8.2 14.3V5.2l7.2-1.7v9" />
      <ellipse cx="6.2" cy="14.4" rx="2.1" ry="1.7" fill="currentColor" stroke="none" />
      <ellipse cx="13.4" cy="12.5" rx="2.1" ry="1.7" fill="currentColor" stroke="none" />
    </Icon>
  );
}

function IconImage({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <rect x="3" y="4.4" width="14" height="11.2" rx="2.2" />
      <circle cx="7.4" cy="8.3" r="1.2" />
      <path d="M3.8 13.9l3.9-3.4 2.7 2.3 2.2-1.8 3.4 2.9" />
    </Icon>
  );
}

function IconCheck({ size }: { size?: number }) {
  return (
    <Icon size={size}>
      <path d="M4.6 10.4l3.5 3.5 7.3-7.8" strokeWidth={2.3} />
    </Icon>
  );
}

function InspectorHeader() {
  const lang = useAppLanguage();
  const tr = (key: AppMessageKey) => translateApp(lang, key);
  return (
    <header className="ci-head">
      <span className="ci-head-mark" aria-hidden="true" />
      <h2 className="ci-head-title">{tr("insp.title")}</h2>
    </header>
  );
}

/**
 * 曲目 / 难度上下文检查器。
 * - closed 返回 null；docked（约 300px 宽）与 overlay（父容器内绝对定位）由外层决定摆放位置。
 */
export default function Inspector({ set, diff = null, mode, onModeChange, onClose }: InspectorProps) {
  const uid = useId();
  const lang = useAppLanguage();
  const tr = (key: AppMessageKey, params?: Record<string, string | number>) => translateApp(lang, key, params);
  const [selection, setSelection] = useState<InspectorSelection | null>(null);
  const [brokenCover, setBrokenCover] = useState<string | null>(null);
  const propFile = diff?.file ?? null;

  // props.set 或外部 diff 变化时，把内部查看目标重置回 props.diff。
  // 重置生效前的那一帧由下方的引用 / baseFile 校验兜底，不会闪现旧选择，也不会在外部 diff 变回原值后「复活」。
  useEffect(() => {
    setSelection(null);
  }, [set, propFile]);

  if (mode === "closed") return null;

  const rootClassName = "ci-inspector " + mode;

  if (set === null) {
    return (
      <aside className={rootClassName} aria-label={tr("insp.title")}>
        <InspectorHeader />
        <div className="ci-empty">
          <span className="ci-empty-art" aria-hidden="true">
            <IconNote size={34} />
          </span>
          <p className="ci-empty-title">{tr("insp.emptyTitle")}</p>
          <p className="ci-empty-text">{tr("insp.emptyText")}</p>
        </div>
      </aside>
    );
  }

  const song = set;
  // 仅当曲目与外部 diff 都未变化时，用户点选的难度才覆盖外部值；set / diff 变化即自动重置。
  const picked =
    selection !== null && selection.set === song && selection.baseFile === propFile ? selection.file : null;
  const wantedFile = picked ?? propFile;
  const listedDiff = wantedFile !== null ? song.diffs.find((d) => d.file === wantedFile) ?? null : null;
  const selectedDiff: SongDiff | null = listedDiff ?? diff ?? null;
  const resources = resolveResources(song, selectedDiff);
  const audioUrl = resources.audioUrl;
  const coverUrl = resources.coverUrl;
  const updatedAt = toUpdatedDate(song.updated);
  const hasAudio = audioUrl !== null;

  const handlePick = (d: SongDiff) => {
    setSelection({ set: song, baseFile: propFile, file: d.file });
  };

  const audioDetail = !hasAudio
    ? tr("insp.notProvided")
    : resources.audioFrom === "diff"
      ? tr("insp.fromDiff")
      : selectedDiff
        ? tr("insp.fromSong")
        : tr("insp.songOwn");
  const coverDetail = coverUrl === null
    ? tr("insp.notProvided")
    : resources.coverFrom === "diff"
      ? tr("insp.diffBg")
      : selectedDiff
        ? tr("insp.fromSong")
        : tr("insp.songCover");

  return (
    <aside className={rootClassName} aria-label={tr("insp.title")}>
      <InspectorHeader />

      <div className="ci-scroll">
        <div className="ci-hero">
          <div className="ci-art">
            {coverUrl !== null && brokenCover !== coverUrl ? (
              <img
                src={coverUrl}
                alt={tr("insp.coverAlt", { title: song.title })}
                draggable={false}
                onError={() => setBrokenCover(coverUrl)}
              />
            ) : (
              <div className="ci-art-fallback" role="img" aria-label={tr("insp.noCoverAria")}>
                <IconNote size={46} />
                <span className="ci-art-fallback-text">{tr("insp.noCover")}</span>
              </div>
            )}
          </div>

          <div className="ci-song">
            <h3 className="ci-song-title" title={song.title || tr("insp.untitledSong")}>
              {song.title || tr("insp.untitledSong")}
            </h3>
            <p className="ci-artist" title={song.artist || tr("insp.unknownArtist")}>
              {song.artist || tr("insp.unknownArtist")}
            </p>
          </div>

          <div className="ci-viewing">
            <span className="ci-viewing-dot" aria-hidden="true" />
            <span className="ci-viewing-label">{tr("insp.viewing")}</span>
            <span className="ci-viewing-value" title={selectedDiff ? selectedDiff.name : tr("insp.wholeSong")}>
              {selectedDiff ? selectedDiff.name || tr("insp.unnamedDiff") : tr("insp.wholeSong")}
            </span>
          </div>
        </div>

        <dl className="ci-facts">
          <div className="ci-fact ci-fact-mapper">
            <dt>Mapper</dt>
            <dd title={song.creator || tr("insp.unmarked")}>{song.creator || tr("insp.unmarked")}</dd>
          </div>
          <div className="ci-fact ci-fact-count">
            <dt>{tr("insp.difficultyCount")}</dt>
            <dd>
              {song.diffs.length}
              <span className="ci-unit">{tr("insp.unitCount")}</span>
            </dd>
          </div>
          <div className="ci-fact ci-fact-time">
            <dt>{tr("insp.lastModified")}</dt>
            <dd>
              {updatedAt ? (
                <time dateTime={updatedAt.toISOString()} title={updatedAt.toLocaleString(lang === "en" ? "en-US" : "zh-CN", { hour12: false })}>
                  {formatUpdated(updatedAt)}
                </time>
              ) : (
                tr("insp.unknown")
              )}
            </dd>
          </div>
        </dl>

        <section className="ci-section" aria-labelledby={uid + "-res"}>
          <h4 className="ci-eyebrow" id={uid + "-res"}>
            {tr("insp.resources")}
          </h4>
          <div className="ci-res">
            <div className="ci-res-card" data-on={hasAudio ? "true" : "false"}>
              <span className="ci-res-ico" aria-hidden="true">
                <IconNote size={15} />
              </span>
              <div className="ci-res-copy">
                <div className="ci-res-top">
                  <span className="ci-res-name">{tr("insp.audio")}</span>
                  <span className="ci-res-state">{hasAudio ? tr("insp.yes") : tr("insp.no")}</span>
                </div>
                <span className="ci-res-detail">{audioDetail}</span>
              </div>
            </div>
            <div className="ci-res-card" data-on={coverUrl !== null ? "true" : "false"}>
              <span className="ci-res-ico" aria-hidden="true">
                <IconImage size={15} />
              </span>
              <div className="ci-res-copy">
                <div className="ci-res-top">
                  <span className="ci-res-name">{tr("insp.background")}</span>
                  <span className="ci-res-state">{coverUrl !== null ? tr("insp.yes") : tr("insp.no")}</span>
                </div>
                <span className="ci-res-detail">{coverDetail}</span>
              </div>
            </div>
          </div>
        </section>

        <section className="ci-section" aria-labelledby={uid + "-diffs"}>
          <div className="ci-section-head">
            <h4 className="ci-eyebrow" id={uid + "-diffs"}>
              {tr("insp.diffList")}
            </h4>
            <span className="ci-count-pill">
              {song.diffs.length}
              <span className="ci-sr">{tr("insp.diffCountUnit")}</span>
            </span>
          </div>

          {song.diffs.length === 0 ? (
            <p className="ci-diff-empty">{tr("insp.diffEmpty")}</p>
          ) : (
            <ul className="ci-diffs">
              {song.diffs.map((d) => {
                const res = resolveResources(song, d);
                const isSelected = selectedDiff !== null && selectedDiff.file === d.file;
                const name = d.name || tr("insp.unnamedDiff");
                const keysText = formatKeys(d.keys);
                const hasDiffAudio = res.audioUrl !== null;
                const hasDiffCover = res.coverUrl !== null;
                const audioOrigin = hasDiffAudio ? (res.audioFrom === "diff" ? tr("insp.fromDiff") : tr("insp.fromSong")) : tr("insp.no");
                const coverOrigin = hasDiffCover ? (res.coverFrom === "diff" ? tr("insp.diffBg") : tr("insp.fromSong")) : tr("insp.no");
                const label = [
                  name,
                  keysText,
                  "OD " + formatNumber(d.od),
                  "HP " + formatNumber(d.hp),
                  tr("insp.audioItem", { value: hasDiffAudio ? tr("insp.audioOn", { origin: audioOrigin }) : tr("insp.audioOff") }),
                  tr("insp.bgItem", { value: hasDiffCover ? tr("insp.bgOn", { origin: coverOrigin }) : tr("insp.bgOff") }),
                  isSelected ? tr("insp.viewing") : null,
                ]
                  .filter((part): part is string => part !== null)
                  .join(tr("insp.listSep"));

                return (
                  <li key={d.file}>
                    <button
                      type="button"
                      className="ci-diff"
                      aria-pressed={isSelected}
                      aria-label={label}
                      title={name}
                      onClick={() => handlePick(d)}
                    >
                      <span className="ci-diff-main">
                        <span className="ci-diff-name">{name}</span>
                        <span className="ci-keys">{keysText}</span>
                      </span>
                      <span className="ci-diff-meta">
                        <span className="ci-stat">
                          OD <b>{formatNumber(d.od)}</b>
                        </span>
                        <span className="ci-stat">
                          HP <b>{formatNumber(d.hp)}</b>
                        </span>
                        <span className="ci-flags">
                          <span
                            className={hasDiffAudio ? "ci-flag ci-flag-on" : "ci-flag ci-flag-off"}
                            title={hasDiffAudio ? tr("insp.hasAudioTitle", { origin: audioOrigin }) : tr("insp.noAudioTitle")}
                          >
                            <IconNote size={12} />
                            <span className="ci-sr">{hasDiffAudio ? tr("insp.srHasAudio") : tr("insp.srNoAudio")}</span>
                          </span>
                          <span
                            className={hasDiffCover ? "ci-flag ci-flag-on" : "ci-flag ci-flag-off"}
                            title={hasDiffCover ? tr("insp.hasBgTitle", { origin: coverOrigin }) : tr("insp.noBgTitle")}
                          >
                            <IconImage size={12} />
                            <span className="ci-sr">{hasDiffCover ? tr("insp.srHasBg") : tr("insp.srNoBg")}</span>
                          </span>
                        </span>
                        {isSelected && (
                          <span className="ci-current-flag">
                            <IconCheck size={11} />
                            {tr("insp.currentFlag")}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

    </aside>
  );
}

/**
 * 供外层工具栏 / 播放器放置的开关按钮：关闭时按 openMode 打开，打开时收起。
 * 也可作为状态条使用（打开时附带「停靠 / 悬浮」徽章）。
 */
export function InspectorToggle({
  mode,
  onModeChange,
  openMode = "docked",
  showStatus = true,
  className,
}: InspectorToggleProps) {
  const lang = useAppLanguage();
  const tr = (key: AppMessageKey, params?: Record<string, string | number>) => translateApp(lang, key, params);
  const open = mode !== "closed";
  return (
    <button
      type="button"
      className={className ? "ci-toggle " + className : "ci-toggle"}
      aria-pressed={open}
      aria-label={open ? tr("insp.toggleCollapse") : tr("insp.toggleExpand")}
      title={open ? tr("insp.toggleCollapse") : tr("insp.toggleExpand")}
      onClick={() => onModeChange(open ? "closed" : openMode)}
    >
      <span className="ci-toggle-icon" aria-hidden="true">
        <IconPanel size={15} />
      </span>
      <span className="ci-toggle-label">{tr("insp.title")}</span>
    </button>
  );
}