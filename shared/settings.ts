import { useSyncExternalStore } from "react";
import { batchStorage, readStorage, writeStorage, removeStorage } from "../app/storage";
import { getAppLanguage } from "./language";
import {
  DEFAULT_CIEL_SETTINGS,
  effectiveAccent,
  normalizeCielSettings,
  type CielSettings,
} from "./settingsSchema";

export type { CielSettings } from "./settingsSchema";

/** 设置主体存这里；lib 层的其它部分可以直接读同一个键。 */
export const CIEL_SETTINGS_KEY = "ciel.settings.v1";
/** 自选曲库背景单独放，避免一张大图把设置 JSON 撑爆。 */
export const CIEL_LIBRARY_BACKGROUND_KEY = "ciel.settings.background.v1";
export const MAX_LIBRARY_BACKGROUND_BYTES = 2 * 1024 * 1024;
export const LIBRARY_BACKGROUND_TYPES = ["image/png", "image/jpeg", "image/webp", "image/avif"] as const;

export type LibraryBackground = {
  dataUrl: string;
  name: string;
  width: number;
  height: number;
  bytes: number;
};

export type LibraryBackgroundResult = { ok: true } | { ok: false; error: string };

let current: CielSettings | null = null;
let background: LibraryBackground | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of [...listeners]) listener();
}

function isBackground(value: unknown): value is LibraryBackground {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.dataUrl === "string" && record.dataUrl.startsWith("data:image/") &&
    typeof record.name === "string" &&
    typeof record.width === "number" && Number.isFinite(record.width) && record.width > 0 &&
    typeof record.height === "number" && Number.isFinite(record.height) && record.height > 0 &&
    typeof record.bytes === "number" && Number.isFinite(record.bytes) && record.bytes >= 0
  );
}

