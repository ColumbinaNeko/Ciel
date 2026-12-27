import type { Ref } from "react";
import { type ManiaKeymodeSkin, type ManiaNote, type TimingPoint, type ViewState } from "../types/index";
import { type EditorKeybinds } from "../lib/editorKeybinds";
import type { prepareNotePaste } from "../lib/editorClipboard";
import { type LaneColourScheme } from "../lib/laneColours";
import type { Waveform } from "../hooks/useWaveform";
import { type AudioSeekSignal, type AudioSeekTransition } from "../lib/audioSeek";
import type { EditorViewportChannel } from "../lib/editorViewport";
import { type DifficultyClip, type NoteClip } from "../state/clipboardStore";
import type { EditorTool } from "../lib/placementTool";

// Ciel 编辑器各组件与组合式函数共用的数据契约。
// 这些名字沿用对外约定，字段是跨模块接口，不属于某个实现。

/** 可复制击打音的来源谱面。 */
export type HitsoundSource = {
  id: string;
  name: string;
  hitsoundCount: number;
  noteCount: number;
};

/** 画布右侧被侧栏占去的宽度，轨道在剩余空间里居中。 */
export type ManiaEditorProps = {
  mobile?: boolean;
  rightInset?: number;
  touchMode?: "move" | "note" | "select" | "erase";
  controlsRef?: Ref<MobileEditorControls>;

  patternTitle?: string;
  difficultyName?: string;
  notes: ManiaNote[];
  keyCount: number;
  timingPoints: TimingPoint[];
  previewTime: number;
  view: ViewState;
  getCurrentTime: () => number;
  getVisualCurrentTime: (frameNow?: number) => number;
  isVisualSeekActive: (frameNow?: number) => boolean;
  isPlaying: boolean;
  seekSignal?: AudioSeekSignal;
  backgroundUrl: string | null;
  /** 图片身份。同一张图切到别的难度时用它识别，避免重复淡入；未给时按 URL 判断。 */
  backgroundKey?: string | null;
  /** 双栏预览：0 画左半边，1 画右半边，share 是左栏宽度占比。 */
  backgroundStage?: { share: number; part: 0 | 1 };
  /** 不画背景垫底；双栏视图在外层统一铺图。 */
  transparentBackground?: boolean;
  videoUrl?: string | null;
  videoOffsetMs?: number;
  playbackRate?: number;
  /** 谱面时间相对原始音频的倍率：波形分桶、视频时间都要先换算。 */
  timeScale?: number;
  dimBackground: number;
  /** 背景模糊半径（像素），0 表示清晰。 */
  backgroundBlur?: number;
  /** 轨道波形的透明比例 0–100，默认 75 保留原始观感。 */
  waveformTransparency?: number;
  skin: ManiaKeymodeSkin | null;
  playfieldScale: number;
  noteHeightScale: number;
  longNoteBodyScale: number;
  smoothScrolling?: boolean;
  upscroll?: boolean;
  zenMode: boolean;
  onPlaceNote: (note: ManiaNote) => void;
  onDeleteNote: (id: string) => void;
  onAddNotes: (notes: ManiaNote[]) => void;
  onDeleteNotes: (ids: string[]) => void;
  onMoveNotes: (notes: ManiaNote[]) => void;
  onView: (view: ViewState) => void;
  onSeek: (ms: number, transition?: AudioSeekTransition) => void;
  currentHitSound: number;
  currentSampleSet: number;
  onCurrentHitSound: (value: number) => void;
  onCurrentSampleSet: (value: number) => void;
  hitsoundSources?: HitsoundSource[];
  onCopyHitsounds?: (sourceId: string) => void;
  /** 默认皮肤音符取常规配色还是色弱配色。 */
  laneColourScheme?: LaneColourScheme;
  /** 按音符所在拍分染色，不用轨道色。 */
  snapColours?: boolean;
  /** 要求闪一下的轨道；at 是 performance.now() 时刻。 */
  laneFlash?: { column: number; at: number } | null;
  /** 把本难度的击打音复制到同音频的所有难度。 */
  onCopyHitsoundsToAll?: () => void;
  /** 把剪贴板里带资源的难度贴进当前谱面。 */
  onPasteDifficulty?: (clip: DifficultyClip) => void;
  /** 参考轨道无需粘贴入口时设为 true。 */
  hideClipboard?: boolean;
  readOnly?: boolean;
  /** 参考谱只读选择：允许点选/框选/复制/全选，所有写入与拖动仍禁用。 */
  referenceSelectOnly?: boolean;
  keyboardShortcuts?: boolean;

  /** 判定线离画布边缘的像素偏移。 */
  hitPosition?: number;
  /** 音符命中时是否在轨道底部画光晕。 */
  hitLight?: boolean;
  /** 每帧写入轨道与判定线的位置（画布 CSS 像素），供布局浮层画拖拽把手。 */
  playfieldBoundsRef?: {
    current: { left: number; width: number; hitY: number; height: number } | null;
  };
  /** 每帧广播可视时间范围，给总览条使用。 */
  viewportChannel?: EditorViewportChannel;
  waveformOverlay?: Waveform | null;
  onToggleWaveformOverlay?: () => void;

  hideHints?: boolean;
  bookmarks?: number[];
  /** 音频在谱面时间里的总长，用于限制可落音符的范围。 */
  songEndMs?: number;
  svEndMs?: number;
  trimStartMs?: number;
  trimEndMs?: number;
  showTimingLines?: boolean;
  /** 预览播放时按绿线的 SV 扭曲滚动。 */
  svPreview?: boolean;
  /** 选区变化时回报：时间跨度（给 SV 面板）与音符 id 集合。 */
  onSelectionRange?: (
    range: {
      start: number;
      end: number;
      count: number;
      ids: ReadonlySet<string>;
    } | null,
  ) => void;
  /** 外部写入模型里的选区；提供时与画布选区双向同步（用于 Note Tools 按列选择等）。 */
  selectionIds?: ReadonlySet<string>;
  /** 可重绑定的音符区快捷键；缺省使用默认键位。 */
  editorKeybinds?: EditorKeybinds;
};

