import { canonicalEditorKey, canonicalLibraryKey } from "./keyAliases";
/**
 * Ciel 设置模型：类型、默认值、选项与纯函数工具。
 * 这里的字段与默认值对齐 Cascadia 当前设置页，另加 Ciel 曲库自己的开关。
 */

export const CIEL_TABS = ["general", "graphics", "editor", "audio"] as const;
export type CielTab = (typeof CIEL_TABS)[number];

/** 界面语言；与 app/i18n 的 AppLanguage 保持同一组值，这里独立声明避免反向依赖。 */
export type SettingsLanguage = "zh-CN" | "en";

export const ALT_WHEEL_ACTIONS = ["interfaceScale", "timelineZoom", "playfieldScale", "volume"] as const;
export type AltWheelAction = (typeof ALT_WHEEL_ACTIONS)[number];

export const ACCENT_MODES = ["auto", "manual"] as const;
export type AccentMode = (typeof ACCENT_MODES)[number];
export const DEFAULT_ACCENT = "#7c93e8";

export const DISPLAY_MODES = ["fullscreen", "borderless", "windowed"] as const;
export type DisplayMode = (typeof DISPLAY_MODES)[number];

export const FRAME_LIMITS = ["vsync", "30", "60", "120", "144", "240"] as const;
export type FrameLimit = (typeof FRAME_LIMITS)[number];

export const WINDOW_SIZES = [
  "1280x720",
  "1366x768",
  "1440x900",
  "1600x900",
  "1920x1080",
  "2560x1440",
  "3840x2160",
] as const;
export type WindowSize = (typeof WINDOW_SIZES)[number];

export const SNAP_PRESETS = ["common", "triplets", "custom"] as const;
export type SnapPresetId = (typeof SNAP_PRESETS)[number];
export const SNAP_PRESET_BUILTIN: Record<Exclude<SnapPresetId, "custom">, readonly number[]> = {
  common: [1, 2, 4, 8, 16],
  triplets: [1, 3, 6, 12, 24],
};
export const MAX_SNAP_DIVISOR = 48;
export const MAX_CUSTOM_DIVISORS = 12;

export const LIBRARY_BACKGROUND_MODES = ["none", "custom"] as const;
export type LibraryBackgroundMode = (typeof LIBRARY_BACKGROUND_MODES)[number];

export const UI_SCALE_MIN = 0.75;
export const UI_SCALE_MAX = 1.5;
export const UI_SCALE_STEP = 0.05;
export const HOLD_CONFIRM_MIN = 200;
export const HOLD_CONFIRM_MAX = 3000;
export const HOLD_CONFIRM_STEP = 50;
export const PARALLAX_MAX = 2;

/* ------------------------------------------------------------------ */
/* 编辑器键位                                                          */
/* ------------------------------------------------------------------ */

/** 每个动作的出厂键位（KeyboardEvent.code）。 */
export const EDITOR_ACTION_DEFAULTS = {
  tabCompose: "F1",
  tabDesign: "F2",
  tabTiming: "F3",
  tabSetup: "F4",
  playPause: "Space",
  slowMo: "KeyS",
  zenMode: "Tab",
  volumeUp: "F10",
  volumeDown: "F9",
  scrollSpeedDown: "Minus",
  scrollSpeedUp: "Equal",
  prevBookmark: "PageUp",
  nextBookmark: "PageDown",
  zoomIn: "F8",
  zoomOut: "F7",
  addBookmark: "KeyB",
  toggleReceptors: "KeyR",
  hitsoundMode: "KeyH",
  waveformOverlay: "KeyW",
  snapPrevious: "Comma",
  snapNext: "Period",
  snapPreset: "Slash",
  snapFree: "Digit0",
  snap1: "Digit1",
  snap2: "Digit2",
  snap3: "Digit3",
  snap4: "Digit4",
  snap5: "Digit5",
  snap6: "Digit6",
  snap7: "Digit7",
  snap8: "Digit8",
  mirrorSelection: "KeyM",
  reverseSelection: "KeyT",
  shuffleSelection: "KeyS",
  scaleHalf: "BracketLeft",
  scaleDouble: "BracketRight",
  whistleAdd: "KeyW",
  finishAdd: "KeyE",
  clapAdd: "KeyR",
} as const;