function readBackgroundFromStorage(): LibraryBackground | null {
  const raw = readStorage(CIEL_LIBRARY_BACKGROUND_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isBackground(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function applyEffects(): void {
  if (!current) return;
  applyCielSettings(current);
}

/**
 * 把设置写成 :root 上的 CSS 变量，任何组件都能直接引用：
 * --ciel-ui-scale、--ciel-accent、--ciel-panel-alpha、--ciel-panel-blur、
 * --ciel-wallpaper-blur / -brightness / -saturation / -veil、--ciel-bg-image、
 * --ciel-parallax、--ciel-hold-ms，以及 data-ciel-performance、data-ciel-upscroll。
 * 音量不在里面：由 app/settingsMedia.ts 跟随设置同步到共享播放器。
 */
export function applyCielSettings(settings: CielSettings): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const style = root.style;
  style.setProperty("--ciel-ui-scale", String(settings.uiScale));
  const accent = effectiveAccent(settings);
  style.setProperty("--ciel-accent", accent);
  // 强调色同时以 RGB 三元组暴露，编辑器（--ce-accent-rgb）与主界面共用同一个颜色。
  const hex = accent.replace("#", "");
  if (hex.length === 6) {
    const r = Number.parseInt(hex.slice(0, 2), 16), g = Number.parseInt(hex.slice(2, 4), 16), b = Number.parseInt(hex.slice(4, 6), 16);
    if ([r, g, b].every(Number.isFinite)) style.setProperty("--ciel-accent-rgb", r + " " + g + " " + b);
  }
  style.setProperty("--ciel-panel-alpha", String(settings.panelOpacity / 100));
  style.setProperty("--ciel-panel-blur", settings.panelBlur + "px");
  style.setProperty("--ciel-wallpaper-blur", settings.wallpaperBlur + "px");
  style.setProperty("--ciel-wallpaper-brightness", settings.wallpaperBrightness + "%");
  style.setProperty("--ciel-wallpaper-veil", String(settings.wallpaperVeil / 100));
  style.setProperty("--ciel-parallax", String(settings.parallaxStrength));
  style.setProperty("--ciel-hold-ms", settings.holdConfirmMs + "ms");
  const picture = settings.libraryBackgroundMode === "custom" && background ? background.dataUrl : "";
  style.setProperty("--ciel-bg-image", picture ? 'url("' + picture + '")' : 'url("/main-bg.png")');
  root.setAttribute("data-ciel-performance", settings.performanceMode ? "on" : "off");
  root.setAttribute("data-ciel-upscroll", settings.upscroll ? "on" : "off");
}

function ensureLoaded(): CielSettings {
  if (current) return current;
  let stored: unknown = null;
  const raw = readStorage(CIEL_SETTINGS_KEY);
  if (raw) {
    try {
      stored = JSON.parse(raw);
    } catch {
      stored = null;
    }
  }
  // 旧的默认背景变暗是 82（三视图统一后太黑）；首次读到仍然是 82 的存档时迁到新默认 45。
  if (stored && typeof stored === "object" && (stored as Record<string, unknown>).dimBackground === 82) {
    stored = { ...(stored as Record<string, unknown>), dimBackground: 45 };
    writeStorage(CIEL_SETTINGS_KEY, JSON.stringify(stored));
  }
  current = normalizeCielSettings(stored);
  // App language (localStorage choice or system detection) is the source of truth for the settings mirror.
  const langNow = getAppLanguage();
  if (current.language !== langNow) current = { ...current, language: langNow };
  background = readBackgroundFromStorage();
  applyEffects();
  return current;
}

/** 读取当前设置（首次调用会从 localStorage 载入并容错修复）。 */
export function loadCielSettings(): CielSettings {
  return ensureLoaded();
}

/** 中文别名：按当前设置读。 */
export function getCielSettings(): CielSettings {
  return ensureLoaded();
}

/** 订阅设置变化，返回取消订阅函数。 */
export function subscribeCielSettings(listener: () => void): () => void {
  ensureLoaded();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 合并一小块改动：立即写 localStorage、应用主题变量并通知订阅者（媒体副作用由 app/settingsMedia.ts 负责）。 */
export function updateCielSettings(patch: Partial<CielSettings>): CielSettings {
  const settings = ensureLoaded();
  const next = normalizeCielSettings({ ...settings, ...patch });
  current = next;
  writeStorage(CIEL_SETTINGS_KEY, JSON.stringify(next));
  applyEffects();
  emit();
  return next;
}

export type ResetCielSettingsResult = { ok: true; settings: CielSettings } | { ok: false; settings: CielSettings };

/** 回到出厂设置，并清掉自选的曲库背景图。不会碰收藏、歌单和其它模块的数据。
 * 事务失败（只读/冲突、Web 发布失败或 legacy localStorage 写入失败）时不改内存设置，调用方据此提示。 */
export function resetCielSettings(): ResetCielSettingsResult {
  const previous = ensureLoaded();
  // 恢复出厂偏好，但界面语言以 app/i18n 当前语言为准，不跟着回退成中文。
  const reset = normalizeCielSettings({ ...normalizeCielSettings(null), language: getAppLanguage() });
  // B11：设置与背景两键在同一次批量事务里删除（Web 只发布一代 manifest）。
  const ok = batchStorage(() => {
    const settingsRemoved = removeStorage(CIEL_SETTINGS_KEY);
    const backgroundRemoved = removeStorage(CIEL_LIBRARY_BACKGROUND_KEY);
    return settingsRemoved && backgroundRemoved;
  });
  if (!ok) return { ok: false, settings: previous };
  current = reset;
  background = null;
  applyEffects();
  emit();
  return { ok: true, settings: reset };
}

/** React 绑定：返回实时设置对象；setter 用 updateCielSettings。 */
export function useCielSettings(): CielSettings {
  return useSyncExternalStore(subscribeCielSettings, loadCielSettings, loadCielSettings);
}

/* ------------------------------------------------------------------ */
/* 曲库背景图                                                          */
/* ------------------------------------------------------------------ */

export function getLibraryBackground(): LibraryBackground | null {
  ensureLoaded();
  return background;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("unexpected reader result"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(file);
  });
}

function measureImage(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("decode failed"));
    image.src = src;
  });
}

