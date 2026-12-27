/** 编辑器预览用到的类型（时间点、视图状态、外观设置等）。 */

export type ManiaNote = {
  id: string;
  column: number;
  startTime: number;
  endTime?: number;
  hitSound?: number;
  sampleSet?: number;
  additionSet?: number;
  sampleIndex?: number;
  sampleVolume?: number;
  sampleFile?: string;
};

export const FREE_SNAP = 0;
export type SnapDivisor = number;
export const SNAP_DIVISORS: SnapDivisor[] = Array.from({ length: 48 }, (_, i) => i + 1);
export const SNAP_OPTIONS: SnapDivisor[] = [...SNAP_DIVISORS, FREE_SNAP];
/** 吸附 slider 的固定档位（不含 none / 自定义）。 */
export const SNAP_SLIDER_STOPS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 12, 16] as const;

export type TimingPoint = {
  id: string;
  time: number;
  uninherited: boolean;
  bpm: number;
  sv: number;
  meter: number;
  sampleSet: number;
  sampleIndex: number;
  volume: number;
  kiai: boolean;
  /** 原始 effects 位（保留非 KIAI 位）。 */
  effects?: number;
  /** 原始时序行的列 token（未改动时原样写回，保留小数与字段）。 */
  rawTokens?: string[];
  omitFirstBarline?: boolean;
};

export type ViewState = {
  scrollSpeed: number;
  /** 当前 1/n 分度（始终为正整数 1..48）；none 只隐藏网格，不改它。 */
  snapDivisor: SnapDivisor;
  /** 自由模式：只关闭自动吸附；分度线和分度选择仍生效。 */
  snapFree: boolean;
  /** 分度线是否显示；none 时为 false。 */
  snapGrid: boolean;
};

export const MIN_SCROLL_SPEED = 3;
export const MAX_SCROLL_SPEED = 45;
export const MIN_SV = 0.01;
export const MAX_SV = 10;
export const clampSv = (sv: number): number =>
  Number.isFinite(sv) ? Math.max(MIN_SV, Math.min(MAX_SV, sv)) : 1;

export const HITSOUND_WHISTLE = 2;
export const HITSOUND_FINISH = 4;
export const HITSOUND_CLAP = 8;
export const SAMPLE_SET_NAMES = ["auto", "normal", "soft", "drum"] as const;

let seq = 0;
export function uid(prefix = "id"): string {
  seq += 1;
  return prefix + "_" + Date.now().toString(36) + "_" + seq.toString(36);
}

export type ManiaColumnSkin = {
  columnBackground: string;
  bodyStretch: boolean;
  columnWidth: number;
  noteHeightScale: number;
  noteUrl: string | null;
  holdHeadUrl: string | null;
  holdBodyUrl: string | null;
  holdTailUrl: string | null;
  keyUrl: string | null;
  keyDownUrl: string | null;
};
export type ManiaStagePiece = {
  frames?: string[];
  fps?: number;
  url: string;
  scale: number;
};
export type ManiaStageSkin = {
  left: ManiaStagePiece | null;
  right: ManiaStagePiece | null;
  bottom: ManiaStagePiece | null;
  hint: ManiaStagePiece | null;
};
export type ManiaKeymodeSkin = {
  keys: number;
  columns: ManiaColumnSkin[];
  stage: ManiaStageSkin;
  declared: boolean;
};

/** 编辑器布局设置（只保留布局浮层会读写的那部分）。 */
export type AppSettings = {
  playfieldScale: number;
  dimBackground: number;
  playfieldHitPosition: number;
  noteHeightScale: number;
  longNoteBodyScale: number;
  upscroll: boolean;
  backgroundBlur: number;
  smoothScrolling: boolean;
  showTimingLines: boolean;
  hitLight?: boolean;
  svPreview?: boolean;
  zoom?: number;
};