export type EditorAction = keyof typeof EDITOR_ACTION_DEFAULTS;
export type EditorKeybinds = Record<EditorAction, string>;
export const EDITOR_ACTIONS = Object.keys(EDITOR_ACTION_DEFAULTS) as EditorAction[];

export function defaultEditorKeybinds(): EditorKeybinds {
  return { ...EDITOR_ACTION_DEFAULTS };
}

/** 曲库主界面（非编辑器）的可重绑动作：↑↓ 选曲目集，←→ 切上一首/下一首，Enter 播放选中项，/ 聚焦搜索，Space 播放/暂停。 */
export const LIBRARY_ACTION_DEFAULTS = {
  focusSearch: "Slash",
  playPause: "Space",
  previousTrack: "ArrowLeft",
  nextTrack: "ArrowRight",
  moveUp: "ArrowUp",
  moveDown: "ArrowDown",
  confirm: "Enter",
} as const;
export type LibraryAction = keyof typeof LIBRARY_ACTION_DEFAULTS;
export type LibraryKeybinds = Record<LibraryAction, string>;
export const LIBRARY_ACTIONS = Object.keys(LIBRARY_ACTION_DEFAULTS) as LibraryAction[];
export function defaultLibraryKeybinds(): LibraryKeybinds {
  return { ...LIBRARY_ACTION_DEFAULTS };
}

export type LibraryKeybindMeta = { action: LibraryAction; group: KeybindGroup; order: number };
const LIBRARY_ACTION_ORDER: Record<LibraryAction, number> = {
  focusSearch: 1, playPause: 2, previousTrack: 3, nextTrack: 4, moveUp: 5, moveDown: 6, confirm: 7,
};
export const LIBRARY_KEYBIND_META: readonly LibraryKeybindMeta[] = LIBRARY_ACTIONS
  .map((action) => ({ action, group: "library" as KeybindGroup, order: LIBRARY_ACTION_ORDER[action] }))
  .sort((a, b) => a.order - b.order);

export type KeybindGroup = "library" | "global" | "playfield" | "timeline";

/** 每个可重绑动作的分组与排序；显示文案由 ./i18n 按当前语言给出。 */
export type EditorKeybindMeta = { action: EditorAction; group: KeybindGroup; order: number };

const KEYBIND_INFO: Record<EditorAction, { group: KeybindGroup; order: number }> = {
  tabCompose: { group: "global", order: 1 },
  tabDesign: { group: "global", order: 2 },
  tabTiming: { group: "global", order: 3 },
  tabSetup: { group: "global", order: 4 },
  playPause: { group: "global", order: 5 },
  slowMo: { group: "global", order: 6 },
  zenMode: { group: "global", order: 7 },
  volumeUp: { group: "global", order: 8 },
  volumeDown: { group: "global", order: 9 },

  whistleAdd: { group: "playfield", order: 1 },
  finishAdd: { group: "playfield", order: 2 },
  clapAdd: { group: "playfield", order: 3 },
  toggleReceptors: { group: "playfield", order: 4 },
  hitsoundMode: { group: "playfield", order: 5 },
  waveformOverlay: { group: "playfield", order: 6 },
  mirrorSelection: { group: "playfield", order: 7 },
  reverseSelection: { group: "playfield", order: 8 },
  shuffleSelection: { group: "playfield", order: 9 },
  scaleHalf: { group: "playfield", order: 10 },
  scaleDouble: { group: "playfield", order: 11 },
  snapPrevious: { group: "playfield", order: 12 },
  snapNext: { group: "playfield", order: 13 },
  snapPreset: { group: "playfield", order: 14 },
  snapFree: { group: "playfield", order: 15 },
  snap1: { group: "playfield", order: 16 },
  snap2: { group: "playfield", order: 17 },
  snap3: { group: "playfield", order: 18 },
  snap4: { group: "playfield", order: 19 },
  snap5: { group: "playfield", order: 20 },
  snap6: { group: "playfield", order: 21 },
  snap7: { group: "playfield", order: 22 },
  snap8: { group: "playfield", order: 23 },
  zoomIn: { group: "playfield", order: 24 },
  zoomOut: { group: "playfield", order: 25 },

  scrollSpeedDown: { group: "timeline", order: 1 },
  scrollSpeedUp: { group: "timeline", order: 2 },
  addBookmark: { group: "timeline", order: 3 },
  prevBookmark: { group: "timeline", order: 4 },
  nextBookmark: { group: "timeline", order: 5 },
};

