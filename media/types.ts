/** 播放模式：顺序（播到底停）、单曲循环、列表循环。 */
export type PlayMode = "sequential" | "repeatOne" | "repeatAll";

/** 当前持有媒体控制权的界面区域。 */
export type MediaOwner = "library" | "preview" | "editor" | "menu";

/** 交给媒体引擎的一首曲目；audioUrl 为空表示不可播放。 */
export type MediaTrack = {
  rate?: number;
  id: string;
  assetId?: string;
  title: string;
  artist?: string;
  audioUrl: string | null;
  coverUrl?: string | null;
  previewTimeMs?: number;
};

/** 对外暴露的播放状态。每次变化都会生成一个新的冻结快照。 */
export type MediaSnapshot = {
  owner: MediaOwner | null;
  track: MediaTrack | null;
  playing: boolean;
  positionMs: number;
  durationMs: number;
  volume: number;
  /** 播放倍率；1 为原速。 */
  playbackRate: number;
  /** 变速试听时是否保持音高。 */
  preservesPitch: boolean;
  error: string | null;
};

export type MediaListener = (s: MediaSnapshot) => void;