/** 读取并保存一张本地图片（≤ 2 MB），成功后自动切到“自选图片”。 */
export type BackgroundErrorKey =
  | "general.background.error.type"
  | "general.background.error.empty"
  | "general.background.error.tooLarge"
  | "general.background.error.unreadable"
  | "general.background.error.storage";

export async function setLibraryBackgroundFromFile(
  file: File,
  translate?: (key: BackgroundErrorKey) => string,
): Promise<LibraryBackgroundResult> {
  ensureLoaded();
  const ts = translate ?? ((key: BackgroundErrorKey) => key);
  if (!(LIBRARY_BACKGROUND_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, error: ts("general.background.error.type") };
  }
  if (file.size <= 0) return { ok: false, error: ts("general.background.error.empty") };
  if (file.size > MAX_LIBRARY_BACKGROUND_BYTES) {
    return { ok: false, error: ts("general.background.error.tooLarge") };
  }
  let dataUrl = "";
  let size = { width: 0, height: 0 };
  try {
    dataUrl = await readAsDataUrl(file);
    size = await measureImage(dataUrl);
  } catch {
    return { ok: false, error: ts("general.background.error.unreadable") };
  }
  if (size.width <= 0 || size.height <= 0) return { ok: false, error: ts("general.background.error.unreadable") };
  const record: LibraryBackground = {
    dataUrl,
    name: file.name.slice(0, 120),
    width: size.width,
    height: size.height,
    bytes: file.size,
  };
  if (!writeStorage(CIEL_LIBRARY_BACKGROUND_KEY, JSON.stringify(record))) {
    return { ok: false, error: ts("general.background.error.storage") };
  }
  background = record;
  updateCielSettings({ libraryBackgroundMode: "custom" });
  return { ok: true };
}

/** 移除自选图片，并把曲库背景切回关闭。 */
export function removeLibraryBackground(): void {
  ensureLoaded();
  background = null;
  removeStorage(CIEL_LIBRARY_BACKGROUND_KEY);
  updateCielSettings({ libraryBackgroundMode: "none" });
}

/* ------------------------------------------------------------------ */
/* 界面音效：WebAudio 现场合成，不需要任何音频文件                      */
/* ------------------------------------------------------------------ */

let soundContext: AudioContext | null = null;

export type UiFeedback = "tap" | "switch" | "confirm";

/** 在点击开关、切换选项之后调用；受界面音效开关、界面音量与主音量共同约束。 */
export function playUiFeedback(kind: UiFeedback = "tap"): void {
  const settings = current;
  if (!settings || !settings.uiSoundsEnabled || typeof window === "undefined") return;
  const volume = settings.masterVolume * settings.uiSoundVolume;
  if (volume <= 0.001) return;
  try {
    const host = window as Window & { webkitAudioContext?: typeof AudioContext };
    const Ctor = typeof AudioContext !== "undefined" ? AudioContext : host.webkitAudioContext;
    if (!Ctor) return;
    if (soundContext === null) soundContext = new Ctor();
    const context: AudioContext = soundContext;
    if (context.state === "suspended") void context.resume();
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    const startHz = kind === "confirm" ? 784 : kind === "switch" ? 660 : 523;
    oscillator.frequency.setValueAtTime(startHz, now);
    if (kind === "confirm") oscillator.frequency.exponentialRampToValueAtTime(startHz * 1.5, now + 0.09);
    const peak = Math.max(0.0001, volume * (kind === "confirm" ? 0.045 : 0.032));
    const length = kind === "confirm" ? 0.18 : 0.07;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + length + 0.02);
    oscillator.onended = () => {
      try {
        oscillator.disconnect();
        gain.disconnect();
      } catch {
        /* 已断开 */
      }
    };
  } catch {
    /* 没有音频输出也不该影响点按 */
  }
}

/** 初始默认值的浅拷贝，方便测试或界面比较“是否已自定义”。 */
export function defaultCielSettings(): CielSettings {
  return normalizeCielSettings(DEFAULT_CIEL_SETTINGS);
}

if (typeof window !== "undefined") {
  // 模块载入即应用：即使用户没打开设置页，音量、主题变量与失焦降量也已就位。
  ensureLoaded();
}