const GROUP_RANK: Record<KeybindGroup, number> = { library: -1, global: 0, playfield: 1, timeline: 2 };

export const EDITOR_KEYBIND_META: readonly EditorKeybindMeta[] = EDITOR_ACTIONS
  .map((action) => ({ action, ...KEYBIND_INFO[action] }))
  .sort((a, b) => GROUP_RANK[a.group] - GROUP_RANK[b.group] || a.order - b.order);

export type FixedShortcutId =
  | "save"
  | "undo"
  | "redo"
  | "redoAlt"
  | "commandPalette"
  | "gotoTime"
  | "toolSwitch"
  | "noteToolToggle"
  | "cancelOrSelect"
  | "zoomTimeline"
  | "resetZoom"
  | "selectAll"
  | "copy"
  | "cut"
  | "paste"
  | "delete"
  | "boxSelect"
  | "toggleSelect"
  | "rightClickDelete"
  | "speedSpan"
  | "arrowSeek"
  | "wheelStep"
  | "clickTimeline"
  | "timelineWheel"
  | "altWheelTarget";

/** 固定快捷键的结构数据；显示文字在 ./i18n 按当前语言取。 */
export type FixedShortcut = {
  id: FixedShortcutId;
  group: KeybindGroup;
  /** 固定键位；"Wheel" 是滚轮占位，显示时按语言换成“滚轮”。 */
  keys?: readonly string[];
  /** 这一项是手势而不是单组键位；手势文字在 ./i18n 按语言取。 */
  gesture?: boolean;
};

/** 出厂方案里不能改的固定键与手势，一并列出方便查阅。 */
export const FIXED_SHORTCUTS: readonly FixedShortcut[] = [
  { id: "save", group: "global", keys: ["Ctrl", "S"] },
  { id: "undo", group: "global", keys: ["Ctrl", "Z"] },
  { id: "redo", group: "global", keys: ["Ctrl", "Shift", "Z"] },
  { id: "redoAlt", group: "global", keys: ["Ctrl", "Y"] },
  { id: "commandPalette", group: "global", keys: ["Ctrl", "K"] },
  { id: "gotoTime", group: "global", keys: ["Ctrl", "G"] },

  { id: "toolSwitch", group: "playfield", keys: ["Q"] },
  { id: "noteToolToggle", group: "playfield", keys: ["E"] },
  { id: "cancelOrSelect", group: "playfield", keys: ["Esc"] },
  { id: "zoomTimeline", group: "playfield", keys: ["Ctrl", "Wheel"] },
  { id: "resetZoom", group: "playfield", keys: ["Ctrl", "0"] },
  { id: "selectAll", group: "playfield", keys: ["Ctrl", "A"] },
  { id: "copy", group: "playfield", keys: ["Ctrl", "C"] },
  { id: "cut", group: "playfield", keys: ["Ctrl", "X"] },
  { id: "paste", group: "playfield", keys: ["Ctrl", "V"] },
  { id: "delete", group: "playfield", keys: ["Delete"] },
  { id: "boxSelect", group: "playfield", gesture: true },
  { id: "toggleSelect", group: "playfield", gesture: true },
  { id: "rightClickDelete", group: "playfield", gesture: true },

  { id: "speedSpan", group: "timeline", keys: ["Shift", "-", "+"] },
  { id: "arrowSeek", group: "timeline", gesture: true },
  { id: "wheelStep", group: "timeline", gesture: true },
  { id: "clickTimeline", group: "timeline", gesture: true },
  { id: "timelineWheel", group: "timeline", gesture: true },
  { id: "altWheelTarget", group: "timeline", keys: ["Alt", "Wheel"] },
];

