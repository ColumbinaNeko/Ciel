import { composing } from "../../shared/keyboardScope";
import { shortcutOverlayIsOpen } from "../hooks/useDialog";
import { renderPatternCard } from "../lib/shareCard";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  SNAP_SLIDER_STOPS,
  MAX_SCROLL_SPEED,
  MIN_SCROLL_SPEED,
  uid,
  HITSOUND_WHISTLE,
  HITSOUND_FINISH,
  HITSOUND_CLAP,
  SAMPLE_SET_NAMES,
  type ManiaNote,
  type ManiaStagePiece,
} from "../types/index";
import {
  activeTimingAt,
  beatLength,
  gridLinesInRange,
  kiaiAt,
  noteSnapColour,
  noteSnapDivisor,
  snapTime,
  stepToSnap,
} from "../lib/timing";
import { buildSvMap, svPositionAt } from "../lib/sv";
import { effectiveSnapDivisor, nearestSliderIndex } from "../lib/snapState";
import { firstNoteFrom, notesByTime } from "../lib/notesMemo";
import { notesToPattern } from "../lib/patterns";
import {
  NOTE_CLIP_DRAG_TYPE,
  positionPatternForDrop,
  prepareNotePaste,
} from "../lib/editorClipboard";
import {
  formatOsuClock,
  formatOsuTimestamp,
  notesAtOsuTimestamp,
  parseOsuTimestamp,
  type OsuTimestamp,
} from "../lib/osuTimestamp";
import { catchPastedText } from "../lib/pasteText";
import {
  activeClip,
  clearClipboard,
  getClipboard,
  pushClip,
  selectClip,
  useClipboard,
} from "../state/clipboardStore";
import { defaultLaneColour } from "../lib/laneColours";
import { accentRgbCss } from "../lib/accentColor";
import {
  consumeLocalSeekSignal,
  type AudioSeekRequest,
  type AudioSeekTransition,
} from "../lib/audioSeek";
import { computeWaveformOverlay } from "../lib/waveform";
import {
  hasNoteCollisions,
  placementFor,
  withoutNoteCollisions,
} from "../lib/noteCollision";
import { laneSwapFor } from "../lib/laneSwap";
import {
  loadPlacementTool,
  savePlacementTool,
  type PlacementTool,
} from "../lib/placementTool";
import { NoteInspector } from "./NoteInspector";
import { EditorPanel } from "./EditorPanel";
import { Button, Toggle, Field } from "../components/ui/Controls";
import { Modal } from "../components/ui/Modal";
import {
  mirrorColumns,
  reverseTime,
  scaleTime,
  shuffleColumns,
} from "../lib/noteTools";
import { Menu } from "../components/ui/Menu";
import { SnapBadge } from "../components/ui/SnapBadge";
import { DifficultyClipLabel } from "../components/ui/DifficultyClipLabel";
import { t } from "../i18n/core";
import { FONT_STACK as CANVAS_FONT_STACK } from "../lib/fontStack";
import {
  reduceMotion,
  renderScale,
  usePerformanceMode,
} from "../state/performanceMode";
import { parallaxScale } from "../lib/interfaceFeel";
import { PatternImageModal } from "./PatternImageModal";

import {
  columnUnits,
  drawCover,
  drawHitsoundLetters,
  drawHoldBody,
  drawReceptor,
  drawReceptorGlow,
  drawSprite,
  drawTailHandle,
  drawTailTimeLabel,
  hitsoundOf,
  LANE_FLASH_MS,
  laneFlashStrength,
  normalizeRect,
  NOTE_HEIGHT,
  opaqueBounds,
  roundRect,
  skinUnit,
  stageFrame,
} from "./canvasDraw";
import type {
  CanvasRect,
  ColumnRender,
  StagePieceRender,
  StageRender,
} from "./canvasDraw";
import { ClipThumb } from "./ClipPreview";
import {
  drawPlayfieldBounds,
  drawSnapGrid,
  drawTimingMarkers,
  drawLaneMask,
  laneMaskRect,
  type PlayfieldFrame,
} from "./playfieldLayers";
import { useEditorKeys } from "./useEditorKeys";
import { HitsoundAddBtn, SelectionActionButton } from "./EditorButtons";
import {
  PARALLAX_EASE,
  PARALLAX_SNAP_EPSILON,
  SCALE_SNAP_EPSILON,
  SCROLL_SPEED_EASE,
  SCROLL_SPEED_SNAP_EPSILON,
  SV_BLEND_SNAP_EPSILON,
  canvasPointFromClient,
  columnAtXFor,
  easeParallax,
  easeToward,
  hitLineInset as hitLineInsetAt,
  laneGeometryFor,
  pixelsPerMs as pixelsPerMsAt,
  playheadY as playheadYAt,
  screenYToTime,
  scrollDirection,
  timeToScreenY,
  type ScrollAxis,
} from "./playfieldTransform";
import {
  moveDragOutcome,
  movedNoteRaw,
  movedNoteSnapped,
  pointerCancelAction,
} from "./playfieldPointer";
import type {
  Clip,
  ClipDropPreview,
  DragState,
  InteractionMode,
  ManiaEditorProps,
  MoveDragState,
  PendingLaneSwap,
  SelectionDragState,
} from "./editorTypes";

/* 音符区：可交互的画布。绘制、手势和琴键都在这一个组件里，
 * 但纯数学与纯决策分别委托给 playfieldTransform / playfieldPointer / playfieldLayers。 */

const TOOL_LABELS = {
  note: { label: "editor.noteMode", title: "editor.noteModeTitle" },
  hold: { label: "editor.holdMode", title: "editor.holdModeTitle" },
  select: { label: "editor.selectMode", title: "editor.selectModeTitle" },
} as const;

/** 框选矩形离画布边缘的留边。 */
const BOX_MARGIN = 12;
/** 拖动框选靠近画布上下边缘多少像素内开始自动滚动。 */
const BOX_AUTOSCROLL_EDGE = 56;
/** 自动滚动基础速度（像素/秒，满强度时）。 */
const BOX_AUTOSCROLL_SPEED = 1100;
/** 皮肤给轨道铺的底色明度（乘在列背景上的透明度）。 */
const SKIN_BOX_ALPHA = 0.55;
/** 指针离长条末端的这个距离内都算抓到把手。 */
const TAIL_GRAB_PX = 8;
/** 音符结束后判定键余辉亮多久（毫秒）。 */
const JUDGE_GLOW_MS = 90;
/** 新背景延迟多久开始淡入、淡入多久。 */
const BACKDROP_HOLD_MS = 700;
const BACKDROP_FADE_MS = 500;
/** 背景视差的最大偏移（像素）。 */
const DRIFT_REACH_PX = 10;
/** osu! 把长条纹理铺成的固定高度。 */
const BODY_STRIP_UNITS = 32800;
/** 皮肤默认列宽：默认 30 单位乘 768/480。 */
const DEFAULT_COLUMN_UNITS = 48;

/**
 * 可以放新音符的时间范围：不早于 0、不晚于音频结尾，有裁剪时再受裁剪限制。
 * 已经在范围外的旧音符不会被删除；这里只管新放的音符。
 */
function playableRange(input: ManiaEditorProps): { lo: number; hi: number } {
  const songEnd = input.songEndMs ?? 0;
  let hi = songEnd > 0 ? songEnd : Infinity;
  if (input.trimEndMs !== undefined) hi = Math.min(hi, input.trimEndMs);
  return { lo: Math.max(0, input.trimStartMs ?? 0), hi };
}

/** 拖拽时替换浏览器默认半透明截图用的 1×1 透明图（模块加载时创建一次，到第一次拖动时早已解码）。 */
const EMPTY_DRAG_PICTURE =
  typeof Image === "undefined"
    ? null
    : Object.assign(new Image(1, 1), {
        src: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
      });

/*
 * 难度切换时只保留到本轮挂载结束，退出编辑器后不再持有曲绘。
 * 同一张图重新进入时无需再等解码，既不闪也不重新淡入。
 * key 区分图片身份，url 用来确认解码结果仍对应现用地址。
 */
let retainedBackdrop: {
  key: string;
  url: string;
  img: HTMLImageElement;
} | null = null;