/** 移动端选中面板等外部按钮要调用的动作。 */
export type MobileEditorControls = {
  openPanel: (panel: "selection" | "clipboard" | "hitsounds" | "view") => void;
  selectAll: () => void;
  clearSelection: () => void;
  copy: () => void;
  cut: () => void;
  paste: () => void;
  delete: () => void;
};

/** 正在拖出的音符或正在拉伸的长条。 */
export type DragState = {
  column: number;
  startTime: number;
  currentTime: number;
  /** 被拉伸取代的原长条。 */
  replace?: ManiaNote;
  /** 拖的是长条的尾巴，currentTime 是新的终点。 */
  resize?: boolean;
  /**
   * 按在长尾把手边缘且下方是空轨道（Note/Hold 工具）：如果没有拖动，
   * 松开时改为在这个时刻放一个普通音符。
   */
  placeOnClick?: number;
  /** Note 工具：松手位置就是音符位置，怎么拖也不会变成长条。 */
  noteOnly?: boolean;
};

/** 当前工具，等价于放置工具加选择工具。 */
export type InteractionMode = EditorTool;

/** 选择手势：普通框选（松手替换选区），或 Shift 拖动的实时叠选框选（边拉框边并入已有选区）。 */
export type SelectionDragState = {
  /** Shift 拖动：矩形内扫到的音符与按下时的选区取并集，拖动中实时高亮；普通拖动会替换旧选区。 */
  additive?: boolean;
  /** 起手点在未选中的音符上：松手前先保留点击选中效果，拖动后才切换成矩形框选。 */
  fromHit?: boolean;
  /** 已越过点击阈值并开始实时更新选区。 */
  applied?: boolean;
  baseIds?: Set<string>;
  startX: number;
  startY: number;
  startTime: number;
  currentX: number;
  currentY: number;
  currentTime: number;
  /** 指针最后一次原始坐标（未夹在画布内），用于判断是否贴边/越界自动滚动。 */
  rawX?: number;
  rawY: number;
};

/** 抓取并移动一组音符的手势。 */
export type MoveDragState = {
  /** 按下时抓到的音符，以及它当时是否已在选区里。 */
  hitId?: string;
  wasSelected?: boolean;
  startX: number;
  startY: number;
  colDelta: number;
  timeDelta: number;
  moved: boolean;
  timeMoved: boolean;
  /** 这组音符按下时的快照（带击打音等属性）。 */
  origin: ({
    id: string;
    column: number;
    startTime: number;
    endTime?: number;
  } & Partial<ManiaNote>)[];
};

/** 横向落到别的音符上、等待用户确认的轨道交换。 */
export type PendingLaneSwap = {
  /** 计算交换时的谱面；一旦被改动就作废。 */
  base: ManiaNote[];
  moved: ManiaNote[];
  displaced: ManiaNote[];
  /** 所有会移动的音符及其目标形态。 */
  preview: Map<string, ManiaNote>;
  displacedIds: Set<string>;
  /** 松手位置，用来定位确认气泡。 */
  x: number;
  y: number;
};

export type Clip = NoteClip;

/** 拖拽剪贴板音符到轨道上时的暂定粘贴结果。 */
export type ClipDropPreview = {
  clip: Clip;
  column: number;
  base: number;
  notes: ManiaNote[];
  timingPoints: TimingPoint[];
  keyCount: number;
  snapDivisor: number;
  lo: number;
  hi: number;
  result: ReturnType<typeof prepareNotePaste>;
  acceptedIds: Set<string>;
};