/** 解析自定义细分文本，如 "1 2 5 10" 或 "1/5, 1/10"。 */
export function parseCustomDivisors(input: string): number[] {
  const found = new Set<number>();
  for (const part of input.split(/[\s,;]+/)) {
    const token = part.replace(/^1\//, "");
    if (!/^\d+$/.test(token)) continue;
    const value = Number(token);
    if (Number.isInteger(value) && value >= 1 && value <= MAX_SNAP_DIVISOR) found.add(value);
  }
  return [...found].sort((a, b) => a - b).slice(0, MAX_CUSTOM_DIVISORS);
}

function normalizeCustomDivisors(value: unknown): number[] {
  if (Array.isArray(value)) return parseCustomDivisors(value.join(" "));
  if (typeof value === "string") return parseCustomDivisors(value);
  return [];
}

export function divisorsForPreset(preset: SnapPresetId, custom: readonly number[]): readonly number[] {
  return preset === "custom" ? custom : SNAP_PRESET_BUILTIN[preset];
}

const MODIFIER_CODES = new Set([
  "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight",
  "Shift", "Control", "Alt", "Meta", "CapsLock", "NumLock", "ScrollLock", "ContextMenu",
]);

export function isModifierCode(code: string): boolean {
  return MODIFIER_CODES.has(code);
}

/**
 * 找出手动改出来的同键冲突。
 * 出厂键位有意复用了几个键（如 S 同时管慢放与打乱选区、W 同时管哨音与波形），
 * 由编辑器的上下文分支区分；默认就共存的组合不算冲突。
 */
export function findLibraryKeybindConflicts(binds: LibraryKeybinds): { code: string; actions: LibraryAction[] }[] {
  const byCode = new Map<string, LibraryAction[]>();
  for (const action of LIBRARY_ACTIONS) {
    const code = canonicalLibraryKey(binds[action]);
    if (!code) continue;
    const list = byCode.get(code);
    if (list) list.push(action);
    else byCode.set(code, [action]);
  }
  const conflicts: { code: string; actions: LibraryAction[] }[] = [];
  for (const [code, actions] of byCode) if (actions.length > 1) conflicts.push({ code, actions });
  return conflicts.sort((a, b) => a.code.localeCompare(b.code));
}

export function findKeybindConflicts(binds: EditorKeybinds): { code: string; actions: EditorAction[] }[] {
  const byCode = new Map<string, EditorAction[]>();
  for (const action of EDITOR_ACTIONS) {
    const code = canonicalEditorKey(binds[action]);
    const list = byCode.get(code);
    if (list) list.push(action);
    else byCode.set(code, [action]);
  }
  const conflicts: { code: string; actions: EditorAction[] }[] = [];
  for (const [code, actions] of byCode) {
    if (actions.length < 2) continue;
    const defaults = EDITOR_ACTIONS.filter((action) => EDITOR_ACTION_DEFAULTS[action] === code);
    const sameAsFactory = defaults.length === actions.length && defaults.every((action) => actions.includes(action));
    if (!sameAsFactory) conflicts.push({ code, actions });
  }
  return conflicts.sort((a, b) => a.code.localeCompare(b.code));
}

/* ------------------------------------------------------------------ */
/* 设置模型                                                            */
/* ------------------------------------------------------------------ */

export type CielSettings = {
  /* 通用 */
  language: SettingsLanguage;
  uiScale: number;
  altWheelAction: AltWheelAction;
  shortcutNoticesEnabled: boolean;
  preferOriginalMetadata: boolean;
  holdConfirmMs: number;
  parallaxStrength: number;
  autoRandom: boolean;
  libraryBackgroundMode: LibraryBackgroundMode;
  showDiffs: boolean;
  performanceMode: boolean;
  relayAutoStart: boolean;
  relayPort: number;
  localAutosaveEnabled: boolean;
  osuListenerEnabled: boolean;
  osuFolder: string;
  /* 通用 · 导出 */
  exportPngBackgroundsAsJpeg: boolean;
  exportJpegQuality: number;
  addCascadeTag: boolean;
  offerMapCardAfterExport: boolean;
  /* 图形 */
  panelOpacity: number;
  panelBlur: number;
  wallpaperBlur: number;
  wallpaperBrightness: number;
  wallpaperVeil: number;
  accentMode: AccentMode;
  accentColor: string;
  displayMode: DisplayMode;
  windowSize: WindowSize;
  frameLimit: FrameLimit;
  /* 编辑器 */
  difficultyPanelOpen: boolean;
  showBottomTimeline: boolean;
  showTimelineWaveform: boolean;
  simplifyBottomTimeline: boolean;
  showSkillsetGraph: boolean;
  showPpCounter: boolean;
  showPatternTools: boolean;
  colourblindLanes: boolean;
  snapColouredNotes: boolean;
  dimBackground: number;
  backgroundBlur: number;
  playfieldScale: number;
  noteHeightScale: number;
  showWaveform: boolean;
  waveformTransparency: number;
  showTimingLines: boolean;
  upscroll: boolean;
  smoothScrolling: boolean;
  svPreviewPlayback: boolean;
  moveNotesWithTiming: boolean;
  longNoteBodyScale: number;
  snapPreset: SnapPresetId;
  customSnapDivisors: number[];
  editorKeybinds: EditorKeybinds;
  /** 曲库主界面快捷键（与编辑器键位分开，互不覆盖）。 */
  libraryKeybinds: LibraryKeybinds;
  /* 音频 */
  masterVolume: number;
  musicVolume: number;
  hitsoundVolume: number;
  unfocusedVolume: number;
  keepPitchWhenSlowed: boolean;
  hitsoundsEnabled: boolean;
  uiSoundsEnabled: boolean;
  uiSoundVolume: number;
};

/** 出厂设置。数值与 Cascadia 现有默认一致；Ciel 曲库自己的两个开关默认都为开。 */
export const DEFAULT_CIEL_SETTINGS: CielSettings = {
  language: "zh-CN",
  uiScale: 1,
  altWheelAction: "interfaceScale",
  shortcutNoticesEnabled: true,
  preferOriginalMetadata: false,
  holdConfirmMs: 750,
  parallaxStrength: 1,
  autoRandom: true,
  libraryBackgroundMode: "none",
  showDiffs: true,
  performanceMode: false,
  relayAutoStart: false,
  relayPort: 24050,
  localAutosaveEnabled: true,
  osuListenerEnabled: true,
  osuFolder: "",
  exportPngBackgroundsAsJpeg: true,
  exportJpegQuality: 0.9,
  addCascadeTag: true,
  offerMapCardAfterExport: true,
  panelOpacity: 46,
  panelBlur: 20,
  wallpaperBlur: 96,
  wallpaperBrightness: 80,
  wallpaperVeil: 46,
  accentMode: "auto",
  accentColor: DEFAULT_ACCENT,
  displayMode: "fullscreen",
  windowSize: "1280x720",
  frameLimit: "vsync",
  difficultyPanelOpen: true,
  showBottomTimeline: true,
  showTimelineWaveform: true,
  simplifyBottomTimeline: false,
  showSkillsetGraph: true,
  showPpCounter: true,
  showPatternTools: true,
  colourblindLanes: false,
  snapColouredNotes: false,
  dimBackground: 45,
  backgroundBlur: 0,
  playfieldScale: 1.5,
  noteHeightScale: 1.35,
  showWaveform: false,
  waveformTransparency: 75,
  showTimingLines: true,
  upscroll: false,
  smoothScrolling: true,
  svPreviewPlayback: false,
  moveNotesWithTiming: false,
  longNoteBodyScale: 0.75,
  snapPreset: "common",
  customSnapDivisors: [],
  editorKeybinds: defaultEditorKeybinds(),
  libraryKeybinds: defaultLibraryKeybinds(),
  masterVolume: 1,
  musicVolume: 1,
  hitsoundVolume: 0.18,
  unfocusedVolume: 0.3,
  keepPitchWhenSlowed: true,
  hitsoundsEnabled: true,
  uiSoundsEnabled: true,
  uiSoundVolume: 1,
};

/** 当前时间轴样式：只有“完整波形 / 极简”两档，旧数据里简化的中间档归入完整。 */
export function timelineStyleOf(settings: Pick<CielSettings, "showTimelineWaveform" | "simplifyBottomTimeline">): "full" | "compact" {
  return settings.showTimelineWaveform && !settings.simplifyBottomTimeline ? "full" : "compact";
}

/** 强调色的最终值：自动模式在没有可取样背景时回落到默认蓝紫。 */
export function effectiveAccent(settings: Pick<CielSettings, "accentMode" | "accentColor">): string {
  return settings.accentMode === "manual" ? settings.accentColor : DEFAULT_ACCENT;
}

/* ------------------------------------------------------------------ */
/* 容错：任何外来数据都要落回合法范围                                  */
/* ------------------------------------------------------------------ */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function bounded(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function pick<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === "string" && (options as readonly string[]).includes(value) ? (value as T) : fallback;
}

function normalizeKeybinds(value: unknown): EditorKeybinds {
  const result = defaultEditorKeybinds();
  if (!isRecord(value)) return result;
  for (const action of EDITOR_ACTIONS) {
    const code = value[action];
    if (typeof code === "string" && /^Arrow(Up|Down|Left|Right)$/.test(code)) continue;
    if (typeof code === "string" && code.length > 0 && code.length <= 40 && (code !== "Tab" || action === "zenMode")) result[action] = code;
  }
  return result;
}

function normalizeLibraryKeybinds(value: unknown): LibraryKeybinds {
  const result = defaultLibraryKeybinds();
  if (!isRecord(value)) return result;
  for (const action of LIBRARY_ACTIONS) {
    const code = value[action];
    if (typeof code === "string" && code.length > 0 && code.length <= 40 && code !== "Tab") result[action] = code;
  }
  return result;
}

export function isRelayPort(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 65535;
}

export function normalizeCielSettings(input: unknown): CielSettings {
  const raw = isRecord(input) ? input : {};
  const d = DEFAULT_CIEL_SETTINGS;
  const accentColor =
    typeof raw.accentColor === "string" && /^#[0-9a-f]{6}$/i.test(raw.accentColor)
      ? raw.accentColor.toLowerCase()
      : d.accentColor;
  return {
    language: pick(raw.language, ["zh-CN", "en"] as const, d.language),
    uiScale: bounded(raw.uiScale, d.uiScale, UI_SCALE_MIN, UI_SCALE_MAX),
    altWheelAction: pick(raw.altWheelAction, ALT_WHEEL_ACTIONS, d.altWheelAction),
    shortcutNoticesEnabled: flag(raw.shortcutNoticesEnabled, d.shortcutNoticesEnabled),
    preferOriginalMetadata: flag(raw.preferOriginalMetadata, d.preferOriginalMetadata),
    holdConfirmMs: bounded(raw.holdConfirmMs, d.holdConfirmMs, HOLD_CONFIRM_MIN, HOLD_CONFIRM_MAX),
    parallaxStrength: bounded(raw.parallaxStrength, d.parallaxStrength, 0, PARALLAX_MAX),
    autoRandom: flag(raw.autoRandom, d.autoRandom),
    libraryBackgroundMode: pick(raw.libraryBackgroundMode, LIBRARY_BACKGROUND_MODES, d.libraryBackgroundMode),
    showDiffs: flag(raw.showDiffs, d.showDiffs),
    performanceMode: flag(raw.performanceMode, d.performanceMode),
    relayAutoStart: raw.relayAutoStart === true,
    relayPort: isRelayPort(raw.relayPort) ? raw.relayPort : d.relayPort,
    localAutosaveEnabled: flag(raw.localAutosaveEnabled, d.localAutosaveEnabled),
    osuListenerEnabled: flag(raw.osuListenerEnabled, d.osuListenerEnabled),
    osuFolder: typeof raw.osuFolder === "string" ? raw.osuFolder.slice(0, 500) : d.osuFolder,
    exportPngBackgroundsAsJpeg: flag(raw.exportPngBackgroundsAsJpeg, d.exportPngBackgroundsAsJpeg),
    exportJpegQuality: bounded(raw.exportJpegQuality, d.exportJpegQuality, 0.5, 1),
    addCascadeTag: flag(raw.addCascadeTag, d.addCascadeTag),
    offerMapCardAfterExport: flag(raw.offerMapCardAfterExport, d.offerMapCardAfterExport),
    panelOpacity: bounded(raw.panelOpacity, d.panelOpacity, 0, 100),
    panelBlur: bounded(raw.panelBlur, d.panelBlur, 0, 40),
    wallpaperBlur: bounded(raw.wallpaperBlur, d.wallpaperBlur, 0, 120),
    wallpaperBrightness: bounded(raw.wallpaperBrightness, d.wallpaperBrightness, 40, 100),
    wallpaperVeil: bounded(raw.wallpaperVeil, d.wallpaperVeil, 0, 100),
    accentMode: pick(raw.accentMode, ACCENT_MODES, d.accentMode),
    accentColor,
    displayMode: pick(raw.displayMode, DISPLAY_MODES, d.displayMode),
    windowSize: pick(raw.windowSize, WINDOW_SIZES, d.windowSize),
    frameLimit: pick(raw.frameLimit, FRAME_LIMITS, d.frameLimit),
    difficultyPanelOpen: flag(raw.difficultyPanelOpen, d.difficultyPanelOpen),
    showBottomTimeline: flag(raw.showBottomTimeline, d.showBottomTimeline),
    showTimelineWaveform: flag(raw.showTimelineWaveform, d.showTimelineWaveform),
    simplifyBottomTimeline: flag(raw.simplifyBottomTimeline, d.simplifyBottomTimeline),
    showSkillsetGraph: flag(raw.showSkillsetGraph, d.showSkillsetGraph),
    showPpCounter: flag(raw.showPpCounter, d.showPpCounter),
    showPatternTools: flag(raw.showPatternTools, d.showPatternTools),
    colourblindLanes: flag(raw.colourblindLanes, d.colourblindLanes),
    snapColouredNotes: flag(raw.snapColouredNotes, d.snapColouredNotes),
    dimBackground: bounded(raw.dimBackground, d.dimBackground, 0, 100),
    backgroundBlur: bounded(raw.backgroundBlur, d.backgroundBlur, 0, 40),
    playfieldScale: bounded(raw.playfieldScale, d.playfieldScale, 0.5, 2.5),
    noteHeightScale: bounded(raw.noteHeightScale, d.noteHeightScale, 0.75, 2),
    showWaveform: flag(raw.showWaveform, d.showWaveform),
    waveformTransparency: bounded(raw.waveformTransparency, d.waveformTransparency, 0, 100),
    showTimingLines: flag(raw.showTimingLines, d.showTimingLines),
    upscroll: flag(raw.upscroll, d.upscroll),
    smoothScrolling: flag(raw.smoothScrolling, d.smoothScrolling),
    svPreviewPlayback: flag(raw.svPreviewPlayback, d.svPreviewPlayback),
    moveNotesWithTiming: flag(raw.moveNotesWithTiming, d.moveNotesWithTiming),
    longNoteBodyScale: bounded(raw.longNoteBodyScale, d.longNoteBodyScale, 0.5, 1.5),
    snapPreset: pick(raw.snapPreset, SNAP_PRESETS, d.snapPreset),
    customSnapDivisors: normalizeCustomDivisors(raw.customSnapDivisors),
    editorKeybinds: normalizeKeybinds(raw.editorKeybinds),
    libraryKeybinds: normalizeLibraryKeybinds(raw.libraryKeybinds),
    masterVolume: bounded(raw.masterVolume, d.masterVolume, 0, 1),
    musicVolume: bounded(raw.musicVolume, d.musicVolume, 0, 1),
    hitsoundVolume: bounded(raw.hitsoundVolume, d.hitsoundVolume, 0, 1),
    unfocusedVolume: bounded(raw.unfocusedVolume, d.unfocusedVolume, 0, 1),
    keepPitchWhenSlowed: flag(raw.keepPitchWhenSlowed, d.keepPitchWhenSlowed),
    hitsoundsEnabled: flag(raw.hitsoundsEnabled, d.hitsoundsEnabled),
    uiSoundsEnabled: flag(raw.uiSoundsEnabled, d.uiSoundsEnabled),
    uiSoundVolume: bounded(raw.uiSoundVolume, d.uiSoundVolume, 0, 1),
  };
}

/* ------------------------------------------------------------------ */
/* Alt + 滚轮                                                          */
/* ------------------------------------------------------------------ */

/**
 * 把一次滚轮事件翻译成设置补丁。deltaY < 0（向上滚）增加数值。
 * 时间轴缩放属于编辑器的视图状态，这里不落盘；编辑器接入后可自行响应。
 */
export function altWheelPatch(settings: CielSettings, deltaY: number, target: AltWheelAction = settings.altWheelAction): Partial<CielSettings> {
  if (deltaY === 0) return {};
  const up = deltaY < 0 ? 1 : -1;
  const round = (value: number) => Math.round(value * 100) / 100;
  switch (target) {
    case "interfaceScale":
      return { uiScale: Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, round(settings.uiScale + up * UI_SCALE_STEP))) };
    case "volume":
      return { masterVolume: Math.min(1, Math.max(0, round(settings.masterVolume + up * 0.05))) };
    case "playfieldScale":
      return { playfieldScale: Math.min(2.5, Math.max(0.5, round(settings.playfieldScale + up * 0.05))) };
    default:
      return {};
  }
}