export function ManiaEditor(props: ManiaEditorProps) {
  /* ------------------------------ 工具与面板状态 ------------------------------ */

  const [drawer, setDrawer] = useState<
    "selection" | "clipboard" | "hitsounds" | "view" | null
  >(null);
  const [activeTool, setActiveTool] = useState<InteractionMode>(loadPlacementTool);
  const activeToolRef = useRef<InteractionMode>(activeTool);
  activeToolRef.current = activeTool;
  /** 最近一次真正用到的放置工具（Note/Hold），Q 回到它。 */
  const lastPlacementRef = useRef<PlacementTool>(
    activeTool === "select" ? "hold" : activeTool,
  );
  useEffect(() => {
    if (activeTool === "select" || lastPlacementRef.current === activeTool) return;
    lastPlacementRef.current = activeTool;
    savePlacementTool(activeTool);
  }, [activeTool]);
  const [shiftHeld, setShiftHeld] = useState(false);
  const shiftHeldRef = useRef(false);
  /** 指针正在长条末端上（或正在拉伸）：光标变成上下调整大小。 */
  const [endHover, setEndHover] = useState(false);
  /** 指针下那根长条的 id，用来画它的把手。 */
  const hoverEndIdRef = useRef<string | null>(null);
  const [keysVisible, setKeysVisible] = useState(true);
  const keysVisibleRef = useRef(true);
  keysVisibleRef.current = keysVisible;
  const [addonsMode, setAddonsMode] = useState(false);
  const addonsModeRef = useRef(false);
  addonsModeRef.current = addonsMode;
  /** 滑出动画期间还要挂着击打音工具条，所以下架状态和可见状态分开。 */
  const [addonTrayShown, setAddonTrayShown] = useState(false);
  const [addonTrayLeaving, setAddonTrayLeaving] = useState(false);
  const [chosenCount, setChosenCount] = useState(0);
  // 选区本体在 ref 里；这个版本号让大小没变的“换了一批”也能触发重渲染。
  const [, setChoiceVersion] = useState(0);
  const pasteboard = useClipboard();
  const currentClip = activeClip(pasteboard);
  const clipHistory = pasteboard.entries;
  const [toastText, setToastText] = useState("");

  useEffect(() => {
    if (!toastText) return;
    const timer = window.setTimeout(() => setToastText(""), 6000);
    return () => window.clearTimeout(timer);
  }, [toastText]);

  useEffect(() => {
    if (addonsMode) {
      setAddonTrayShown(true);
      setAddonTrayLeaving(false);
      return;
    }
    if (!addonTrayShown) return;
    setAddonTrayLeaving(true);
    const timer = window.setTimeout(() => {
      setAddonTrayShown(false);
      setAddonTrayLeaving(false);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [addonsMode, addonTrayShown]);

  /* ------------------------------ DOM 与渲染引用 ------------------------------ */

  const surfaceRef = useRef<HTMLCanvasElement | null>(null);
  const brushRef = useRef<CanvasRenderingContext2D | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const ecoMode = usePerformanceMode();
  const backdropImgRef = useRef<HTMLImageElement | null>(null);
  const backdropBornAtRef = useRef(0);
  const driftRef = useRef({ x: 0, y: 0, goalX: 0, goalY: 0 });
  const sideInsetRef = useRef(0);
  const videoSeekRevision = useRef<number | undefined>(undefined);
  const videoTargetRef = useRef<number | null>(null);
  const skinColumnsRef = useRef<ColumnRender[]>([]);
  const skinStageArtRef = useRef<StageRender | null>(null);
  const markedIdsRef = useRef<Set<string>>(new Set());
  const latestRef = useRef(props);
  latestRef.current = props;

  /* ------------------------------ 选区导出 / 卡片 ------------------------------ */

  const [cardRequest, setCardRequest] = useState<Parameters<
    typeof renderPatternCard
  >[0] | null>(null);
  const openSelectionCard = useCallback(() => {
    const current = latestRef.current;
    const picked = current.notes.filter((note) => markedIdsRef.current.has(note.id));
    if (!picked.length) return;
    setCardRequest({
      notes: picked,
      keyCount: current.keyCount,
      timingPoints: current.timingPoints,
      title: current.patternTitle ?? t("editor.patternSelection"),
      difficulty: current.difficultyName ?? "",
      upscroll: current.upscroll,
    });
  }, []);

  /* ------------------------------ 重绘调度 ------------------------------ */

  const needsRepaintRef = useRef(true);
  needsRepaintRef.current = true;
  const wakeLoopRef = useRef<() => void>(() => {});
  const invalidate = useCallback(() => {
    needsRepaintRef.current = true;
    wakeLoopRef.current();
  }, []);
  // 一次 render 只标记画布需要重画；空闲时帧循环是睡的，这里叫醒它。
  // 于是在设置面板里改的数值也能立刻在画布上生效。
  useEffect(() => {
    invalidate();
  }, [props.designVisible, props.waveformTransparency, props.dimBackground, props.backgroundBlur, invalidate]);
  useEffect(() => {
    invalidate();
    return props.storyboard?.subscribe(invalidate);
  }, [props.storyboard, invalidate]);

  const frameClockRef = useRef(
    props.smoothScrolling === false
      ? props.getCurrentTime()
      : props.getVisualCurrentTime(),
  );
  const lastSeenSeekRevRef = useRef(props.seekSignal?.revision ?? 0);
  const queuedSeekRef = useRef<{ time: number; transition: AudioSeekTransition } | null>(null);
  const seekFlushRafRef = useRef(0);
  const ownSeekQueueRef = useRef<AudioSeekRequest[]>([]);
  const shownClock = useCallback(() => frameClockRef.current, []);
  const easedSpeedRef = useRef(props.view.scrollSpeed);
  const easedZoomRef = useRef(props.playfieldScale || 1);
  const lastStepAtRef = useRef(
    typeof performance !== "undefined" ? performance.now() : 0,
  );

  /* 交互产生的 seek 先攒到下一帧再发，并记下自己发出的记录，用来识别回声。 */
  const deliverQueuedSeek = useCallback(() => {
    if (seekFlushRafRef.current) {
      cancelAnimationFrame(seekFlushRafRef.current);
      seekFlushRafRef.current = 0;
    }
    const pending = queuedSeekRef.current;
    queuedSeekRef.current = null;
    if (!pending) return;
    ownSeekQueueRef.current.push(pending);
    if (ownSeekQueueRef.current.length > 8) ownSeekQueueRef.current.shift();
    latestRef.current.onSeek(pending.time, pending.transition);
    invalidate();
  }, [invalidate]);

  const requestSeek = useCallback(
    (time: number, transition: AudioSeekTransition) => {
      queuedSeekRef.current = { time, transition };
      if (!seekFlushRafRef.current) {
        seekFlushRafRef.current = requestAnimationFrame(deliverQueuedSeek);
      }
    },
    [deliverQueuedSeek],
  );

  useEffect(
    () => () => {
      cancelAnimationFrame(seekFlushRafRef.current);
      seekFlushRafRef.current = 0;
      queuedSeekRef.current = null;
      ownSeekQueueRef.current = [];
    },
    [],
  );

  useLayoutEffect(() => {
    const signal = props.seekSignal;
    if (!signal || signal.revision === lastSeenSeekRevRef.current) return;
    lastSeenSeekRevRef.current = signal.revision;
    const leftover = consumeLocalSeekSignal(ownSeekQueueRef.current, signal);
    if (leftover !== null) {
      ownSeekQueueRef.current = leftover;
      invalidate();
      return;
    }
    // 外部时间轴的跳转一定赢过还排在本画布里的输入。
    ownSeekQueueRef.current = [];
    cancelAnimationFrame(seekFlushRafRef.current);
    seekFlushRafRef.current = 0;
    queuedSeekRef.current = null;
    invalidate();
  }, [props.seekSignal, invalidate]);

  const { getCurrentTime, timeScale, isPlaying } = props;
  const suppressTailHover = !!(isPlaying && props.storyboard);
  useEffect(() => {
    if (suppressTailHover) {
      hoverEndIdRef.current = null;
      setEndHover(false);
    }
  }, [suppressTailHover]);
  useEffect(() => {
    const now = performance.now();
    const target =
      latestRef.current.smoothScrolling === false
        ? getCurrentTime()
        : latestRef.current.getVisualCurrentTime(now);
    if (!Number.isFinite(target)) return;
    frameClockRef.current = target;
    invalidate();
  }, [getCurrentTime, timeScale, isPlaying, invalidate]);

  /* SV 扭曲在进出时渐入渐出，所以开停播放不会让音符跳位。锚点是判定线的滚动位置，
   * 每帧只算一次，免得 timeToScreenY / screenYToTime 每次多做一次二分。 */
  const warpMixRef = useRef(0);
  const warpAnchorRef = useRef(0);
  const buildWarp = useCallback(
    () =>
      buildSvMap(latestRef.current.timingPoints, {endMs: latestRef.current.svEndMs ?? latestRef.current.songEndMs}),
    [],
  );

  /* ------------------------------ 测量 / FPS / 指针状态 ------------------------------ */

  const boxRef = useRef({ width: 800, height: 600, dpr: 1 });
  const fpsMeterRef = useRef({
    show:
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("fps"),
    frames: 0,
    windowStart: typeof performance !== "undefined" ? performance.now() : 0,
    fps: 0,
    drawMs: 0,
  });
  const pointerPosRef = useRef<{ x: number; y: number; inside: boolean }>({
    x: 0,
    y: 0,
    inside: false,
  });
  const holdDragRef = useRef<DragState | null>(null);
  const boxDragRef = useRef<SelectionDragState | null>(null);
  const grabDragRef = useRef<MoveDragState | null>(null);
  const draggingClipRef = useRef<Clip | null>(null);
  const dropDraftRef = useRef<ClipDropPreview | null>(null);
  const boxAutoscrollRef = useRef<number | null>(null);
  const boxAutoLastAtRef = useRef(0);
  const boxAutoTargetRef = useRef<number | null>(null);
  const boxCapturedRef = useRef(false);
  /** 鼠标手势（框选/移动音符/拉伸或放置长条）是否已对画布设置 pointer capture（E5）。 */
  const gestureCapturedRef = useRef(false);
  const contactsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const panRef = useRef<{
    time: number;
    lastMidY: number;
    distance?: number;
    speed?: number;
  } | null>(null);
  const fingerSessionRef = useRef(false);
  const tapRef = useRef<{
    x: number;
    y: number;
    toggle?: string;
    erase?: string;
  } | null>(null);

  const captureFocus = () => {
    const surface = surfaceRef.current;
    if (!surface) return;
    surface.dataset.pointerFocus = "";
    surface.focus({ preventScroll: true });
  };

  const cancelClipDrag = useCallback(() => {
    draggingClipRef.current = null;
    dropDraftRef.current = null;
    invalidate();
  }, [invalidate]);

  useEffect(() => {
    // 失焦时一并复位鼠标手势的捕获标记（useEditorKeys 会清拖动引用），避免残留到下一次 pointerup。
    const onWindowBlur = () => {
      cancelClipDrag();
      gestureCapturedRef.current = false;
      boxCapturedRef.current = false;
    };
    window.addEventListener("dragend", cancelClipDrag);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      window.removeEventListener("dragend", cancelClipDrag);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [cancelClipDrag]);

  useEffect(() => {
    if (props.readOnly) cancelClipDrag();
  }, [props.readOnly, cancelClipDrag]);

  /* ------------------------------ 选区本体 ------------------------------ */

  const chooseIds = useCallback(
    (ids: Set<string>) => {
      markedIdsRef.current = ids;
      setChosenCount(ids.size);
      setChoiceVersion((version) => version + 1);
      invalidate();
      const report = latestRef.current.onSelectionRange;
      if (!report) return;
      if (!ids.size) {
        report(null);
        return;
      }
      let first = Infinity;
      let last = -Infinity;
      for (const note of latestRef.current.notes) {
        if (!ids.has(note.id)) continue;
        if (note.startTime < first) first = note.startTime;
        const tail = note.endTime ?? note.startTime;
        if (tail > last) last = tail;
      }
      report(
        Number.isFinite(first) ? { start: first, end: last, count: ids.size, ids } : null,
      );
    },
    [invalidate],
  );

  useLayoutEffect(() => {
    const kept = markedIdsRef.current;
    if (!kept.size) return;
    chooseIds(
      new Set(props.notes.filter((note) => kept.has(note.id)).map((note) => note.id)),
    );
  }, [props.notes, chooseIds]);

  // Ciel 写入模型（Note Tools 等）改了选区时同步到画布；内容相同则跳过，避免与 onSelectionRange 来回触发。
  useLayoutEffect(() => {
    const wanted = props.selectionIds;
    if (!wanted) return;
    const current = markedIdsRef.current;
    if (wanted.size === current.size && [...wanted].every((id) => current.has(id))) return;
    chooseIds(new Set(wanted));
  }, [props.selectionIds, chooseIds]);

  /* ------------------------------ 轨道交换确认 ------------------------------ */

  // 横向拖到别的音符上时先停在这里等确认；确认前画布按交换后的预览绘制。
  const [swapOffer, setSwapOffer] = useState<PendingLaneSwap | null>(null);
  const swapOfferRef = useRef<PendingLaneSwap | null>(null);
  const swapBubbleRef = useRef<HTMLDivElement | null>(null);
  // 挡路又无法交换的音符，暂时描红。
  const swapBlockedIdsRef = useRef<Set<string> | null>(null);

  const publishSwap = useCallback(
    (next: PendingLaneSwap | null) => {
      swapOfferRef.current = next;
      setSwapOffer(next);
      invalidate();
    },
    [invalidate],
  );

  const acceptSwap = useCallback(() => {
    const offer = swapOfferRef.current;
    if (!offer) return;
    publishSwap(null);
    if (latestRef.current.notes !== offer.base) return;
    // 一次更新提交双方，用户按一次撤销就都回去了。
    latestRef.current.onMoveNotes([...offer.moved, ...offer.displaced]);
  }, [publishSwap]);

  const blinkBlockedNotes = useCallback(
    (notes: ManiaNote[]) => {
      const ids = new Set(notes.map((note) => note.id));
      swapBlockedIdsRef.current = ids;
      invalidate();
      window.setTimeout(() => {
        if (swapBlockedIdsRef.current !== ids) return;
        swapBlockedIdsRef.current = null;
        invalidate();
      }, 1600);
    },
    [invalidate],
  );

  useEffect(() => {
    const offer = swapOfferRef.current;
    if (offer && (offer.base !== props.notes || props.readOnly)) publishSwap(null);
  }, [props.notes, props.readOnly, publishSwap]);

  useEffect(() => {
    if (!swapOffer) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || composing(event) || shortcutOverlayIsOpen()) return;
      if (event.key !== "Enter" && event.key !== "Escape") return;
      // 焦点在弹框的按钮上时，Enter 留给按钮自己触发。
      if (event.key === "Enter" && swapBubbleRef.current?.contains(event.target as Node)) {
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === "Enter") acceptSwap();
      else publishSwap(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [swapOffer, acceptSwap, publishSwap]);

  // 弹框贴着指针出现，靠下时翻到指针上方。
  useLayoutEffect(() => {
    const bubble = swapBubbleRef.current;
    const frame = frameRef.current;
    if (!bubble || !frame || !swapOffer) return;
    const gap = 14;
    const w = bubble.offsetWidth;
    const h = bubble.offsetHeight;
    const left = Math.min(
      Math.max(swapOffer.x - w / 2, 8),
      Math.max(8, frame.clientWidth - w - 8),
    );
    const top =
      swapOffer.y + gap + h <= frame.clientHeight - 8
        ? swapOffer.y + gap
        : Math.max(8, swapOffer.y - gap - h);
    bubble.style.left = left + "px";
    bubble.style.top = top + "px";
  }, [swapOffer]);

  /* ------------------------------ 选区读取与变换 ------------------------------ */

  const withinSong = useCallback((from: number, to = from) => {
    const { lo, hi } = playableRange(latestRef.current);
    return from >= lo - 0.5 && to <= hi + 0.5;
  }, []);

  const copyMarked = useCallback((): Clip | null => {
    const { notes, timingPoints } = latestRef.current;
    const picked = notes.filter((note) => markedIdsRef.current.has(note.id));
    if (!picked.length) {
      setToastText(t("editor.selectToCopy"));
      return null;
    }
    const timestamp = formatOsuTimestamp(picked) ?? undefined;
    const clip: Clip = {
      kind: "notes",
      id: uid("clip"),
      notes: notesToPattern(picked, timingPoints),
      timestamp,
    };
    pushClip(clip);
    // 系统剪贴板也放一份 osu! 时间戳（stable 编辑器复制时的做法），可以直接贴到论坛或聊天里。
    if (timestamp) void navigator.clipboard?.writeText(timestamp).catch(() => {});
    setToastText(t("editor.copiedNotes", { count: picked.length }));
    return clip;
  }, []);

  const removeMarked = useCallback(() => {
    if (latestRef.current.readOnly) return;
    const ids = [...markedIdsRef.current];
    if (!ids.length) return;
    latestRef.current.onDeleteNotes(ids);
    chooseIds(new Set());
  }, [chooseIds]);

  const cutMarked = useCallback(() => {
    if (latestRef.current.readOnly) return;
    if (copyMarked()) removeMarked();
  }, [copyMarked, removeMarked]);

  /**
   * 对选中的音符跑一个变换并提交，前提是结果不会出界或压到未选中的音符。
   * 返回是否提交成功。
   */
  const reworkMarked = useCallback(
    (
      transform: (chosen: ManiaNote[], keyCount: number) => ManiaNote[],
    ): boolean => {
      const current = latestRef.current;
      if (current.readOnly) return false;
      const ids = markedIdsRef.current;
      if (!ids.size) return false;
      const chosen = current.notes.filter((note) => ids.has(note.id));
      if (!chosen.length) return false;
      const changed = transform(chosen, current.keyCount);
      if (changed === chosen) return false;
      const wasBounded = new Set(
        chosen
          .filter((note) => withinSong(note.startTime, note.endTime ?? note.startTime))
          .map((note) => note.id),
      );
      const escapes = changed.some((note) => {
        const tail = note.endTime ?? note.startTime;
        if (note.startTime < 0 || note.column < 0 || note.column >= current.keyCount) {
          return true;
        }
        return !withinSong(note.startTime, tail) && wasBounded.has(note.id);
      });
      if (escapes) return false;
      const byId = new Map(changed.map((note) => [note.id, note]));
      const nextNotes = current.notes.map((note) => byId.get(note.id) ?? note);
      if (hasNoteCollisions(nextNotes)) return false;
      current.onMoveNotes(changed);
      return true;
    },
    [withinSong],
  );

  const mirrorMarked = useCallback(() => {
    reworkMarked(mirrorColumns);
  }, [reworkMarked]);

  const reverseMarked = useCallback(() => {
    reworkMarked((chosen) => reverseTime(chosen));
  }, [reworkMarked]);

  const scaleMarked = useCallback(
    (factor: number) => {
      reworkMarked((chosen) => scaleTime(chosen, factor));
    },
    [reworkMarked],
  );

  const shuffleMarked = useCallback(() => {
    // 洗牌可能落到未选中的音符上，多试几次等待一个不冲突的结果。
    for (let attempt = 0; attempt < 10; attempt++) {
      if (reworkMarked((chosen, keyCount) => shuffleColumns(chosen, keyCount))) return;
    }
  }, [reworkMarked]);

  const stepMarked = useCallback(
    (direction: "earlier" | "later" | "left" | "right") => {
      reworkMarked((chosen) => {
        if (direction === "left" || direction === "right") {
          const delta = direction === "left" ? -1 : 1;
          return chosen.map((note) => ({ ...note, column: note.column + delta }));
        }
        const { timingPoints, view } = latestRef.current;
        const sign = direction === "later" ? 1 : -1;
        return chosen.map((note) => {
          const start = stepToSnap(note.startTime, timingPoints, effectiveSnapDivisor(view), sign);
          const shift = start - note.startTime;
          return {
            ...note,
            startTime: start,
            endTime: note.endTime !== undefined ? note.endTime + shift : undefined,
          };
        });
      });
    },
    [reworkMarked],
  );

  /* ------------------------------ 粘贴 / 定位 ------------------------------ */

  const pasteClip = useCallback(() => {
    if (latestRef.current.readOnly) return;
    const clip = activeClip(getClipboard());
    if (!clip) {
      setToastText(t("editor.copyBeforePaste"));
      return;
    }
    if (clip.kind === "difficulty") {
      latestRef.current.onPasteDifficulty?.(clip);
      return;
    }
    const { timingPoints, view, keyCount, notes } = latestRef.current;
    const at = queuedSeekRef.current?.time ?? latestRef.current.getCurrentTime();
    const result = prepareNotePaste(
      clip.notes,
      at,
      keyCount,
      timingPoints,
      effectiveSnapDivisor(view),
      notes,
      playableRange(latestRef.current),
    );
    setToastText(result.message);
    if (!result.notes.length) return;
    latestRef.current.onAddNotes(result.notes);
    chooseIds(new Set(result.notes.map((note) => note.id)));
  }, [chooseIds]);

  /** 跳到 osu! 时间戳，并选中这里存在的那些音符。 */
  const jumpToStamp = useCallback(
    (stamp: OsuTimestamp) => {
      const { notes, timingPoints } = latestRef.current;
      queuedSeekRef.current = null;
      latestRef.current.onSeek(stamp.time);
      const clock = formatOsuClock(stamp.time);
      const expected = stamp.notes.length;
      if (!expected) {
        setToastText(t("editor.jumped", { clock }));
        return;
      }
      const found = notesAtOsuTimestamp(stamp, notes, timingPoints);
      chooseIds(new Set(found.map((note) => note.id)));
      let message: string;
      if (found.length >= expected) {
        message = t("editor.jumpedSelected", { clock, count: expected });
      } else if (found.length) {
        message = t("editor.jumpedSomeSelected", { clock, found: found.length, count: expected });
      } else if (expected === 1) {
        message = t("editor.jumpedNoteMissing", { clock });
      } else {
        message = t("editor.jumpedNotesMissing", { clock, count: expected });
      }
      setToastText(message);
    },
    [chooseIds],
  );

  /**
   * Ctrl+V：系统剪贴板若是 osu! 时间戳或 osu://edit 链接（来自论坛、聊天），
   * 就跳过去并选中它说的音符；其他文本仍按之前复制的图案粘贴。
   */
  const pasteFromSystem = useCallback(() => {
    const surface = surfaceRef.current;
    const ringState = surface?.dataset.pointerFocus;
    void catchPastedText().then((text) => {
      // 临时提交文本框抢了焦点，还原画布的聚焦指示状态。
      if (surface && ringState !== undefined && document.activeElement === surface) {
        surface.dataset.pointerFocus = ringState;
      }
      const stamp = text ? parseOsuTimestamp(text) : null;
      // 只要剪贴板里有一条自己的复制记录匹配就算自己的，不限于选中的那一条：
      // 选旧图案后系统剪贴板里仍是最近一次复制的时间戳。
      const own =
        !!text &&
        getClipboard().entries.some(
          (entry) =>
            entry.kind === "notes" && entry.timestamp?.trim() === text.trim(),
        );
      if (stamp && !own) jumpToStamp(stamp);
      else pasteClip();
    });
  }, [jumpToStamp, pasteClip]);

  const flipAddons = useCallback((bit: number) => {
    if (latestRef.current.readOnly) return;
    const ids = markedIdsRef.current;
    if (!ids.size) {
      latestRef.current.onCurrentHitSound(
        (latestRef.current.currentHitSound ?? 0) ^ bit,
      );
      return;
    }
    const picked = latestRef.current.notes.filter((note) => ids.has(note.id));
    const allHave = picked.every((note) => ((note.hitSound ?? 0) & bit) !== 0);
    const updated = picked.map((note) => {
      const value = note.hitSound ?? 0;
      return { ...note, hitSound: (allHave ? value & ~bit : value | bit) || undefined };
    });
    latestRef.current.onMoveNotes(updated);
  }, []);

  const chooseSampleSet = useCallback((setId: number) => {
    if (latestRef.current.readOnly) return;
    latestRef.current.onCurrentSampleSet(setId);
    const ids = markedIdsRef.current;
    if (!ids.size) return;
    const picked = latestRef.current.notes.filter((note) => ids.has(note.id));
    latestRef.current.onMoveNotes(
      picked.map((note) => ({ ...note, sampleSet: setId || undefined })),
    );
  }, []);

  useEditorKeys({
    keyboardShortcuts: props.keyboardShortcuts,
    canvasRef: surfaceRef,
    copySelection: copyMarked,
    cutSelection: cutMarked,
    deleteSelection: removeMarked,
    dragRef: holdDragRef,
    hitsoundModeRef: addonsModeRef,
    interactionModeRef: activeToolRef,
    markDirty: invalidate,
    mirrorSelection: mirrorMarked,
    moveDragRef: grabDragRef,
    openPatternImage: openSelectionCard,
    pasteFromKeyboard: pasteFromSystem,
    placementToolRef: lastPlacementRef,
    propsRef: latestRef,
    reverseSelection: reverseMarked,
    scaleSelection: scaleMarked,
    selectedNoteIdsRef: markedIdsRef,
    selectionAutoscrollTimeRef: boxAutoscrollRef,
    selectionDragRef: boxDragRef,
    setHitsoundMode: setAddonsMode,
    setInteractionMode: setActiveTool,
    setReceptorsOn: setKeysVisible,
    setSelection: chooseIds,
    setShiftActive: setShiftHeld,
    setTailHover: setEndHover,
    shiftActiveRef: shiftHeldRef,
    shuffleSelection: shuffleMarked,
    toggleAddition: flipAddons,
  });

  /* ------------------------------ 背景图 ------------------------------ */

  useEffect(() => {
    if (!props.backgroundUrl) {
      backdropImgRef.current = null;
      backdropBornAtRef.current = 0;
      retainedBackdrop = null;
      invalidate();
      return;
    }
    const url = props.backgroundUrl;
    const key = props.backgroundKey ?? url;
    // 只有图片身份相同（同一个 Blob）且 URL 没换（未被撤销）才复用解码结果。
    const retained = retainedBackdrop;
    const release = (picture: HTMLImageElement) => {
      picture.onload = picture.onerror = null;
      if (backdropImgRef.current === picture) backdropImgRef.current = null;
      const entry = retainedBackdrop;
      if (entry?.img !== picture) {
        picture.removeAttribute("src");
        return;
      }
      // A synchronous remount claims the image with a fresh entry.
      queueMicrotask(() => {
        if (retainedBackdrop === entry) retainedBackdrop = null;
      });
    };
    if (retained && retained.key === key && retained.url === url) {
      retainedBackdrop = { ...retained };
      backdropImgRef.current = retained.img;
      backdropBornAtRef.current = 0;
      invalidate();
      return () => release(retained.img);
    }
    backdropImgRef.current = null;
    invalidate();
    const picture = new Image();
    picture.onload = () => {
      picture.onload = picture.onerror = null;
      if (latestRef.current.backgroundUrl !== url) return;
      retainedBackdrop = { key, url, img: picture };
      backdropImgRef.current = picture;
      backdropBornAtRef.current = performance.now();
      invalidate();
    };
    // 解码失败不留任何残留：轨道保留网格和蒙版，不显示上一个难度的图。
    picture.onerror = () => {
      picture.onload = picture.onerror = null;
      if (latestRef.current.backgroundUrl !== url) return;
      retainedBackdrop = null;
      backdropImgRef.current = null;
      backdropBornAtRef.current = 0;
      invalidate();
    };
    picture.src = url;
    return () => release(picture);
  }, [props.backgroundUrl, props.backgroundKey, invalidate]);

  /* ------------------------------ 视频帧 ------------------------------ */

  useEffect(() => {
    const video = props.videoElement;
    videoTargetRef.current = null;
    invalidate();
    if (!video) return;
    const onSeeked = () => {
      videoTargetRef.current = null;
      invalidate();
    };
    video.addEventListener("loadeddata", invalidate);
    video.addEventListener("seeked", onSeeked);
    return () => {
      video.removeEventListener("loadeddata", invalidate);
      video.removeEventListener("seeked", onSeeked);
    };
  }, [props.videoElement, props.videoOffsetMs, invalidate]);

  /* ------------------------------ 皮肤素材加载 ------------------------------ */

  useEffect(() => {
    const skin = props.skin;
    if (!skin) {
      skinColumnsRef.current = [];
      skinStageArtRef.current = null;
      return;
    }
    const stageArt: StageRender = { left: null, right: null, bottom: null, hint: null };
    skinStageArtRef.current = stageArt;
    const columns: ColumnRender[] = skin.columns.map((column) => ({
      background: column.columnBackground,
      bodyStretch: column.bodyStretch,
      columnWidth: column.columnWidth,
      noteHeightScale: column.noteHeightScale,
      note: null,
      head: null,
      body: null,
      tail: null,
      key: null,
      keyDown: null,
    }));
    skinColumnsRef.current = columns;

    let disposed = false;
    const fetchImage = (url: string | null, install: (picture: HTMLImageElement) => void) => {
      if (!url) return;
      const picture = new Image();
      picture.src = url;
      picture.onload = () => {
        if (disposed) return;
        install(picture);
        invalidate();
      };
    };
    skin.columns.forEach((column, index) => {
      fetchImage(column.noteUrl, (picture) => { columns[index].note = picture; });
      fetchImage(column.holdHeadUrl, (picture) => { columns[index].head = picture; });
      fetchImage(column.holdBodyUrl, (picture) => { columns[index].body = picture; });
      fetchImage(column.holdTailUrl, (picture) => { columns[index].tail = picture; });
      fetchImage(column.keyUrl, (picture) => { columns[index].key = picture; });
      fetchImage(column.keyDownUrl, (picture) => { columns[index].keyDown = picture; });
    });
    const mountPiece = (
      piece: ManiaStagePiece | null,
      install: (rendered: StagePieceRender) => void,
    ) => {
      if (!piece) return;
      const frames: HTMLImageElement[] = [];
      piece.frames?.slice(1).forEach((url, offset) => {
        fetchImage(url, (picture) => { frames[offset + 1] = picture; });
      });
      fetchImage(piece.url, (picture) => {
        if (piece.frames) frames[0] = picture;
        install({ img: picture, scale: piece.scale, frames, fps: piece.fps });
      });
    };
    mountPiece(skin.stage.left, (piece) => { stageArt.left = piece; });
    mountPiece(skin.stage.right, (piece) => { stageArt.right = piece; });
    mountPiece(skin.stage.bottom, (piece) => { stageArt.bottom = piece; });
    mountPiece(skin.stage.hint, (piece) => { stageArt.hint = piece; });
    return () => {
      disposed = true;
    };
  }, [props.skin, invalidate]);

  /* ------------------------------ 缓动推进 ------------------------------ */

  const advanceMotion = useCallback(
    (at = performance.now()) => {
      const previous = lastStepAtRef.current || at;
      const elapsed = Math.max(0, (at - previous) / 1000);
      const dt = Math.min(0.08, elapsed);
      lastStepAtRef.current = at;
      let moving = false;

      const current = latestRef.current;
      const visualTarget =
        current.smoothScrolling === false
          ? current.getCurrentTime()
          : current.getVisualCurrentTime(at);
      if (Number.isFinite(visualTarget)) {
        if (frameClockRef.current !== visualTarget) {
          frameClockRef.current = visualTarget;
          moving = true;
        }
        if (current.smoothScrolling !== false && current.isVisualSeekActive(at)) {
          moving = true;
        }
      }

      const zoom = easeToward(
        easedZoomRef.current,
        current.playfieldScale || 1,
        SCROLL_SPEED_EASE,
        dt,
        SCALE_SNAP_EPSILON,
      );
      if (zoom.moved) moving = true;
      easedZoomRef.current = zoom.value;

      const warp = easeToward(
        warpMixRef.current,
        current.svPreview ? 1 : 0,
        SCROLL_SPEED_EASE,
        dt,
        SV_BLEND_SNAP_EPSILON,
      );
      if (warp.moved) moving = true;
      warpMixRef.current = warp.value;
      if (warpMixRef.current > 0) {
        warpAnchorRef.current = svPositionAt(
          buildWarp(),
          frameClockRef.current,
          warpMixRef.current,
        );
      }

      const drift = driftRef.current;
      const nextDrift = easeParallax(
        drift.x,
        drift.y,
        drift.goalX,
        drift.goalY,
        PARALLAX_EASE,
        dt,
        PARALLAX_SNAP_EPSILON,
      );
      if (nextDrift.moved) moving = true;
      drift.x = nextDrift.x;
      drift.y = nextDrift.y;

      // 右侧歌曲设置栏滑开时，轨道中心跟着缓过去。
      const insetTarget = current.rightInset ?? 0;
      const insetGap = insetTarget - sideInsetRef.current;
      if (Math.abs(insetGap) > 0.5) {
        sideInsetRef.current += insetGap * (1 - Math.exp(-14 * dt));
        moving = true;
      } else if (insetGap !== 0) {
        sideInsetRef.current = insetTarget;
        moving = true;
      }

      const speedTarget = current.view.scrollSpeed;
      if (!Number.isFinite(speedTarget)) return moving;
      const speed = easeToward(
        easedSpeedRef.current,
        speedTarget,
        SCROLL_SPEED_EASE,
        dt,
        SCROLL_SPEED_SNAP_EPSILON,
      );
      if (speed.moved) moving = true;
      easedSpeedRef.current = speed.value;
      return moving;
    },
    [buildWarp],
  );

  /* ------------------------------ 实时坐标读取 ------------------------------ */

  // 几何与时间换算都由 playfieldTransform 完成；这里只在被问的那一帧读最新引用。
  const lineInset = useCallback(() => hitLineInsetAt(boxRef.current.height), []);

  const pixelsPerMilli = useCallback(
    () => pixelsPerMsAt(boxRef.current.height, easedSpeedRef.current, lineInset()),
    [lineInset],
  );

  const lineY = useCallback(() => {
    const current = latestRef.current;
    return playheadYAt(
      boxRef.current.height,
      current.hitPosition,
      current.upscroll,
      lineInset(),
    );
  }, [lineInset]);

  const axisSign = useCallback(
    () => scrollDirection(latestRef.current.upscroll),
    [],
  );

  const readAxis = useCallback((): ScrollAxis => {
    const mix = warpMixRef.current;
    return {
      currentTime: shownClock(),
      playheadY: lineY(),
      direction: axisSign(),
      pixelsPerMs: pixelsPerMilli(),
      svBlend: mix,
      svAnchorPos: warpAnchorRef.current,
      svMap: mix > 0 ? buildWarp() : null,
    };
  }, [shownClock, lineY, pixelsPerMilli, axisSign, buildWarp]);

  const yForTime = useCallback(
    (time: number) => timeToScreenY(readAxis(), time),
    [readAxis],
  );

  const timeForY = useCallback(
    (y: number) => screenYToTime(readAxis(), y),
    [readAxis],
  );

  const boxRect = useCallback(
    (box: SelectionDragState): CanvasRect =>
      normalizeRect(
        box.startX,
        yForTime(box.startTime),
        box.currentX,
        yForTime(box.currentTime),
      ),
    [yForTime],
  );

  const laneLayout = useCallback(() => {
    const usable = Math.max(1, boxRef.current.width - sideInsetRef.current);
    return laneGeometryFor(
      usable,
      latestRef.current.keyCount,
      easedZoomRef.current || 1,
      !!latestRef.current.mobile,
    );
  }, []);

  const columnForX = useCallback(
    (x: number) => columnAtXFor(x, laneLayout(), latestRef.current.keyCount),
    [laneLayout],
  );

  const colourScheme = props.laneColourScheme ?? "default";
  const laneColourAt = useCallback(
    (column: number) =>
      defaultLaneColour(column, latestRef.current.keyCount, colourScheme),
    [colourScheme],
  );

  // 皮肤没有按拍分着色的设置——它靠自带图片上色；没图时用轨道色兜底。
  const noteTintAt = laneColourAt;

  /**
   * 长条尾精灵图超出逻辑末端的距离。皮肤有尾或身体图时尾巴会盖在身体上，不会外溢，
   * 返回 0（否则一张 1×1 的透明尾图会变成伸出去的隐形框）。只有编辑器自己画的尾帽才外溢。
   */
  const tailOverhang = useCallback((column: ColumnRender | undefined) => {
    if (column?.tail || column?.body) return 0;
    return NOTE_HEIGHT * (latestRef.current.noteHeightScale || 1);
  }, []);

  const noteBox = useCallback(
    (note: ManiaNote, laneWidth: number, originX: number): CanvasRect | null => {
      const { keyCount } = latestRef.current;
      if (note.column < 0 || note.column >= keyCount) return null;
      const left = originX + note.column * laneWidth;
      const column = skinColumnsRef.current[note.column];
      const ordinaryHeight = NOTE_HEIGHT * (latestRef.current.noteHeightScale || 1);
      const spriteHeight = (picture: HTMLImageElement | null | undefined) =>
        picture && picture.width > 0
          ? (laneWidth - 6) * (picture.height / picture.width) * (column?.noteHeightScale ?? 1)
          : ordinaryHeight;

      const up = latestRef.current.upscroll === true;
      if (note.endTime !== undefined && note.endTime > note.startTime) {
        const yHead = yForTime(note.startTime);
        const yTail = yForTime(note.endTime);
        const headHeight = spriteHeight(column?.head ?? column?.note);
        const tailHeight = tailOverhang(column);
        const top = up
          ? Math.min(yHead, yTail)
          : Math.min(yHead - headHeight, yTail - tailHeight, yTail);
        const bottom = up
          ? Math.max(yHead + headHeight, yTail + tailHeight, yTail)
          : Math.max(yHead, yTail);
        return {
          x: left + 3,
          y: top,
          w: laneWidth - 6,
          h: Math.max(headHeight, bottom - top),
        };
      }

      const y = yForTime(note.startTime);
      const height = spriteHeight(column?.note);
      return { x: left + 3, y: up ? y : y - height, w: laneWidth - 6, h: height };
    },
    [yForTime, tailOverhang],
  );

  /** 框选命中的锚点，对齐 osu!stable / lazer：普通音符取音符中心，长条取头部中心。 */
  const noteSelectionPoint = useCallback(
    (note: ManiaNote, laneWidth: number, originX: number) => {
      const bounds = noteBox(note, laneWidth, originX);
      if (!bounds) return null;
      const column = skinColumnsRef.current[note.column];
      const isHold =
        note.endTime !== undefined && note.endTime > note.startTime;
      const picture = isHold
        ? (column?.head ?? column?.note)
        : column?.note;
      const ordinaryHeight = NOTE_HEIGHT * (latestRef.current.noteHeightScale || 1);
      const headHeight =
        picture && picture.width > 0
          ? (laneWidth - 6) * (picture.height / picture.width) * (column?.noteHeightScale ?? 1)
          : ordinaryHeight;
      const yHead = yForTime(note.startTime);
      const up = latestRef.current.upscroll === true;
      return {
        x: bounds.x + bounds.w / 2,
        y: up ? yHead + headHeight / 2 : yHead - headHeight / 2,
      };
    },
    [noteBox, yForTime],
  );

  /* ------------------------------ 时间排序 / 波形叠加 ------------------------------ */

  const orderedNotes = useMemo(() => notesByTime(props.notes), [props.notes]);
  const orderedNotesRef = useRef(orderedNotes);
  orderedNotesRef.current = orderedNotes;

  const waveBuffer = props.waveformOverlay?.buffer ?? null;
  const [wavePeaks, setWavePeaks] = useState<Awaited<
    ReturnType<typeof computeWaveformOverlay>
  >>(null);
  useEffect(() => {
    setWavePeaks(null);
    if (!waveBuffer) return;
    let cancelled = false;
    void computeWaveformOverlay(
      waveBuffer.getChannelData(0),
      waveBuffer.sampleRate,
      { shouldCancel: () => cancelled },
    ).then((peaks) => {
      if (!cancelled) setWavePeaks(peaks);
    });
    return () => {
      cancelled = true;
    };
  }, [waveBuffer]);
  const wavePeaksRef = useRef(wavePeaks);
  wavePeaksRef.current = wavePeaks;

  /* ------------------------------ 整帧绘制 ------------------------------ */

  const paintFrame = useCallback(() => {
    const surface = surfaceRef.current;
    if (!surface) return;
    let brush = brushRef.current;
    if (!brush || brush.canvas !== surface) {
      // 每帧都会铺满不透明底色；用 alpha 上下文省掉一层整屏合成，WebKitGTK 上尤其明显。
      brush = surface.getContext("2d", { alpha: true });
      brushRef.current = brush;
    }
    const ctx = brush;
    if (!ctx) return;

    const { width, height, dpr } = boxRef.current;
    const pixelWidth = Math.floor(width * dpr);
    const pixelHeight = Math.floor(height * dpr);
    if (surface.width !== pixelWidth) surface.width = pixelWidth;
    if (surface.height !== pixelHeight) surface.height = pixelHeight;

    const live = latestRef.current;
    /* ---------- 视频帧同步 ---------- */
    const video = live.videoElement;
    let videoVisible = false;
    if (video && video.readyState >= 2 && video.videoWidth > 0) {
      // 谱面时间 = 音频时间 ÷ timeScale；需要反推到视频文件里的真实秒数。
      const scale = live.timeScale ?? 1;
      // 音符区可以平滑滑过显式跳转，但视频逐帧跟随每一个中间时间戳会变成 seek 风暴；
      // 视频直接跳去已认可的目的时间。
      const mapTime = live.getCurrentTime();
      const targetSeconds = ((mapTime - (live.videoOffsetMs ?? 0)) * scale) / 1000;
      // 音频实际倍率 = PP × timeScale（media 内部按这个播放）；视频跟随音频实际速度。
      const rate = Math.max(0.0625, Math.min(16, (live.playbackRate ?? 1) * scale));

      const inRange =
        targetSeconds >= 0 &&
        (!Number.isFinite(video.duration) || targetSeconds < video.duration);
      const syncTo = (tolerance: number) => {
        const queued = videoTargetRef.current;
        if (
          Math.abs(video.currentTime - targetSeconds) <= tolerance ||
          (queued !== null && Math.abs(queued - targetSeconds) <= tolerance)
        ) {
          return;
        }
        try {
          video.currentTime = targetSeconds;
          videoTargetRef.current = targetSeconds;
        } catch {
          // 还没 seekable，等下一次 loadeddata 之后自然再同步
        }
      };
      // Only the main canvas drives the shared decoder.
      if (live.backgroundStage?.part !== 1) {
        if (video.hidden === inRange) video.hidden = !inRange;
        if (live.isPlaying && inRange) {
          // Correct small drift without repeatedly discarding the decoder queue.
          const drift = targetSeconds - video.currentTime;
          const jumped = videoSeekRevision.current !== live.seekSignal?.revision;
          const correct = !jumped && !video.paused && Math.abs(drift) > 0.055 && Math.abs(drift) < 0.25;
          const adjusted = correct ? Math.max(0.0625, Math.min(16, rate * (drift > 0 ? 1.04 : 0.96))) : rate;
          if (Math.abs(video.playbackRate - adjusted) > 0.0001) video.playbackRate = adjusted;
          if (!video.seeking) {
            videoSeekRevision.current = live.seekSignal?.revision;
            syncTo(jumped ? 0.012 : video.paused ? 0.05 : 0.25);
          }
          if (video.paused) void video.play().catch(() => {});
        } else {
          if (!video.paused) video.pause();
          if (inRange) syncTo(0.012);
        }
      }
      videoVisible = inRange && !live.transparentBackground;
    }

    // DesignView already presents this video and storyboard directly.
    if (live.designVisible) return;
    const { notes, timingPoints, previewTime, view, keyCount, snapColours } = live;
    const { laneWidth, playfieldWidth, originX } = laneLayout();
    const judgeY = lineY();
    const up = live.upscroll === true;
    const boundsChannel = live.playfieldBoundsRef;
    if (boundsChannel) {
      boundsChannel.current = {
        left: originX,
        width: playfieldWidth,
        hitY: judgeY,
        height,
      };
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    // 必须清空：alpha 画布不清会保留上一帧。
    ctx.clearRect(0, 0, width, height);
    if (!live.transparentBackground && !videoVisible) {
      ctx.fillStyle = "#07080b";
      ctx.fillRect(0, 0, width, height);
    }
    /* 双栏视图下封面由外层统一画在两块画布之后，因此这里先给轨道一个不透明的底。
     * 普通模式也要轨道暗层，但它必须压在封面之后，见下面。 */
    if (live.transparentBackground) {
      ctx.fillStyle = "rgba(7,8,11,0.92)";
      ctx.fillRect(originX, 0, playfieldWidth, height);
    }

    const now = shownClock();
    const inKiai = kiaiAt(now, timingPoints);
    let beatPulse = 0;
    if (inKiai) {
      const beat = activeTimingAt(now, timingPoints);
      const span = beat ? beatLength(beat.bpm) * 2 : 0;
      if (span > 0) {
        const cycle = ((((now - beat.time) % span) + span) % span) / span;
        beatPulse = Math.pow(1 - cycle, 2);
      }
    }

    /* ---------- 背景图 / 视频与压暗层 ---------- */
    const backdrop = live.transparentBackground || videoVisible ? null : backdropImgRef.current;
    let backdropFade = 1;
    if (backdrop) {
      const waited = performance.now() - backdropBornAtRef.current - BACKDROP_HOLD_MS;
      const progress = backdropBornAtRef.current > 0
        ? Math.min(1, Math.max(0, waited / BACKDROP_FADE_MS))
        : 1;
      backdropFade = 1 - Math.pow(1 - progress, 3);
      ctx.globalAlpha = backdropFade;
      const drift = driftRef.current;
      // 图片要比可视区大出视差能移动的量，边缘才滑不进来；模糊还会把边缘往里吸，
      // 所以再加上两倍模糊半径，否则四角会透出底色。滤镜在压暗前清掉：只柔化图片，不软化遮罩。
      const blur = Math.max(0, live.backgroundBlur ?? 0);
      const bleed = Math.ceil(DRIFT_REACH_PX * parallaxScale()) + 1 + blur * 2;
      if (blur > 0) ctx.filter = "blur(" + blur + "px)";
      const stage = live.backgroundStage;
      if (stage) {
        // 双栏共享一张图：每块画布画自己负责的那一片，封面不重复。
        const share = Math.min(0.9, Math.max(0.1, stage.share));
        const total = width / (stage.part === 0 ? share : 1 - share);
        const offset = stage.part === 0 ? 0 : total * share;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, width, height);
        ctx.clip();
        drawCover(ctx, backdrop, -offset - bleed, -bleed, total + bleed * 2, height + bleed * 2);
        ctx.restore();
      } else {
        drawCover(
          ctx,
          backdrop,
          drift.x - bleed,
          drift.y - bleed,
          width + bleed * 2,
          height + bleed * 2,
        );
      }
      if (blur > 0) ctx.filter = "none";
    }
    const board = !live.transparentBackground && live.storyboard;
    if (board) {
      ctx.globalAlpha = 1;
      board.draw(ctx, live.getCurrentTime() * (live.timeScale ?? 1), width, height, live.backgroundStage);
    }
    if (backdrop || board || videoVisible) {
      const dim = Math.max(0, Math.min(1, (live.dimBackground ?? 100) / 100));
      // 压暗罩铺满整个可视区而不是只有轨道，轨道旁才不会比轨道上更亮。
      // 滑杆值说了算，不设最低压暗下限。只有编辑器里封面会跟着节拍脉动。
      const scrim = Math.max(0, Math.min(1, dim - beatPulse * 0.05)) * (board ? 1 : backdropFade);
      if (scrim > 0) {
        ctx.globalAlpha = scrim;
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, width, height);
      }
      ctx.globalAlpha = 1;
    }

    // 轨道可读性暗层，这次画在真能看到的位置：封面和全局压暗之后、网格音符与 KIAI 之前。
    // 只盖轨道矩形，两侧留白保留背景原本的亮度。
    if (!live.transparentBackground) {
      drawLaneMask(ctx, laneMaskRect(originX, playfieldWidth, height));
    }

    // 轨道外沿只描一根发丝线：压暗交给全局罩，轨道里的暗交给上面那层蒙版。
    ctx.strokeStyle = "rgba(255,255,255,0.10)";
    ctx.lineWidth = 1;
    ctx.strokeRect(originX + 0.5, 0.5, playfieldWidth - 1, height - 1);

    // osu! 给每列铺一块皮肤 ColourN 的实色（默认不透明黑），皮肤素材是对着它画的。
    // 这里用带透明度的底色而不是完全替代；否则素材自带的不透明黑边（长条身体尤其常见）
    // 会在背景上变成一块黑框。
    const skinColumns = skinColumnsRef.current;
    if (skinColumns.length) {
      ctx.globalAlpha = SKIN_BOX_ALPHA;
      for (let c = 0; c < keyCount; c++) {
        const colour = skinColumns[c]?.background;
        if (!colour) continue;
        ctx.fillStyle = colour;
        ctx.fillRect(originX + c * laneWidth, 0, laneWidth, height);
      }
      ctx.globalAlpha = 1;
    }

    // 舞台边框在所有音符区元素之后：左右栏通高，判定线提示居中在判定线上；
    // 底部遮罩要盖住音符，所以放到音符之后画。
    const stageArt = skinStageArtRef.current;
    const stageTime = shownClock();
    if (stageArt) {
      const judgeNow = lineY();
      const leftRail = stageFrame(stageArt.left, stageTime);
      const rightRail = stageFrame(stageArt.right, stageTime);
      const hint = stageFrame(stageArt.hint, stageTime);
      // osu! 只拉伸边框的高度（Scale = (1, DrawHeight / Height)），宽度保持自己的像素，
      // 所以它们按 ColumnWidth 的皮肤单位量，而不是按轨道。有的侧栏很宽：
      // 533 单位的侧栏配 108 单位的列，相当于五条轨道宽的装饰，osu! 就是这样。
      const unit = skinUnit(laneWidth, skinColumns[0]);
      const railWidth = (piece: StagePieceRender) =>
        Math.max(2, piece.img.width * piece.scale * unit);
      if (leftRail) {
        const w = railWidth(leftRail);
        ctx.drawImage(leftRail.img, originX - w, 0, w, height);
      }
      if (rightRail) {
        const w = railWidth(rightRail);
        ctx.drawImage(rightRail.img, originX + playfieldWidth, 0, w, height);
      }
      if (hint) {
        const h = playfieldWidth * (hint.img.height / hint.img.width);
        ctx.drawImage(hint.img, originX, judgeNow - h / 2, playfieldWidth, h);
      }
    }

    {
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.lineWidth = 1;
      for (let c = 0; c <= keyCount; c++) {
        const x = originX + c * laneWidth + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
    }

    const flash = live.laneFlash;
    if (flash && flash.column >= 0 && flash.column < keyCount) {
      const strength = laneFlashStrength(performance.now() - flash.at, reduceMotion());
      if (strength > 0) {
        const x = originX + flash.column * laneWidth;
        ctx.save();
        ctx.fillStyle = "#ffffff";
        ctx.globalAlpha = 0.36 * strength;
        ctx.fillRect(x, 0, laneWidth, height);
        ctx.globalAlpha = 0.9 * strength;
        ctx.fillRect(x, 0, 2, height);
        ctx.fillRect(x + laneWidth - 2, 0, 2, height);
        ctx.restore();
      }
    }

    /* ---------- 波形叠加 ---------- */
    const peaks = wavePeaksRef.current;
    if (peaks) {
      const half = playfieldWidth / 2;
      const centre = originX + half;
      const pad = 4;
      const bucketMapMs = peaks.bucketMs / (live.timeScale ?? 1);
      const stride = Math.max(1, Math.round(3 / (bucketMapMs * pixelsPerMilli())));
      const strideMs = bucketMapMs * stride;
      const timeA = timeForY(-pad);
      const timeB = timeForY(height + pad);
      const lo = Math.max(0, Math.floor(Math.min(timeA, timeB) / strideMs));
      const hi = Math.min(
        Math.ceil(peaks.peaks.length / stride),
        Math.ceil(Math.max(timeA, timeB) / strideMs),
      );
      if (hi > lo) {
        ctx.save();
        const ys: number[] = [];
        const widths: number[] = [];
        for (let i = lo; i <= hi; i++) {
          const from = i * stride;
          const to = Math.min(peaks.peaks.length, from + stride);
          let amp = 0;
          for (let j = from; j < to; j++) {
            if (peaks.peaks[j] > amp) amp = peaks.peaks[j];
          }
          ys.push(yForTime(i * strideMs));
          widths.push(amp * (half - 2));
        }
        ctx.beginPath();
        ctx.moveTo(centre + widths[0], ys[0]);
        for (let i = 1; i < ys.length; i++) ctx.lineTo(centre + widths[i], ys[i]);
        for (let i = ys.length - 1; i >= 0; i--) ctx.lineTo(centre - widths[i], ys[i]);
        ctx.closePath();
        // 透明 0% 时是 0.6 的实色；默认 75% 约 0.15。
        const clear =
          Math.max(0, Math.min(100, live.waveformTransparency ?? 75)) / 100;
        ctx.fillStyle = "rgba(125,211,252," + (0.6 * (1 - clear)).toFixed(3) + ")";
        ctx.fill();
        ctx.restore();
      }
    }

    /* ---------- 底纹层 ---------- */
    const frame: PlayfieldFrame = {
      width,
      height,
      originX,
      playfieldWidth,
      up,
      timeToY: yForTime,
      yToTime: timeForY,
    };
    const edgeTimeA = timeForY(0);
    const edgeTimeB = timeForY(height);
    const topTime = Math.max(edgeTimeA, edgeTimeB);
    const bottomTime = Math.min(edgeTimeA, edgeTimeB);
    // 近乎静止的 SV 区（0.01x）会把可视时间窗放大 100 倍；与其描几千条线，不如整帧跳过网格。
    const gridOverload =
      warpMixRef.current > 0.001 &&
      topTime - bottomTime > (4 * height) / pixelsPerMilli();
    if (!gridOverload && view.snapGrid) {
      drawSnapGrid(
        ctx,
        frame,
        gridLinesInRange(bottomTime, topTime, timingPoints, view.snapDivisor),
        view.snapDivisor,
      );
    }

    drawPlayfieldBounds(ctx, frame, t, {
      songEndMs: live.songEndMs,
      trimStartMs: live.trimStartMs,
      trimEndMs: live.trimEndMs,
    });

    if (live.showTimingLines !== false) {
      drawTimingMarkers(ctx, frame, t, {
        timingPoints,
        previewTime,
        bookmarks: live.bookmarks,
      });
    }

    /* ---------- 判定键与命中余辉 ---------- */
    const showKeys = keysVisibleRef.current;
    if (showKeys) {
      const glowOn = live.hitLight !== false;
      const currentTime = shownClock();
      const intensities = new Array<number>(keyCount).fill(0);
      {
        // 每个键的亮度：音符经过中为 1，越过判定线后线性衰减，最多再亮 90ms。
        const { list: sorted, maxDur } = orderedNotesRef.current;
        let i = firstNoteFrom(sorted, currentTime - maxDur - JUDGE_GLOW_MS);
        for (; i < sorted.length; i++) {
          const note = sorted[i];
          if (note.startTime > currentTime) break;
          const c = note.column;
          if (c < 0 || c >= keyCount) continue;
          const start = note.startTime;
          const end = note.endTime ?? note.startTime;
          let level: number;
          if (currentTime >= start && currentTime <= end) {
            level = 1;
          } else if (currentTime > end) {
            const past = currentTime - end;
            if (past > JUDGE_GLOW_MS) continue;
            level = 1 - past / JUDGE_GLOW_MS;
          } else {
            continue;
          }
          if (level > intensities[c]) intensities[c] = level;
        }
      }
      for (let c = 0; c < keyCount; c++) {
        const column = skinColumns[c];
        const intensity = intensities[c];
        const x = originX + c * laneWidth;
        const sprite = intensity > 0 ? column?.keyDown ?? column?.key : column?.key;
        if (sprite) {
          // 把音符的不透明显示盒交给判定键绘制：音符形素材（箭头、环）要贴合音符大小。
          const notePicture = column?.note ?? column?.head ?? null;
          let keyBox: { w: number; h: number } | null = null;
          if (notePicture && notePicture.width > 0) {
            const box = opaqueBounds(notePicture);
            const ratio = (laneWidth - 6) / notePicture.width;
            keyBox = {
              w: (box.right - box.left) * ratio,
              h: (box.bottom - box.top) * ratio * (column?.noteHeightScale ?? 1),
            };
          }
          drawReceptor(ctx, sprite, x, judgeY, laneWidth, up, keyBox);
        }
        if (intensity > 0 && glowOn) {
          drawReceptorGlow(ctx, x, judgeY, laneWidth, height, noteTintAt(c), intensity, up);
        }
      }
    }

    /* ---------- 音符 ---------- */
    const clipNotes = showKeys;
    const ordinaryHeight = NOTE_HEIGHT * (live.noteHeightScale || 1);
    const moveDrag = grabDragRef.current;
    const resizeDrag = holdDragRef.current?.resize ? holdDragRef.current : null;
    const pendingSwap = swapOfferRef.current;
    const blockedIds = swapBlockedIdsRef.current;
    const tailHandles: { x: number; yEnd: number; grabbed: boolean }[] = [];
    // 裁剪余量通过 timeForY 反推，保证哪怕 SV 在屏幕边缘把时间压得很紧，上下仍各留 256px。
    const cullA = timeForY(-256);
    const cullB = timeForY(height + 256);
    const cullLo = Math.min(cullA, cullB);
    const cullHi = Math.max(cullA, cullB);
    const vanishTime = Math.min(shownClock(), live.getCurrentTime());

    const renderNote = (original: ManiaNote) => {
      const isChosen = markedIdsRef.current.has(original.id);
      // 正在拖尾的长条按新长度画；选中的音符跟着移动手势走；待交换的按交换预览画。
      const note =
        pendingSwap?.preview.get(original.id) ??
        (resizeDrag?.replace?.id === original.id
          ? { ...original, endTime: resizeDrag.currentTime }
          : moveDrag && isChosen
            ? movedNoteRaw(original, moveDrag)
            : original);
      if (note.column < 0 || note.column >= keyCount) return;
      {
        const a = note.startTime;
        const b = note.endTime ?? note.startTime;
        const nMin = a < b ? a : b;
        const nMax = a < b ? b : a;
        if (nMax < cullLo || nMin > cullHi) return;
      }
      const isHold = note.endTime !== undefined && note.endTime > note.startTime;
      if (clipNotes) {
        const endAt = isHold ? note.endTime! : note.startTime;
        if (vanishTime > endAt) return;
      }
      ctx.globalAlpha = 1;
      const x = originX + note.column * laneWidth;
      // 按拍分染色只用于默认音符；皮肤图片自带颜色。
      const bySnap = snapColours;
      const column = bySnap ? undefined : skinColumns[note.column];
      // 音符身份在跨时间点边界时保持稳定（长条也一样）。
      const tint = bySnap
        ? noteSnapColour(noteSnapDivisor(note.startTime, timingPoints))
        : laneColourAt(note.column);

      if (isChosen) {
        const bounds = noteBox(note, laneWidth, originX);
        if (bounds) {
          const pad = 2.5;
          const rx = bounds.x - pad;
          const ry = bounds.y - pad;
          const rw = bounds.w + pad * 2;
          const rh = bounds.h + pad * 2;
          const radius = Math.min(8, Math.max(5, rw / 6));
          ctx.save();
          ctx.fillStyle = "rgba(255,214,102,0.12)";
          roundRect(ctx, rx, ry, rw, rh, radius);
          ctx.fill();
          ctx.shadowColor = "rgba(255,201,74,0.36)";
          ctx.shadowBlur = 7;
          ctx.strokeStyle = "rgba(255,201,74,0.32)";
          ctx.lineWidth = 3;
          roundRect(ctx, rx, ry, rw, rh, radius);
          ctx.stroke();
          ctx.shadowBlur = 0;
          ctx.strokeStyle = "rgba(255,231,163,0.92)";
          ctx.lineWidth = 1.25;
          roundRect(ctx, rx, ry, rw, rh, radius);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 待交换里会被移走的音符描蓝；挡住交换、换不动的描红。
      const swapStroke = pendingSwap?.displacedIds.has(original.id)
        ? "rgba(125,211,252,0.95)"
        : blockedIds?.has(original.id)
          ? "rgba(248,113,113,0.95)"
          : null;
      if (swapStroke) {
        const bounds = noteBox(note, laneWidth, originX);
        if (bounds) {
          const pad = 2.5;
          ctx.save();
          ctx.strokeStyle = swapStroke;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 3]);
          roundRect(
            ctx,
            bounds.x - pad,
            bounds.y - pad,
            bounds.w + pad * 2,
            bounds.h + pad * 2,
            Math.min(8, Math.max(5, (bounds.w + pad * 2) / 6)),
          );
          ctx.stroke();
          ctx.restore();
        }
      }

      if (note.endTime !== undefined && note.endTime > note.startTime) {
        const yStart = yForTime(note.startTime);
        const yEnd = yForTime(note.endTime);
        // 有判定键时，头部不让越过判定线；其余交给下面的裁剪。
        const pinned = clipNotes;
        const headY = pinned
          ? up
            ? Math.max(yStart, judgeY)
            : Math.min(yStart, judgeY)
          : yStart;
        const headPicture = column?.head ?? column?.note ?? null;
        const headHeight =
          headPicture && headPicture.width > 0
            ? (laneWidth - 6) *
              (headPicture.height / headPicture.width) *
              (column?.noteHeightScale ?? 1)
            : ordinaryHeight;
        const top = up ? headY + headHeight / 2 : Math.min(yEnd, headY);
        const bottom = up ? Math.max(yEnd, headY) : headY - headHeight / 2;
        if (bottom > top) {
          if (column?.body) {
            const span = Math.max(bottom - top, 1);
            ctx.save();
            // osu! 把身体纹理的顶端钉在尾巴、向头部长；上滚时整体上下翻转。
            if (up) {
              ctx.translate(0, top + bottom);
              ctx.scale(1, -1);
            }
            drawHoldBody(
              ctx,
              column.body,
              column.bodyStretch,
              x,
              top,
              laneWidth,
              span,
              columnUnits(column),
            );
            ctx.restore();
          } else {
            // 身体与头遵循同一规则：编辑器皮肤下保持中性色。
            const bodyWidth = (laneWidth - 8) * (live.longNoteBodyScale || 1);
            ctx.fillStyle = "rgba(154,160,173,0.68)";
            roundRect(
              ctx,
              x + laneWidth / 2 - bodyWidth / 2,
              top,
              bodyWidth,
              bottom - top,
              5,
            );
            ctx.fill();
          }
          // 尾帽放在身体远端：不论身体是图片还是默认条都要画。
          // 以前这只在默认身体分支里，于是自带 body 却没有 tail 的皮肤就没有尾帽。
          if (column?.tail) {
            // osu! 对尾巴的处理是反向的：它是头的镜像，锚在长条末端而不是倒着长回来。
            drawSprite(ctx, column.tail, x, yEnd, laneWidth, !up, column.noteHeightScale);
          } else if (!column?.body) {
            ctx.fillStyle = bySnap
              ? noteSnapColour(noteSnapDivisor(note.endTime, timingPoints))
              : "#9aa0ad";
            roundRect(
              ctx,
              x + 3,
              up ? yEnd : yEnd - ordinaryHeight,
              laneWidth - 6,
              ordinaryHeight,
              4,
            );
            ctx.fill();
          }
        }
        if (headPicture) {
          drawSprite(ctx, headPicture, x, headY, laneWidth, up, column?.noteHeightScale ?? 1);
        } else {
          ctx.fillStyle = tint;
          roundRect(
            ctx,
            x + 3,
            up ? headY : headY - ordinaryHeight,
            laneWidth - 6,
            ordinaryHeight,
            4,
          );
          ctx.fill();
          if (addonsModeRef.current) {
            drawHitsoundLetters(
              ctx,
              note.hitSound,
              x + laneWidth / 2,
              up ? headY + ordinaryHeight / 2 : headY - ordinaryHeight / 2,
            );
          }
        }
        // 标出长条真正的逻辑末端（不管皮肤尾巴长什么样或有没有）：
        // 悬停、选中或正在拉伸时都要画；统一放到全部音符之后，免得被下一个音符盖住。
        if (!live.readOnly) {
          const grabbed =
            resizeDrag?.replace?.id === original.id ||
            hoverEndIdRef.current === original.id;
          if (grabbed || isChosen) tailHandles.push({ x, yEnd, grabbed });
        }
      } else {
        const y = yForTime(note.startTime);
        if (column?.note) {
          drawSprite(ctx, column.note, x, y, laneWidth, up, column.noteHeightScale);
        } else {
          ctx.fillStyle = tint;
          roundRect(
            ctx,
            x + 3,
            up ? y : y - ordinaryHeight,
            laneWidth - 6,
            ordinaryHeight,
            4,
          );
          ctx.fill();
          if (addonsModeRef.current) {
            drawHitsoundLetters(
              ctx,
              note.hitSound,
              x + laneWidth / 2,
              up ? y + ordinaryHeight / 2 : y - ordinaryHeight / 2,
            );
          }
        }
      }
      ctx.globalAlpha = 1;
    };

    // 开启判定键时，只画判定线靠未来一侧的部分（音符落到线就算“消失”）。
    if (clipNotes) {
      ctx.save();
      ctx.beginPath();
      if (up) ctx.rect(originX, judgeY, playfieldWidth, height - judgeY);
      else ctx.rect(originX, 0, playfieldWidth, judgeY);
      ctx.clip();
    }
    if (moveDrag) {
      for (const original of notes) renderNote(original);
    } else {
      const { list: ordered, maxDur } = orderedNotesRef.current;
      let i = firstNoteFrom(ordered, cullLo - maxDur);
      for (; i < ordered.length; i++) {
        const note = ordered[i];
        if (note.startTime > cullHi) break;
        renderNote(note);
      }
    }
    for (const handle of tailHandles) {
      drawTailHandle(ctx, handle.x, handle.yEnd, laneWidth, handle.grabbed);
    }
    if (clipNotes) ctx.restore();

    // 拉伸会得到的结束时间，显示在舞台右侧。
    if (resizeDrag?.replace) {
      drawTailTimeLabel(
        ctx,
        originX + playfieldWidth + 8,
        yForTime(resizeDrag.currentTime),
        Math.round(resizeDrag.currentTime) + " ms",
      );
    }

    // 舞台底部压在音符上——osu! 就是靠它挡住音符最后一段飞行。必须放在音符之后。
    // 有判定键时音符本就停在判定线上；关掉判定键是看“已划过”的谱面，这时皮肤遮罩会挡住想看的内容。
    const stageBottom = showKeys
      ? stageFrame(skinStageArtRef.current?.bottom, stageTime)
      : null;
    if (stageBottom) {
      // 这一块不拉伸：按自身像素、以舞台中心居中，尺寸用列的单位（同列宽同一系数）。
      const factor =
        skinUnit(laneWidth, skinColumnsRef.current[0]) * stageBottom.scale;
      const w = stageBottom.img.width * factor;
      const h = stageBottom.img.height * factor;
      const bx = originX + (playfieldWidth - w) / 2;
      ctx.save();
      if (up) {
        ctx.translate(0, judgeY * 2);
        ctx.scale(1, -1);
        ctx.drawImage(stageBottom.img, bx, judgeY * 2 - (judgeY + h), w, h);
      } else {
        ctx.drawImage(stageBottom.img, bx, judgeY, w, h);
      }
      ctx.restore();
    }

    // 拖拽图案时，逐音符给出落点预览：绿色/主题色可放，红色会冲突或被跳过。
    const draft = dropDraftRef.current;
    if (draft && !live.readOnly) {
      ctx.save();
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      for (const note of draft.result.candidates) {
        const bounds = noteBox(note, laneWidth, originX);
        if (!bounds || bounds.y > height || bounds.y + bounds.h < 0) continue;
        const accepted = draft.acceptedIds.has(note.id);
        ctx.fillStyle = accepted ? accentRgbCss(0.3) : "rgba(248,113,113,0.3)";
        ctx.strokeStyle = accepted ? accentRgbCss() : "#f87171";
        ctx.fillRect(bounds.x, bounds.y, bounds.w, bounds.h);
        ctx.strokeRect(bounds.x, bounds.y, bounds.w, bounds.h);
      }
      ctx.restore();
    }

    // 正在拖出的长条预览。
    const placeDrag = holdDragRef.current;
    if (placeDrag && !placeDrag.resize && !placeDrag.noteOnly) {
      const x = originX + placeDrag.column * laneWidth;
      const startY = yForTime(placeDrag.startTime);
      const endY = yForTime(placeDrag.currentTime);
      const top = Math.min(startY, endY);
      const bottom = Math.max(startY, endY);
      const previewWidth = (laneWidth - 8) * (live.longNoteBodyScale || 1);
      ctx.fillStyle = "rgba(154,160,173,0.48)";
      roundRect(
        ctx,
        x + laneWidth / 2 - previewWidth / 2,
        top,
        previewWidth,
        Math.max(bottom - top, 2),
        5,
      );
      ctx.fill();
    }

    // 框选中的矩形（Shift 叠选同样实时显示选择框与已选中的音符）。
    const selecting = boxDragRef.current;
    if (selecting) {
      const rect = boxRect(selecting);
      const x0 = Math.max(BOX_MARGIN, rect.x);
      const y0 = Math.max(BOX_MARGIN, rect.y);
      const x1 = Math.min(width - BOX_MARGIN, rect.x + rect.w);
      const y1 = Math.min(height - BOX_MARGIN, rect.y + rect.h);
      const w = x1 - x0;
      const h = y1 - y0;
      if (w > 0 && h > 0) {
        ctx.fillStyle = "rgba(255,210,63,0.12)";
        ctx.fillRect(x0, y0, w, h);
        ctx.strokeStyle = "#ffd23f";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(x0 + 0.5, y0 + 0.5, w, h);
        ctx.setLineDash([]);
      }
    }

    // 判定线：整块音符区唯一的纯白实线，标出节拍落在哪里。
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(originX, judgeY + 0.5);
    ctx.lineTo(originX + playfieldWidth, judgeY + 0.5);
    ctx.stroke();

    if (inKiai && !live.zenMode) {
      const blink = 0.3 + 0.2 * (0.5 + 0.5 * Math.sin(performance.now() / 280));
      const alpha = Math.min(1, blink + beatPulse * 0.6);
      const x = originX + playfieldWidth + 10;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = "#e0505f";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.font = 12 + beatPulse * 6 + "px " + CANVAS_FONT_STACK;
      ctx.fillText("★", x, judgeY);
      ctx.font = "bold 13px " + CANVAS_FONT_STACK;
      ctx.fillText(t("editor.kiai"), x + 16, judgeY);
      ctx.font = 12 + beatPulse * 6 + "px " + CANVAS_FONT_STACK;
      ctx.fillText("★", x + 52, judgeY);
      ctx.restore();
    }

    // 带 ?fps 时左上角的帧率与绘制耗时。
    const meter = fpsMeterRef.current;
    if (meter.show) {
      const label =
        meter.fps.toFixed(0) +
        " fps · " +
        meter.drawMs.toFixed(2) +
        " ms draw · " +
        notes.length +
        " notes";
      ctx.font = "12px " + CANVAS_FONT_STACK;
      const labelWidth = ctx.measureText(label).width;
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      ctx.fillRect(6, 6, labelWidth + 12, 20);
      ctx.fillStyle = "#7CFC00";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(label, 12, 17);
    }

    ctx.restore();
  }, [
    laneColourAt,
    laneLayout,
    shownClock,
    noteTintAt,
    noteBox,
    lineY,
    pixelsPerMilli,
    boxRect,
    yForTime,
    timeForY,
  ]);

  /* ------------------------------ 动画帧循环 ------------------------------ */

  const stepBoxAutoscrollRef = useRef<(at: number) => boolean>(() => false);

  useEffect(() => {
    let frame = 0;
    let stopped = false;
    const busy = () => {
      const current = latestRef.current;
      if (current.isPlaying) return true;
      if (
        current.laneFlash &&
        performance.now() - current.laneFlash.at < LANE_FLASH_MS
      ) {
        return true;
      }
      const video = current.videoElement;
      if (video && !video.paused && video.readyState >= 2) return true;
      const born = backdropBornAtRef.current;
      return (
        born > 0 &&
        performance.now() - born < BACKDROP_HOLD_MS + BACKDROP_FADE_MS
      );
    };
    const schedule = () => {
      if (!stopped && !frame) frame = requestAnimationFrame(loop);
    };
    const loop = (at: number) => {
      frame = 0;
      const motionMoving = advanceMotion(at);
      const autoScrolling = stepBoxAutoscrollRef.current(at);
      const moving = motionMoving || autoScrolling;
      const meter = fpsMeterRef.current;
      const animated = busy();
      if (needsRepaintRef.current || moving || meter.show || animated) {
        needsRepaintRef.current = false;
        if (meter.show) {
          const startedAt = performance.now();
          paintFrame();
          meter.drawMs = performance.now() - startedAt;
          meter.frames++;
          if (startedAt - meter.windowStart >= 1000) {
            meter.fps = (meter.frames * 1000) / (startedAt - meter.windowStart);
            meter.frames = 0;
            meter.windowStart = startedAt;
          }
        } else {
          paintFrame();
        }
      }
      if (moving || meter.show || animated || needsRepaintRef.current) schedule();
    };
    wakeLoopRef.current = schedule;
    schedule();
    return () => {
      stopped = true;
      wakeLoopRef.current = () => {};
      cancelAnimationFrame(frame);
    };
  }, [paintFrame, advanceMotion]);

  useEffect(invalidate);

  /* ------------------------------ 尺寸观测 ------------------------------ */

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const measure = (entries?: ResizeObserverEntry[]) => {
      // 布局尺寸用游戏像素算，哪怕画布被 HUD 预览或弹窗过渡整体缩放。
      const rect = entries?.[0]?.contentRect;
      boxRef.current = {
        width: rect?.width ?? frame.clientWidth,
        height: rect?.height ?? frame.clientHeight,
        dpr: renderScale(),
      };
      invalidate();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    return () => observer.disconnect();
  }, [invalidate, ecoMode]);

  /* ------------------------------ 背景视差 ------------------------------ */

  // 指针在窗口任何地方移动（覆盖面板、菜单、弹窗上也算）都会牵动背景，像主菜单那样。
  // 监听挂在 window 上并最先听到，其他元素的 stopPropagation 也冻不住它；指针离开窗口时保持原位。
  useEffect(() => {
    if (reduceMotion()) return;
    const onMove = (event: PointerEvent) => {
      if (latestRef.current.storyboard && latestRef.current.isPlaying) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (w < 1 || h < 1) return;
      const reach = DRIFT_REACH_PX * parallaxScale();
      const clamp = (value: number) => Math.max(-reach, Math.min(reach, value));
      const drift = driftRef.current;
      const targetX = clamp((event.clientX / w - 0.5) * 2 * reach);
      const targetY = clamp((event.clientY / h - 0.5) * 2 * reach);
      if (targetX === drift.goalX && targetY === drift.goalY) return;
      drift.goalX = targetX;
      drift.goalY = targetY;
      invalidate();
    };
    window.addEventListener("pointermove", onMove, { passive: true, capture: true });
    return () => {
      window.removeEventListener("pointermove", onMove, { capture: true });
    };
  }, [invalidate]);

  /* ------------------------------ 命中测试与手势辅助 ------------------------------ */

  const pointFromEvent = (event: React.MouseEvent | React.PointerEvent) => {
    const surface = surfaceRef.current!;
    const rect = surface.getBoundingClientRect();
    return canvasPointFromClient(event.clientX, event.clientY, rect, boxRef.current);
  };

  /** E9：按列缓存音符分桶（notes/keyCount 变化才重建）；命中测试只扫目标列，不再每次鼠标移动全表扫描。 */
  const columnBucketsRef = useRef<{ notes: readonly ManiaNote[]; keyCount: number; buckets: ManiaNote[][] } | null>(null);
  const notesInColumn = (column: number): ManiaNote[] => {
    const { notes, keyCount } = latestRef.current;
    const cached = columnBucketsRef.current;
    if (cached && cached.notes === notes && cached.keyCount === keyCount) return cached.buckets[column] ?? [];
    const buckets: ManiaNote[][] = Array.from({ length: Math.max(1, keyCount) }, () => []);
    for (const note of notes) { if (note.column >= 0 && note.column < buckets.length) buckets[note.column].push(note); }
    columnBucketsRef.current = { notes, keyCount, buckets };
    return buckets[column] ?? [];
  };
  const noteUnder = (
    x: number,
    y: number,
    tolerance = 0,
    skipId?: string,
  ): ManiaNote | null => {
    const { keyCount } = latestRef.current;
    const hitColumn = columnForX(x);
    if (hitColumn < 0 || hitColumn >= keyCount) return null;
    const { laneWidth, originX } = laneLayout();
    let closest: ManiaNote | null = null;
    let closestGap = Infinity;
    const columnNotes = notesInColumn(hitColumn);
    for (let i = columnNotes.length - 1; i >= 0; i--) {
      const note = columnNotes[i];
      if (note.id === skipId) continue;
      const bounds = noteBox(note, laneWidth, originX);
      if (!bounds) continue;
      if (
        x < bounds.x ||
        x > bounds.x + bounds.w ||
        y < bounds.y - tolerance ||
        y > bounds.y + bounds.h + tolerance
      ) {
        continue;
      }
      const gap = Math.max(bounds.y - y, y - bounds.y - bounds.h, 0);
      if (gap === 0) return note;
      if (gap < closestGap) {
        closest = note;
        closestGap = gap;
      }
    }
    return closest;
  };

  // 长条远端：拖着改长度。判定区是逻辑末端周围几像素，加上无皮肤尾帽时自己画的帽子；
  // 不按皮肤尾图的大小算，最多伸进身体一半，剩下的长条本体仍然抓的是整根音符。
  const tailUnder = (x: number, y: number): ManiaNote | null => {
    const { keyCount } = latestRef.current;
    const hitColumn = columnForX(x);
    if (hitColumn < 0 || hitColumn >= keyCount) return null;
    const up = latestRef.current.upscroll === true;
    const touch = latestRef.current.mobile && fingerSessionRef.current;
    const reach = tailOverhang(skinColumnsRef.current[hitColumn]);
    const columnNotes = notesInColumn(hitColumn);
    for (let i = columnNotes.length - 1; i >= 0; i--) {
      const note = columnNotes[i];
      if (note.endTime === undefined || note.endTime <= note.startTime) {
        continue;
      }
      const yEnd = yForTime(note.endTime);
      const inward = Math.min(
        touch ? 18 : TAIL_GRAB_PX,
        Math.abs(yForTime(note.startTime) - yEnd) / 2,
      );
      const outward = reach + (touch ? 12 : TAIL_GRAB_PX / 2);
      const onEnd = up
        ? y >= yEnd - inward && y <= yEnd + outward
        : y <= yEnd + inward && y >= yEnd - outward;
      if (onEnd) return note;
    }
    return null;
  };

  // 指针下可按住的长条末端。正下方有音符时永远先给音符，
  // 免得相邻音符的末端把手抢走本来点给音符的点击。悬停和按下用同一判定，所见即所得。
  const endHandleUnder = (x: number, y: number): ManiaNote | null => {
    const tail = tailUnder(x, y);
    if (!tail || noteUnder(x, y, 0, tail.id)) return null;
    return tail;
  };

  /** 实时矩形框选：矩形包含音符的选择锚点就选入（普通拖动 base 空=替换；Shift 拖动 base 为原选区=叠选）。 */
  const applyBoxSelection = useCallback((box: SelectionDragState) => {
    const { notes } = latestRef.current;
    const { laneWidth, originX } = laneLayout();
    const rect = boxRect(box);
    const next = new Set(box.baseIds ?? []);
    for (const note of notes) {
      const point = noteSelectionPoint(note, laneWidth, originX);
      if (
        point &&
        point.x >= rect.x &&
        point.x <= rect.x + rect.w &&
        point.y >= rect.y &&
        point.y <= rect.y + rect.h
      ) {
        next.add(note.id);
      }
    }
    const current = markedIdsRef.current;
    if (next.size === current.size) {
      let same = true;
      for (const id of next) {
        if (!current.has(id)) { same = false; break; }
      }
      if (same) return;
    }
    chooseIds(next);
  }, [boxRect, chooseIds, laneLayout, noteSelectionPoint]);

  /**
   * 拖动框选贴边自动滚动（osu!stable 行为）：指针在上下边缘/画布外时按方向推进或回退卷动时间，
   * 同时把框的当前端换算成新画面下的时间并实时重选，扫过更长的谱面。
   */
  const stepBoxAutoscroll = useCallback(
    (at: number): boolean => {
      const box = boxDragRef.current;
      if (!box) {
        boxAutoLastAtRef.current = 0;
        boxAutoTargetRef.current = null;
        return false;
      }
      const rawY = box.rawY;
      const rawX = box.rawX ?? box.currentX;
      if (Math.hypot(rawX - box.startX, rawY - box.startY) <= 8) {
        boxAutoLastAtRef.current = 0;
        boxAutoTargetRef.current = null;
        return false;
      }
      const { height } = boxRef.current;
      if (height <= 1) return false;
      const edge = Math.min(BOX_AUTOSCROLL_EDGE, height * 0.25);
      let amount = 0;
      let timeSign = 0;
      const direction = axisSign();
      if (rawY < edge) {
        amount = Math.min(4, (edge - rawY) / edge);
        // 下滚时越晚越靠上，上滚时越晚越靠下。
        timeSign = direction > 0 ? 1 : -1;
      } else if (rawY > height - edge) {
        amount = Math.min(4, (rawY - (height - edge)) / edge);
        timeSign = direction > 0 ? -1 : 1;
      }
      if (amount <= 0) {
        boxAutoLastAtRef.current = 0;
        boxAutoTargetRef.current = null;
        return false;
      }
      const cy = Math.max(BOX_MARGIN, Math.min(height - BOX_MARGIN, rawY));
      box.currentY = cy;
      box.currentTime = timeForY(cy);
      box.applied = true;
      applyBoxSelection(box);

      const previous = boxAutoLastAtRef.current;
      boxAutoLastAtRef.current = at;
      const dt = Math.min(0.05, Math.max(0, (at - previous) / 1000));
      if (dt <= 0) return true;
      const { lo, hi } = playableRange(latestRef.current);
      const base =
        boxAutoTargetRef.current ??
        queuedSeekRef.current?.time ??
        latestRef.current.getCurrentTime();
      const ppm = Math.max(0.0001, pixelsPerMilli());
      let next = base + (timeSign * BOX_AUTOSCROLL_SPEED * amount * dt) / ppm;
      if (Number.isFinite(hi)) next = Math.min(hi, next);
      next = Math.max(lo, next);
      if (Math.abs(next - base) < 0.01) {
        boxAutoTargetRef.current = null;
        return false;
      }
      boxAutoTargetRef.current = next;
      requestSeek(next, "scrub");
      invalidate();
      return true;
    },
    [applyBoxSelection, axisSign, invalidate, pixelsPerMilli, requestSeek, timeForY],
  );
  stepBoxAutoscrollRef.current = stepBoxAutoscroll;

  /* ------------------------------ 鼠标手势 ------------------------------ */

  const handleDown = (event: React.MouseEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    captureFocus();
    swapBlockedIdsRef.current = null;
    // 点交换弹框之外只会关掉它。
    if (swapOfferRef.current) {
      publishSwap(null);
      return;
    }
    const { x, y } = pointFromEvent(event);
    boxAutoLastAtRef.current = 0;
    boxAutoTargetRef.current = null;
    if (
      props.readOnly &&
      !props.referenceSelectOnly &&
      !(event.shiftKey || shiftHeldRef.current || (props.mobile && props.touchMode === "select"))
    ) {
      return;
    }
    // Shift + 左键拖动：从任意位置（包括音符上）拉出选择框，范围内音符实时并入已有选区，不移动音符。
    // 普通左键仍保持原行为（音符上拖=移动，空白处拖=松手框选替换）。
    if (event.shiftKey || shiftHeldRef.current) {
      const baseIds = new Set(markedIdsRef.current);
      const hit = noteUnder(x, y, 4);
      if (hit) baseIds.add(hit.id);
      if (hit && !markedIdsRef.current.has(hit.id)) chooseIds(new Set(baseIds));
      boxDragRef.current = {
        additive: true,
        baseIds,
        startX: x,
        startY: y,
        startTime: timeForY(y),
        currentX: x,
        currentY: y,
        currentTime: timeForY(y),
        rawX: x,
        rawY: y,
      };
      return;
    }
    const hit = noteUnder(x, y, props.mobile && fingerSessionRef.current ? 14 : 4);
    const tail = event.ctrlKey || event.metaKey || props.readOnly ? null : endHandleUnder(x, y);

    // 抓到长条末端就是拉伸，两种模式都一样。
    if (tail) {
      const { laneWidth, originX } = laneLayout();
      const bounds = noteBox(tail, laneWidth, originX);
      const onArt = !!bounds && y >= bounds.y && y <= bounds.y + bounds.h;
      const { timingPoints, view } = latestRef.current;
      holdDragRef.current = {
        column: tail.column,
        startTime: tail.startTime,
        currentTime: tail.endTime ?? tail.startTime,
        replace: tail,
        resize: true,
        placeOnClick:
          activeToolRef.current !== "select" && !onArt
            ? snapTime(timeForY(y), timingPoints, effectiveSnapDivisor(view))
            : undefined,
      };
      hoverEndIdRef.current = tail.id;
      setEndHover(true);
      return;
    }

    // 参考谱只读选择：点选/加选但不开始拖动，更不会删除或写回参考谱。
    if (hit && props.readOnly) {
      const ids = new Set(event.ctrlKey || event.metaKey ? markedIdsRef.current : []);
      if (ids.has(hit.id)) ids.delete(hit.id);
      else ids.add(hit.id);
      chooseIds(ids);
      return;
    }

    // Ctrl/Cmd 点音符在任何工具下都切换选中，不用先切“选择”工具。
    if ((event.ctrlKey || event.metaKey) && hit) {
      event.preventDefault();
      const ids = new Set(markedIdsRef.current);
      if (ids.has(hit.id)) ids.delete(hit.id);
      else ids.add(hit.id);
      chooseIds(ids);
      return;
    }

    // 左键按在音符上：已选中的音符拖动=移动选区；未选中的音符拖动=实时矩形框选（不抓移）。
    // 单击未选中音符仍保持原来的加选效果；越过点击阈值后才切换成框选替换。
    if (hit) {
      const wasSelected = markedIdsRef.current.has(hit.id);
      if (!wasSelected) {
        const ids = new Set(markedIdsRef.current);
        ids.add(hit.id);
        chooseIds(ids);
        boxDragRef.current = {
          fromHit: true,
          baseIds: new Set([hit.id]),
          startX: x,
          startY: y,
          startTime: timeForY(y),
          currentX: x,
          currentY: y,
          currentTime: timeForY(y),
          rawX: x,
        rawY: y,
        };
        return;
      }
      const origin = latestRef.current.notes
        .filter((note) => markedIdsRef.current.has(note.id))
        .map((note) => ({
          id: note.id,
          column: note.column,
          startTime: note.startTime,
          endTime: note.endTime,
          ...hitsoundOf(note),
        }));
      grabDragRef.current = {
        startX: x,
        startY: y,
        colDelta: 0,
        timeDelta: 0,
        moved: false,
        timeMoved: false,
        origin,
        hitId: hit.id,
        wasSelected,
      };
      return;
    }

    // 左键空白处起手是框选；只有没移动的单击才在松手时落音符/长条。
    // 框选可以从画布任意位置开始，落音符才必须落在轨道上。
    holdDragRef.current = null;
    boxDragRef.current = {
      baseIds: new Set(),
      startX: x,
      startY: y,
      startTime: timeForY(y),
      currentX: x,
      currentY: y,
      currentTime: timeForY(y),
      rawX: x,
        rawY: y,
    };
  };

  // 按当前选中的击打音与采样组新建一个普通音符。
  const makeNote = (column: number, startTime: number): ManiaNote => {
    const note: ManiaNote = { id: uid("n"), column, startTime };
    if (latestRef.current.currentHitSound) {
      note.hitSound = latestRef.current.currentHitSound;
    }
    if (latestRef.current.currentSampleSet) {
      note.sampleSet = latestRef.current.currentSampleSet;
    }
    return note;
  };

  /** 把新建音符放进谱面：同一时刻同列已有一个音符时沿用它的 id 原位替换，
   *  避免新 id 与被取代的音符叠在一起（普通音符与长条共用这一条出口）。 */
  const placeNewNote = (note: ManiaNote): void => {
    const placement = placementFor(note, latestRef.current.notes);
    if (placement.kind === "blocked") return;
    latestRef.current.onPlaceNote(
      placement.kind === "replace" ? { ...note, id: placement.replaced.id } : note,
    );
  };

  const handleMove = (event: React.MouseEvent) => {
    const { x, y } = pointFromEvent(event);
    pointerPosRef.current = { x, y, inside: true };
    const box = boxDragRef.current;
    if (box) {
      const { width, height } = boxRef.current;
      const cx = Math.max(BOX_MARGIN, Math.min(x, width - BOX_MARGIN));
      const cy = Math.max(BOX_MARGIN, Math.min(y, height - BOX_MARGIN));
      box.currentX = cx;
      box.currentY = cy;
      box.rawX = x;
      box.rawY = y;
      box.currentTime = timeForY(cy);
      if (box.additive) {
        applyBoxSelection(box);
        box.applied = true;
      } else if (box.applied || Math.hypot(x - box.startX, y - box.startY) > 8) {
        box.applied = true;
        applyBoxSelection(box);
      }
      invalidate();
      return;
    }

    const grab = grabDragRef.current;
    if (grab) {
      const { keyCount } = latestRef.current;
      const { laneWidth } = laneLayout();
      const rawDelta = timeForY(y) - timeForY(grab.startY);
      if (grab.timeMoved || Math.abs(y - grab.startY) > 3) {
        grab.timeMoved = true;
        grab.timeDelta = rawDelta;
      } else {
        grab.timeDelta = 0;
      }

      let colDelta = Math.round((x - grab.startX) / laneWidth);
      const cols = grab.origin.map((origin) => origin.column);
      const minCol = Math.min(...cols);
      const maxCol = Math.max(...cols);
      if (minCol + colDelta < 0) colDelta = -minCol;
      if (maxCol + colDelta > keyCount - 1) colDelta = keyCount - 1 - maxCol;
      grab.colDelta = colDelta;

      if (Math.abs(x - grab.startX) > 3 || Math.abs(y - grab.startY) > 3) {
        grab.moved = true;
      }
      invalidate();
      return;
    }

    const hold = holdDragRef.current;
    if (hold) {
      const { timingPoints, view } = latestRef.current;
      const { lo, hi } = playableRange(latestRef.current);
      const snapped = snapTime(timeForY(y), timingPoints, effectiveSnapDivisor(view));
      hold.currentTime = Math.min(Math.max(snapped, lo), hi);
      if (hold.resize) {
        // 缩短时不能吸过头部，长条得一直是长条。
        const shortest = stepToSnap(hold.startTime, timingPoints, effectiveSnapDivisor(view), 1);
        hold.currentTime = Math.max(hold.currentTime, shortest);
      }
      invalidate();
      return;
    }
    const hoveredEnd = latestRef.current.readOnly ? null : endHandleUnder(x, y);
    if (hoverEndIdRef.current !== (hoveredEnd?.id ?? null)) {
      hoverEndIdRef.current = hoveredEnd?.id ?? null;
      setEndHover(!!hoveredEnd);
      invalidate();
    }
  };

  const handleUp = (event: React.MouseEvent) => {
    if (event.button !== 0) return;

    const grab = grabDragRef.current;
    if (grab) {
      grabDragRef.current = null;
      const outcome = moveDragOutcome(grab);
      if (outcome.kind === "click") {
        // 点了已选中的音符：取消它；新音符在按下时已经加进选区。
        if (outcome.toggleHitId) {
          const ids = new Set(markedIdsRef.current);
          ids.delete(outcome.toggleHitId);
          chooseIds(ids);
        }
        return;
      }
      if (outcome.kind === "commit") {
        const { timingPoints, view } = latestRef.current;
        const snapTiming = { timingPoints, snapDivisor: effectiveSnapDivisor(view) };
        const updated = grab.origin.map((origin) => movedNoteSnapped(origin, outcome, snapTiming));
        const escapes = updated.some((note, index) => {
          const before = grab.origin[index];
          return (
            !withinSong(note.startTime, note.endTime ?? note.startTime) &&
            withinSong(before.startTime, before.endTime ?? before.startTime)
          );
        });
        const byId = new Map(updated.map((note) => [note.id, note]));
        const { notes } = latestRef.current;
        const nextNotes = notes.map((note) => byId.get(note.id) ?? note);
        if (!escapes && !hasNoteCollisions(nextNotes)) {
          latestRef.current.onMoveNotes(updated);
        } else if (!escapes) {
          // 横向落到了别的音符上：发起交换确认，把挡路的一组送回拖前来的轨道。
          const swap = laneSwapFor(notes, updated, grab.colDelta);
          if (swap?.kind === "swap") {
            const { x, y } = pointFromEvent(event);
            publishSwap({
              base: notes,
              moved: updated,
              displaced: swap.displaced,
              preview: new Map(
                [...updated, ...swap.displaced].map((note) => [note.id, note]),
              ),
              displacedIds: new Set(swap.displaced.map((note) => note.id)),
              x,
              y,
            });
          } else if (swap?.kind === "blocked") {
            blinkBlockedNotes(swap.stuck);
            setToastText(t("editor.swapBlocked"));
          }
        }
      }
      return;
    }

    const box = boxDragRef.current;
    if (box) {
      boxDragRef.current = null;
      boxAutoscrollRef.current = null;
      boxAutoLastAtRef.current = 0;
      const { x: upX, y: upY } = pointFromEvent(event);
      const travelled = Math.hypot(upX - box.startX, upY - box.startY);
      if (box.additive || box.applied || box.fromHit || travelled > 8) {
        if (box.additive || box.applied || travelled > 8) {
          // 浏览器可能把最后一次 move 合并进松开事件：松手位置也更新进最终矩形再结算。
          const { width, height } = boxRef.current;
          const cx = Math.max(BOX_MARGIN, Math.min(upX, width - BOX_MARGIN));
          const cy = Math.max(BOX_MARGIN, Math.min(upY, height - BOX_MARGIN));
          box.currentX = cx;
          box.currentY = cy;
          box.rawX = upX;
          box.rawY = upY;
          box.currentTime = timeForY(cy);
          applyBoxSelection(box);
        }
        // 未选中音符上的单击保留按下时的加选；Shift 单击/拖动与普通拖动都直接结束，不再落音符。
        return;
      }
      // 参考谱空白处单击只清空选区，不落音符/长条。
      if (props.readOnly) { chooseIds(new Set()); return; }
      // 空白处单击：在轨道内就落一个音符/长条，轨道外就清空选择。
      const col = columnForX(box.startX);
      if (col < 0) {
        chooseIds(new Set());
      } else {
        const { timingPoints, view } = latestRef.current;
        const time = snapTime(timeForY(box.startY), timingPoints, effectiveSnapDivisor(view));
        if (withinSong(time)) {
          holdDragRef.current = {
            column: col,
            startTime: time,
            currentTime: time,
            noteOnly: activeToolRef.current === "note" || undefined,
          };
        }
      }
    }

    const hold = holdDragRef.current;
    holdDragRef.current = null;
    if (!hold) return;

    if (hold.resize && hold.replace) {
      const original = hold.replace;
      if (hold.currentTime === original.endTime) {
        // 点下去没拖（落在刚过末端一点的地方）：按单击新建音符处理，与在更外侧点一下一致。
        const time = hold.placeOnClick;
        if (time === undefined || !withinSong(time)) return;
        placeNewNote(makeNote(hold.column, time));
        return;
      }
      const resized: ManiaNote = { ...original, endTime: hold.currentTime };
      const escapes =
        !withinSong(resized.startTime, hold.currentTime) &&
        withinSong(original.startTime, original.endTime);
      const others = latestRef.current.notes.filter((note) => note.id !== original.id);
      if (escapes || !withoutNoteCollisions([resized], others).length) return;
      latestRef.current.onMoveNotes([resized]);
      return;
    }

    // 长条工具下单点不拖：给一个吸附步长的默认长度，省掉“拖出长度”这一步。
    if (
      !hold.replace &&
      !hold.noteOnly &&
      hold.startTime === hold.currentTime &&
      activeToolRef.current === "hold"
    ) {
      const { timingPoints, view } = latestRef.current;
      const longer = stepToSnap(hold.startTime, timingPoints, effectiveSnapDivisor(view), 1);
      if (longer > hold.startTime) hold.currentTime = longer;
    }

    if (hold.noteOnly) {
      // 只进空位：同一时刻已有音符开始、或长条正穿过这里的，都保持原样。
      const note = makeNote(hold.column, hold.currentTime);
      if (!withinSong(note.startTime)) return;
      if (placementFor(note, latestRef.current.notes).kind !== "add") return;
      props.onPlaceNote(note);
      return;
    }

    const start = Math.min(hold.startTime, hold.currentTime);
    const end = Math.max(hold.startTime, hold.currentTime);
    const id = hold.replace?.id ?? uid("n");
    const carried: Partial<ManiaNote> = hold.replace ? hitsoundOf(hold.replace) : {};
    if (!hold.replace && latestRef.current.currentHitSound) {
      carried.hitSound = latestRef.current.currentHitSound;
    }
    if (!hold.replace && latestRef.current.currentSampleSet) {
      carried.sampleSet = latestRef.current.currentSampleSet;
    }

    const note: ManiaNote =
      end - start <= 0
        ? { id, column: hold.column, startTime: start, ...carried }
        : { id, column: hold.column, startTime: start, endTime: end, ...carried };
    if (!withinSong(start, end)) return;
    if (hold.replace) {
      const others = latestRef.current.notes.filter(
        (candidate) => candidate.id !== hold.replace?.id,
      );
      if (!withoutNoteCollisions([note], others).length) return;
      latestRef.current.onMoveNotes([note]);
      return;
    }
    // 新音符可以取代同一时刻开始的那个音符（沿用被取代音符的 id 原位替换）。
    placeNewNote(note);
  };

  const handleLeave = () => {
    pointerPosRef.current.inside = false;
    setEndHover(false);
    hoverEndIdRef.current = null;
    // 已捕获指针的手势不会因真正离开画布而中断（pointerleave 在捕获期间被抑制）；这里只清理未捕获的残留。
    if (!gestureCapturedRef.current) {
      holdDragRef.current = null;
      grabDragRef.current = null;
    }
    if (!boxCapturedRef.current) {
      boxDragRef.current = null;
      boxAutoscrollRef.current = null;
    }
  };

  const handleContextMenu = (event: React.MouseEvent) => {
    if (event.target !== surfaceRef.current) return;
    event.preventDefault();
    // 右键先取消左键正在进行的放置/拖动，再谈删除。
    if (holdDragRef.current || grabDragRef.current || boxDragRef.current) {
      holdDragRef.current = null;
      grabDragRef.current = null;
      boxDragRef.current = null;
      boxAutoscrollRef.current = null;
      hoverEndIdRef.current = null;
      // 右键取消也要复位捕获标记，否则会残留到下一次 pointerup 才清。
      gestureCapturedRef.current = false;
      boxCapturedRef.current = false;
      setEndHover(false);
      invalidate();
      return;
    }
    if (props.readOnly) return;
    const { x, y } = pointFromEvent(event);
    const note = noteUnder(x, y);
    if (!note) return;
    if (markedIdsRef.current.has(note.id)) removeMarked();
    else latestRef.current.onDeleteNote(note.id);
  };

  /* ------------------------------ 触摸手势 ------------------------------ */

  const meanPointerY = (contacts: Map<number, { x: number; y: number }>) => {
    let total = 0;
    for (const contact of contacts.values()) total += contact.y;
    return contacts.size ? total / contacts.size : 0;
  };

  const pointerSpan = (contacts: Map<number, { x: number; y: number }>) => {
    const [first, second] = [...contacts.values()];
    return first && second ? Math.hypot(first.x - second.x, first.y - second.y) : 0;
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    invalidate();
    if (event.pointerType === "mouse") {
      handleDown(event);
      if (boxDragRef.current || holdDragRef.current || grabDragRef.current) {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
          gestureCapturedRef.current = true;
          boxCapturedRef.current = boxDragRef.current !== null;
        } catch {
        }
      }
      return;
    }
    // 一根手指在落下的轨道上“演奏”；手机和在桌面布局里用平板都一样——不一定有键盘。
    event.preventDefault();
    const contacts = contactsRef.current;
    contacts.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
    }
    if (contacts.size >= 2) {
      fingerSessionRef.current = true;
      tapRef.current = null;
      holdDragRef.current = null;
      grabDragRef.current = null;
      boxDragRef.current = null;
      panRef.current = {
        time: latestRef.current.getCurrentTime(),
        lastMidY: meanPointerY(contacts),
        distance: pointerSpan(contacts),
        speed: latestRef.current.view.scrollSpeed,
      };
      return;
    }
    if (props.mobile) {
      fingerSessionRef.current = true;
      tapRef.current = { x: event.clientX, y: event.clientY };
      if (props.touchMode === "move" || !props.touchMode) {
        panRef.current = { time: latestRef.current.getCurrentTime(), lastMidY: event.clientY };
        return;
      }
      const { x, y } = pointFromEvent(event);
      const hit = noteUnder(x, y, 14);
      if (props.touchMode === "erase") {
        if (hit && !props.readOnly) tapRef.current.erase = hit.id;
        return;
      }
      activeToolRef.current = props.touchMode === "select" ? "select" : "hold";
      if (props.touchMode === "select" && hit) {
        const ids = new Set(markedIdsRef.current);
        if (ids.has(hit.id)) tapRef.current.toggle = hit.id;
        else {
          ids.add(hit.id);
          chooseIds(ids);
        }
      }
    }
    handleDown(event);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    // Playback already repaints every frame. Skip passive LN hit tests only.
    if (suppressTailHover && event.pointerType === "mouse" && !event.buttons &&
        !boxDragRef.current && !grabDragRef.current && !holdDragRef.current) return;
    if (event.pointerType === "mouse") {
      // E9：鼠标移动不再无条件重绘；只有拖动预览或 hover 目标变化才 invalidate（见 handleMove）。
      handleMove(event);
      return;
    }
    invalidate();
    const contacts = contactsRef.current;
    if (contacts.has(event.pointerId)) {
      contacts.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    const pan = panRef.current;
    if (pan && contacts.size > 0) {
      if (props.mobile && contacts.size >= 2 && pan.distance && pan.speed) {
        const speed = Math.round(
          Math.max(
            MIN_SCROLL_SPEED,
            Math.min(
              MAX_SCROLL_SPEED,
              (pan.speed * pointerSpan(contacts)) / pan.distance,
            ),
          ),
        );
        if (speed !== latestRef.current.view.scrollSpeed) {
          latestRef.current.onView({ ...latestRef.current.view, scrollSpeed: speed });
        }
      }
      const midY = meanPointerY(contacts);
      const dy = midY - pan.lastMidY;
      pan.lastMidY = midY;
      // 有意只用时间域（忽略 SV 扭曲），双指滚动的速度才稳定。
      const msPerPx = -axisSign() / pixelsPerMilli();
      pan.time = Math.max(0, pan.time - msPerPx * dy);
      requestSeek(pan.time, "scrub");
      return;
    }
    if (
      props.mobile &&
      (props.touchMode === "erase" ||
        (tapRef.current &&
          Math.hypot(event.clientX - tapRef.current.x, event.clientY - tapRef.current.y) < 8))
    ) {
      return;
    }
    handleMove(event);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    invalidate();
    if (event.pointerType === "mouse") {
      if (gestureCapturedRef.current) {
        gestureCapturedRef.current = false;
        boxCapturedRef.current = false;
        try {
          event.currentTarget.releasePointerCapture(event.pointerId);
        } catch {
        }
      }
      handleUp(event);
      return;
    }
    const contacts = contactsRef.current;
    contacts.delete(event.pointerId);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
    }
    if (panRef.current) {
      if (contacts.size === 0) {
        deliverQueuedSeek();
        panRef.current = null;
        fingerSessionRef.current = false;
      } else {
        panRef.current.lastMidY = meanPointerY(contacts);
        panRef.current.distance = contacts.size >= 2 ? pointerSpan(contacts) : undefined;
        panRef.current.speed = latestRef.current.view.scrollSpeed;
      }
      return;
    }
    if (props.mobile && tapRef.current) {
      const tap = tapRef.current;
      // 浏览器可能把最后一次 move 合并掉：松手位置也要算，快速一拖仍能拉出长条或移动选区。
      if (Math.hypot(event.clientX - tap.x, event.clientY - tap.y) >= 8) handleMove(event);
      tapRef.current = null;
      if (Math.hypot(event.clientX - tap.x, event.clientY - tap.y) < 8) {
        if (tap.erase && !props.readOnly) latestRef.current.onDeleteNote(tap.erase);
        if (tap.toggle) {
          const ids = new Set(markedIdsRef.current);
          ids.delete(tap.toggle);
          chooseIds(ids);
        }
      }
      if (props.touchMode === "erase") {
        fingerSessionRef.current = false;
        return;
      }
    }
    fingerSessionRef.current = false;
    handleUp(event);
  };

  const handlePointerCancel = (event: React.PointerEvent<HTMLCanvasElement>) => {
    invalidate();
    if (pointerCancelAction(event.pointerType) === "end-gesture") {
      gestureCapturedRef.current = false;
      boxCapturedRef.current = false;
      boxDragRef.current = null;
      boxAutoscrollRef.current = null;
      boxAutoLastAtRef.current = 0;
      boxAutoTargetRef.current = null;
      holdDragRef.current = null;
      grabDragRef.current = null;
      hoverEndIdRef.current = null;
      setEndHover(false);
      return;
    }
    contactsRef.current.delete(event.pointerId);
    if (panRef.current) deliverQueuedSeek();
    panRef.current = null;
    tapRef.current = null;
    fingerSessionRef.current = false;
    holdDragRef.current = null;
    grabDragRef.current = null;
    boxDragRef.current = null;
    if (contactsRef.current.size === 0) handleLeave();
  };

  const handlePointerLeave = (event: React.PointerEvent<HTMLCanvasElement>) => {
    invalidate();
    if (event.pointerType === "mouse") handleLeave();
  };

  const handleWheel = (event: React.WheelEvent<HTMLCanvasElement>) => {
    if (event.altKey) {
      event.preventDefault();
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const { view } = latestRef.current;
      const exact = (SNAP_SLIDER_STOPS as readonly number[]).indexOf(view.snapDivisor);
      const base = exact >= 0 ? exact : Math.max(0, Math.min(SNAP_SLIDER_STOPS.length - 1, nearestSliderIndex(view.snapDivisor) - 1));
      const direction = event.deltaY > 0 ? -1 : 1;
      const nextIndex = Math.min(
        SNAP_SLIDER_STOPS.length - 1,
        Math.max(0, base + direction),
      );
      const next = SNAP_SLIDER_STOPS[nextIndex];
      if (next !== view.snapDivisor || !view.snapGrid) {
        latestRef.current.onView({ ...view, snapDivisor: next, snapGrid: true });
      }
      return;
    }

    if (!event.deltaY) return;
    const { timingPoints, view } = latestRef.current;
    const at = queuedSeekRef.current?.time ?? latestRef.current.getCurrentTime();
    const direction: 1 | -1 = event.deltaY < 0 ? -1 : 1;
    const snapDivisor = effectiveSnapDivisor(view);
    const target = stepToSnap(at, timingPoints, snapDivisor, direction);
    requestSeek(target, "smooth");
  };

  /* ------------------------------ 剪贴板拖放 ------------------------------ */

  const beginClipDrag = (event: React.DragEvent<HTMLElement>, clip: Clip) => {
    if (latestRef.current.readOnly || !clip.notes.length) {
      event.preventDefault();
      return;
    }
    if (!positionPatternForDrop(clip.notes, 0, latestRef.current.keyCount)) {
      event.preventDefault();
      setToastText(t("editor.patternTooWide"));
      return;
    }
    event.stopPropagation();
    event.dataTransfer.setData(NOTE_CLIP_DRAG_TYPE, clip.id);
    event.dataTransfer.effectAllowed = "copy";
    // 音符区自己画落点预览，跳过浏览器的默认半透明截图。
    if (EMPTY_DRAG_PICTURE) event.dataTransfer.setDragImage(EMPTY_DRAG_PICTURE, 0, 0);
    draggingClipRef.current = clip;
    dropDraftRef.current = null;
    holdDragRef.current = null;
    grabDragRef.current = null;
    boxDragRef.current = null;
    pointerPosRef.current.inside = false;
    setToastText(t("editor.dropHint"));
    invalidate();
  };

  const draftDrop = (x: number, y: number): ClipDropPreview | null => {
    const clip = draggingClipRef.current;
    const current = latestRef.current;
    const column = columnForX(x);
    if (!clip || current.readOnly || column < 0 || y < 0 || y > boxRef.current.height) {
      return null;
    }
    const snapDivisor = effectiveSnapDivisor(current.view);
    const base = snapTime(timeForY(y), current.timingPoints, snapDivisor);
    const { lo, hi } = playableRange(current);
    const cached = dropDraftRef.current;
    // 只有影响落点的东西都没变时才复用上一份草稿。
    if (
      cached &&
      cached.clip === clip &&
      cached.column === column &&
      cached.base === base &&
      cached.notes === current.notes &&
      cached.timingPoints === current.timingPoints &&
      cached.keyCount === current.keyCount &&
      cached.snapDivisor === snapDivisor &&
      cached.lo === lo &&
      cached.hi === hi
    ) {
      return cached;
    }
    const pattern = positionPatternForDrop(clip.notes, column, current.keyCount);
    if (!pattern) return null;
    const result = prepareNotePaste(
      pattern,
      base,
      current.keyCount,
      current.timingPoints,
      snapDivisor,
      current.notes,
      { lo, hi },
    );
    return {
      clip,
      column,
      base,
      notes: current.notes,
      timingPoints: current.timingPoints,
      keyCount: current.keyCount,
      snapDivisor,
      lo,
      hi,
      result,
      acceptedIds: new Set(result.notes.map((note) => note.id)),
    };
  };

  const handleClipDragOver = (event: React.DragEvent<HTMLCanvasElement>) => {
    if (!event.dataTransfer.types.includes(NOTE_CLIP_DRAG_TYPE)) return;
    event.preventDefault();
    event.stopPropagation();
    const { x, y } = pointFromEvent(event);
    const preview = draftDrop(x, y);
    event.dataTransfer.dropEffect = preview?.result.notes.length ? "copy" : "none";
    if (preview !== dropDraftRef.current) {
      dropDraftRef.current = preview;
      invalidate();
    }
  };

  const handleClipDragLeave = (event: React.DragEvent<HTMLCanvasElement>) => {
    if (!event.dataTransfer.types.includes(NOTE_CLIP_DRAG_TYPE)) return;
    event.stopPropagation();
    dropDraftRef.current = null;
    invalidate();
  };

  const handleClipDrop = (event: React.DragEvent<HTMLCanvasElement>) => {
    if (!event.dataTransfer.types.includes(NOTE_CLIP_DRAG_TYPE)) return;
    event.preventDefault();
    event.stopPropagation();
    const clip = draggingClipRef.current;
    if (!clip || event.dataTransfer.getData(NOTE_CLIP_DRAG_TYPE) !== clip.id) {
      cancelClipDrag();
      return;
    }
    const { x, y } = pointFromEvent(event);
    const preview = draftDrop(x, y);
    cancelClipDrag();
    if (!preview) return;
    setToastText(preview.result.message);
    if (!preview.result.notes.length) return;
    selectClip(clip.id);
    latestRef.current.onAddNotes(preview.result.notes);
    chooseIds(new Set(preview.result.notes.map((note) => note.id)));
    captureFocus();
  };

  /* ------------------------------ 检查器 / 外部控制口 ------------------------------ */

  const markedNotes =
    chosenCount > 0
      ? props.notes.filter((note) => markedIdsRef.current.has(note.id))
      : [];
  /** 在检查器里输入的时间也走与拖动相同的边界/碰撞规则。 */
  const commitRetimed = (updated: ManiaNote): boolean => {
    if (latestRef.current.readOnly) return false;
    if (!withinSong(updated.startTime, updated.endTime ?? updated.startTime)) return false;
    const others = latestRef.current.notes.filter((note) => note.id !== updated.id);
    if (!withoutNoteCollisions([updated], others).length) return false;
    latestRef.current.onMoveNotes([updated]);
    return true;
  };
  const toolbarAddonOn = (bit: number) =>
    markedNotes.length > 0
      ? markedNotes.every((note) => ((note.hitSound ?? 0) & bit) !== 0)
      : (props.currentHitSound & bit) !== 0;
  const toolbarSample =
    markedNotes.length > 0
      ? markedNotes.every(
          (note) => (note.sampleSet ?? 0) === (markedNotes[0].sampleSet ?? 0),
        )
        ? markedNotes[0].sampleSet ?? 0
        : -1
      : props.currentSampleSet;

  useImperativeHandle(props.controlsRef, () => ({
    openPanel: (panel) => {
      setDrawer(panel);
      if (panel === "hitsounds") setAddonsMode(true);
    },
    selectAll: () => chooseIds(new Set(latestRef.current.notes.map((note) => note.id))),
    clearSelection: () => chooseIds(new Set()),
    copy: () => { copyMarked(); },
    cut: cutMarked,
    paste: pasteClip,
    delete: removeMarked,
  }));
  const closeDrawer = () => {
    if (drawer === "hitsounds") setAddonsMode(false);
    setDrawer(null);
  };

  /* ------------------------------ 视图 ------------------------------ */

  // 手机上的按钮文字去掉括号里的快捷键说明。
  const shortLabel = (text: string) =>
    text.replace(/\s*[(（][^()（）]*[)）]\s*$/, "");

  const quickActions: {
    label: string;
    title: string;
    run: () => void;
    danger?: boolean;
    readOnlySafe?: boolean;
  }[] = [
    { label: t("common.copy"), title: t("editor.copySelection"), run: copyMarked, readOnlySafe: true },
    {
      label: props.mobile ? t("patternImage.title") : t("editor.image"),
      title: t("editor.copyImage"),
      run: openSelectionCard,
      readOnlySafe: true,
    },
    {
      label: props.mobile ? shortLabel(t("editor.moveLeft")) : "←",
      title: t("editor.moveLeft"),
      run: () => stepMarked("left"),
    },
    {
      label: props.mobile ? shortLabel(t("editor.moveEarlier")) : "−t",
      title: t("editor.moveEarlier"),
      run: () => stepMarked("earlier"),
    },
    {
      label: props.mobile ? shortLabel(t("editor.moveLater")) : "+t",
      title: t("editor.moveLater"),
      run: () => stepMarked("later"),
    },
    {
      label: props.mobile ? shortLabel(t("editor.moveRight")) : "→",
      title: t("editor.moveRight"),
      run: () => stepMarked("right"),
    },
    {
      label: t("editor.mirror"),
      title: t("editor.mirrorTitle"),
      run: mirrorMarked,
    },
    {
      label: t("editor.reverse"),
      title: t("editor.reverseTitle"),
      run: reverseMarked,
    },
    {
      label: t("editor.shuffle"),
      title: t("editor.shuffleTitle"),
      run: shuffleMarked,
    },
    {
      label: props.mobile ? shortLabel(t("editor.halveTitle")) : "½",
      title: t("editor.halveTitle"),
      run: () => scaleMarked(0.5),
    },
    {
      label: props.mobile ? shortLabel(t("editor.doubleTitle")) : "2×",
      title: t("editor.doubleTitle"),
      run: () => scaleMarked(2),
    },
    {
      label: t("common.delete"),
      title: t("editor.deleteTitle"),
      run: removeMarked,
      danger: true,
    },
  ];

  const cursorClass = endHover
    ? "cursor-ns-resize"
    : activeTool === "select"
      ? "cursor-default"
      : "cursor-crosshair";

  return (
    <div
      ref={frameRef}
      data-editor-surface-root=""
      className={
        "relative h-full w-full overflow-hidden " +
        (props.transparentBackground || props.videoElement ? "" : "bg-[#07080b]")
      }
      onContextMenu={handleContextMenu}
    >
      <canvas
        ref={surfaceRef}
        data-editor-surface=""
        data-playfield-canvas={props.playfieldBoundsRef ? "" : undefined}
        tabIndex={props.keyboardShortcuts === false ? -1 : 0}
        aria-label={t("editor.ariaLabel")}
        className={"block h-full w-full touch-none " + cursorClass}
        onBlur={(event) => {
          delete event.currentTarget.dataset.pointerFocus;
          gestureCapturedRef.current = false;
          boxCapturedRef.current = false;
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={(event) => {
          if (contactsRef.current.has(event.pointerId)) handlePointerCancel(event);
          else {
            gestureCapturedRef.current = false;
            boxCapturedRef.current = false;
          }
        }}
        onPointerLeave={handlePointerLeave}
        onWheel={handleWheel}
        onDragOver={handleClipDragOver}
        onDragLeave={handleClipDragLeave}
        onDrop={handleClipDrop}
      />

      {/* 轨道交换确认气泡 */}
      {swapOffer && (
        <div
          ref={swapBubbleRef}
          role="dialog"
          aria-label={t("editor.swapTitle")}
          className="float-chip absolute z-30 flex w-max select-none items-center gap-1 p-1 text-xs text-slate-200"
        >
          <span className="px-1.5 text-sky-200">
            {t("editor.swapInTheWay", { count: swapOffer.displaced.length })}
          </span>
          <button
            type="button"
            onClick={() => {
              acceptSwap();
              captureFocus();
            }}
            title={t("editor.swapTitle")}
            className="h-6 rounded-md bg-sky-400/[0.14] px-2.5 font-medium text-sky-100 ring-1 ring-inset ring-sky-300/40 transition hover:bg-sky-400/[0.24]"
          >
            {t("editor.swap")}
          </button>
          <button
            type="button"
            onClick={() => {
              publishSwap(null);
              captureFocus();
            }}
            className="h-6 rounded-md px-2.5 text-slate-400 transition hover:bg-white/[0.07] hover:text-slate-200"
          >
            {t("common.cancel")}
          </button>
          <kbd className="keycap mx-1 !h-4 !px-1 !text-[9px] !text-slate-500">Enter</kbd>
        </div>
      )}

      {cardRequest && (
        <PatternImageModal
          info={cardRequest}
          onClose={() => {
            setCardRequest(null);
            surfaceRef.current?.focus();
          }}
        />
      )}

      {toastText && (
        <div
          role="status"
          className="pointer-events-none absolute bottom-14 left-3 right-3 z-20 mx-auto w-fit max-w-md rounded-md border border-ink-600 bg-ink-900/95 px-3 py-2 text-xs text-slate-200 shadow-lg"
        >
          {toastText}
        </div>
      )}

      {!props.hideHints && (
        <div
          className={
            "pointer-events-none absolute right-3 top-3 select-none rounded-md border border-yellow-300/40 bg-yellow-500/15 px-3 py-1.5 text-xs font-medium text-yellow-100 shadow-lg transition-[opacity,transform] duration-150 " +
            (shiftHeld ? "translate-y-0 opacity-100" : "-translate-y-2 opacity-0")
          }
        >
          {t("editor.multiSelect")}
        </div>
      )}

      {/* 只读编辑器是嵌入视图（参考难度、皮肤预览），没有可切换的东西，因此不显示工具条。 */}
      {!props.mobile && !props.readOnly && (
        <div className="float-chip absolute left-3 top-[2.75rem] z-20 flex select-none items-center gap-0.5 p-0.5 text-xs">
          {(["note", "hold"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={activeTool === mode}
              onClick={() => setActiveTool(mode)}
              className={
                "h-6 rounded-md px-2.5 font-medium capitalize transition " +
                (activeTool === mode
                  ? "bg-white/[0.11] text-slate-50"
                  : "text-slate-400 hover:bg-white/[0.05] hover:text-slate-200")
              }
              title={t(TOOL_LABELS[mode].title)}
            >
              {t(TOOL_LABELS[mode].label)}
            </button>
          ))}
          <kbd className="keycap mx-1 !h-4 !min-w-4 !px-1 !text-[9px] !text-slate-500">Q</kbd>
        </div>
      )}

      {!props.hideHints && (
        <div className="pointer-events-none absolute left-4 top-3 flex h-6 select-none items-center gap-1.5 text-[11px] text-slate-400 transition-[opacity,transform] duration-150">
          <span
            aria-hidden
            className={
              "h-1.5 w-1.5 rounded-full " +
              (keysVisible ? "bg-emerald-400" : "bg-slate-600")
            }
          />
          {keysVisible ? t("editor.receptorsOn") : t("editor.receptorsOff")}
        </div>
      )}

      {/* ---------- 选中操作面板 ---------- */}
      <EditorPanel
        mobile={props.mobile}
        open={drawer === "selection"}
        title={t("mobile.selectionActions")}
        onClose={closeDrawer}
      >
        {chosenCount > 0 && (
          <div className="selection-actions float-chip absolute left-1/2 top-3 z-20 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 select-none flex-wrap items-center justify-center gap-0.5 p-0.5 text-xs text-slate-200">
            <span className="px-2 font-medium tabular-nums text-yellow-200">
              {t("editor.selected", { count: chosenCount })}
            </span>
            <span className="mx-0.5 h-4 w-px bg-white/[0.08]" />
            {(props.readOnly ? quickActions.filter((action) => action.readOnlySafe) : quickActions).map((action) => (
              <SelectionActionButton
                key={action.title + action.label}
                label={action.label}
                title={action.title}
                danger={action.danger}
                onClick={action.run}
              />
            ))}
          </div>
        )}

        {!props.hideClipboard && markedNotes.length > 0 && (
          <NoteInspector
            selected={markedNotes}
            notes={props.notes}
            readOnly={!!props.readOnly}
            onRetime={commitRetimed}
          />
        )}
        {props.mobile && chosenCount > 0 && (
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={cutMarked} disabled={props.readOnly}>
              {t("mobile.cut")}
            </Button>
            <Button onClick={() => chooseIds(new Set())}>
              {t("mobile.clearSelection")}
            </Button>
          </div>
        )}
      </EditorPanel>

      {/* ---------- 剪贴板面板 ---------- */}
      <EditorPanel
        mobile={props.mobile}
        open={drawer === "clipboard"}
        title={t("mobile.clipboard")}
        onClose={closeDrawer}
      >
        {!props.hideClipboard &&
          (currentClip || clipHistory.length > 0 || props.mobile) && (
            <div className="float-chip absolute right-3 top-14 w-48 select-none p-2 text-xs text-slate-300">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-medium text-slate-200">
                  {t("editor.clipboard")}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      clearClipboard();
                      setToastText("");
                    }}
                    className="rounded px-1 py-0.5 text-2xs text-slate-500 transition hover:bg-white/[0.07] hover:text-slate-200"
                    title={t("editor.clearClipboardTitle")}
                  >
                    {t("editor.clear")}
                  </button>
                  <kbd className="keycap !h-4 !text-[9px] !text-slate-500">Ctrl+V</kbd>
                </div>
              </div>

              {currentClip?.kind === "difficulty" ? (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-start gap-2 rounded-md bg-yellow-400/[0.06] p-1.5 ring-1 ring-inset ring-yellow-300/30">
                    <DifficultyClipLabel clip={currentClip} detailed />
                  </div>
                  <button
                    type="button"
                    onClick={pasteClip}
                    disabled={props.readOnly || !props.onPasteDifficulty}
                    className="h-6 rounded-md bg-white/[0.06] px-2 text-2xs font-medium text-slate-200 transition hover:bg-white/[0.1] disabled:opacity-40"
                    title={t("editor.addDifficultyTitle")}
                  >
                    {t("editor.addToMap")}
                  </button>
                </div>
              ) : currentClip ? (
                <div className="flex flex-col gap-1.5">
                  <div
                    draggable={!props.readOnly}
                    onDragStart={(event) => beginClipDrag(event, currentClip)}
                    onDragEnd={cancelClipDrag}
                    title={t("editor.dragClipTitle")}
                    className={
                      "flex items-center gap-2 rounded-md bg-yellow-400/[0.06] p-1.5 ring-1 ring-inset ring-yellow-300/30 " +
                      (props.readOnly ? "" : "cursor-grab active:cursor-grabbing")
                    }
                  >
                    <ClipThumb clip={currentClip} keyCount={props.keyCount} />
                    <span className="min-w-0 text-2xs text-slate-400">
                      {t("editor.noteCount", { count: currentClip.notes.length })}
                    </span>
                    <SnapBadge pattern={currentClip.notes} />
                  </div>
                  {!props.readOnly && !props.mobile && (
                    <span className="text-center text-2xs text-slate-500">
                      {t("editor.dragOntoPlayfield")}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={pasteClip}
                    disabled={props.readOnly}
                    className="h-6 rounded-md bg-white/[0.06] px-2 text-2xs font-medium text-slate-200 transition hover:bg-white/[0.1] disabled:opacity-40"
                    title={t("editor.pasteAtPlayheadTitle")}
                  >
                    {t("editor.pasteAtPlayhead")}
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-500">{t("editor.nothingCopied")}</p>
              )}

              {clipHistory.length > 1 && (
                <>
                  <div className="mb-1 mt-2.5 text-2xs font-medium text-slate-500">
                    {t("editor.pasteboard")}
                  </div>
                  <div className="flex flex-col gap-1">
                    {clipHistory.map((item) => (
                      <button
                        key={item.id}
                        draggable={!props.readOnly && item.kind === "notes"}
                        onDragStart={(event) => {
                          if (item.kind === "notes") beginClipDrag(event, item);
                          else event.preventDefault();
                        }}
                        onDragEnd={cancelClipDrag}
                        title={
                          item.kind === "notes"
                            ? t("editor.selectPatternTitle")
                            : t("editor.selectDifficultyTitle")
                        }
                        onClick={() => {
                          selectClip(item.id);
                          setToastText(
                            item.kind === "notes"
                              ? t("editor.notesReady", { count: item.notes.length })
                              : t("editor.difficultyReady", {
                                  name: item.difficulty.name || t("editor.difficulty"),
                                }),
                          );
                        }}
                        className={
                          "flex min-h-[30px] items-center gap-2 rounded-md px-1.5 py-1 text-left ring-1 ring-inset transition " +
                          (item.id === currentClip?.id
                            ? "bg-yellow-400/[0.08] ring-yellow-300/40"
                            : "bg-white/[0.03] ring-white/[0.05] hover:bg-white/[0.06]")
                        }
                      >
                        {item.kind === "notes" ? (
                          <>
                            <ClipThumb clip={item} keyCount={props.keyCount} small />
                            <span className="min-w-0 flex-1 text-2xs text-slate-400">
                              {t("editor.noteCount", { count: item.notes.length })}
                            </span>
                            <SnapBadge pattern={item.notes} />
                          </>
                        ) : (
                          <DifficultyClipLabel clip={item} />
                        )}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
      </EditorPanel>

      {/* ---------- 击打音工具条 ---------- */}
      <EditorPanel
        mobile={props.mobile}
        open={drawer === "hitsounds"}
        title={t("hitsoundBar.title")}
        onClose={closeDrawer}
      >
        {addonTrayShown && !props.zenMode && (
          <div
            className={
              "float-chip absolute bottom-3 left-1/2 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 whitespace-nowrap px-2 py-1 text-xs text-slate-200 " +
              (addonTrayLeaving ? "hitsound-bar-out" : "hitsound-bar-in")
            }
          >
            <span className="pl-1 font-medium text-slate-300">
              {t("hitsoundBar.title")}
            </span>
            <div className="flex gap-0.5 rounded-md ce-tool-field p-0.5">
              {SAMPLE_SET_NAMES.map((name, index) => (
                <button
                  key={name}
                  onClick={() => chooseSampleSet(index)}
                  className={
                    "h-5 rounded px-2 capitalize transition " +
                    (toolbarSample === index
                      ? "bg-ink-500 text-slate-50 shadow-[0_1px_2px_rgb(0_0_0/0.4)]"
                      : "text-slate-400 hover:text-slate-100")
                  }
                  title={
                    index === 0
                      ? t("hitsoundBar.autoTitle")
                      : t("hitsoundBar.sampleSetTitle", { name })
                  }
                >
                  {index === 0 ? t("hitsoundBar.auto") : name}
                </button>
              ))}
            </div>
            <span className="h-4 w-px bg-white/[0.08]" />
            <div className="flex gap-1">
              <HitsoundAddBtn
                label={
                  props.mobile ? shortLabel(t("hitsoundBar.whistle")) : "W"
                }
                title={t("hitsoundBar.whistle")}
                active={toolbarAddonOn(HITSOUND_WHISTLE)}
                onClick={() => flipAddons(HITSOUND_WHISTLE)}
              />
              <HitsoundAddBtn
                label={
                  props.mobile ? shortLabel(t("hitsoundBar.finish")) : "F"
                }
                title={t("hitsoundBar.finish")}
                active={toolbarAddonOn(HITSOUND_FINISH)}
                onClick={() => flipAddons(HITSOUND_FINISH)}
              />
              <HitsoundAddBtn
                label={props.mobile ? shortLabel(t("hitsoundBar.clap")) : "C"}
                title={t("hitsoundBar.clap")}
                active={toolbarAddonOn(HITSOUND_CLAP)}
                onClick={() => flipAddons(HITSOUND_CLAP)}
              />
            </div>
            <span className="text-2xs text-slate-500">
              {chosenCount > 0
                ? t("hitsoundBar.selected", { count: chosenCount })
                : t("hitsoundBar.newNotes")}
            </span>
            {props.onCopyHitsounds && (props.hitsoundSources?.length ?? 0) > 0 && (
              <>
                <span className="h-4 w-px bg-white/[0.08]" />
                <Menu
                  label={t("hitsoundBar.copy")}
                  className="!h-6 !px-2 !text-xs"
                  items={[
                    ...(props.onCopyHitsoundsToAll
                      ? [
                          {
                            label: t("hitsoundBar.copyToAll"),
                            onClick: props.onCopyHitsoundsToAll,
                            title: t("hitsoundBar.copyToAllTitle"),
                          },
                          { separator: true as const },
                        ]
                      : []),
                    ...(props.hitsoundSources ?? []).map((source) => ({
                      label: t("hitsoundBar.copyFrom", {
                        name: source.name,
                        count: source.hitsoundCount,
                      }),
                      disabled: source.hitsoundCount === 0,
                      onClick: () => props.onCopyHitsounds?.(source.id),
                      title:
                        source.hitsoundCount === 0
                          ? t("hitsoundBar.noHitsounds")
                          : t("hitsoundBar.copyFromTitle", { name: source.name }),
                    })),
                  ]}
                />
              </>
            )}
            <span className="h-4 w-px bg-white/[0.08]" />
            {!props.mobile && (
              <span className="pr-1 text-2xs text-slate-500">
                {t("hitsoundBar.exit")}
              </span>
            )}
          </div>
        )}
      </EditorPanel>

      {/* ---------- 手机视图选项 ---------- */}
      {props.mobile && (
        <Modal open={drawer === "view"} title={t("mobile.view")} onClose={closeDrawer}>
          <div className="flex flex-col gap-5">
            <Field label={t("mobile.receptors")}>
              <Toggle
                checked={keysVisible}
                onChange={setKeysVisible}
                aria-label={t("mobile.receptors")}
              />
            </Field>
            <Button
              onClick={() => {
                props.onToggleWaveformOverlay?.();
              }}
            >
              {t("settings.waveformOnLane")}
            </Button>
            <Button
              onClick={() => {
                chooseIds(new Set(latestRef.current.notes.map((note) => note.id)));
                setDrawer("selection");
              }}
            >
              {t("mobile.selectAll")}
            </Button>
            <p className="text-sm leading-relaxed text-slate-300">
              {t("mobile.helpBody")}
            </p>
          </div>
        </Modal>
      )}
    </div>
  );
}
