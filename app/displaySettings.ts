/** 桌面窗口显示设置：显示模式、窗口大小与帧率限制。纯 Web 下全部是空操作。 */
import { isDesktop } from "./capabilities";
import type { DisplayMode, FrameLimit, WindowSize } from "../main/settings/schema";

async function currentWindow() {
  const api = await import("@tauri-apps/api/window");
  return { api, win: api.getCurrentWindow() };
}

/** 切到全屏 / 无边框（铺满屏幕的无标题栏窗口）/ 窗口化（恢复标题栏并按窗口大小还原）。 */
export async function applyDisplayMode(mode: DisplayMode, size: WindowSize): Promise<void> {
  if (!isDesktop()) return;
  const { win } = await currentWindow();
  if (mode === "fullscreen") { await win.setFullscreen(true); return; }
  await win.setFullscreen(false);
  if (mode === "borderless") {
    await win.setDecorations(false);
    await win.maximize();
    return;
  }
  // 使用自绘标题栏：窗口模式也保持无边框（decorations 由 tauri.conf.json 关闭），不再恢复系统标题栏。
  try { if (await win.isMaximized()) await win.unmaximize(); } catch { /* ignore */ }
  await applyWindowSize(size);
}

/** 以逻辑像素设置窗口大小并居中（全屏/无边框时忽略）。 */
export async function applyWindowSize(size: WindowSize): Promise<void> {
  if (!isDesktop()) return;
  const [w, h] = size.split("x").map((n) => Number(n));
  if (!(w > 0 && h > 0)) return;
  const { api, win } = await currentWindow();
  try { if (await win.isFullscreen()) return; } catch { /* ignore */ }
  await win.setSize(new api.LogicalSize(w, h));
  await win.center().catch(() => undefined);
}

/** 按当前设置应用窗口模式、大小与帧率限制；失败时只记日志，不打断设置页。 */
export async function applyDisplaySettings(settings: { displayMode: DisplayMode; windowSize: WindowSize; frameLimit: FrameLimit }): Promise<void> {
  applyFrameLimit(settings.frameLimit);
  if (!isDesktop()) return;
  try { await applyDisplayMode(settings.displayMode, settings.windowSize); } catch (error) { console.warn("[ciel] display settings", error); }
}

/* ----------------------------- 帧率限制 ----------------------------- */
/* 所有自绘动画都走 requestAnimationFrame，给 rAF 加一道节拍就能限制编辑器与菜单的帧率；vsync 不拦截。 */
const FIRST_ID = 1_000_000_000;
const EARLY_MS = 1.5;
let cap = 0;
let installed = false;
let scheduled = false;
let lastFrame = 0;
let nextId = FIRST_ID;
const queued = new Map<number, FrameRequestCallback>();
let nativeRequest: (cb: FrameRequestCallback) => number = () => 0;
let nativeCancel = (_id: number) => {};

export function frameCap(limit: FrameLimit): number {
  return /^\d+$/.test(limit) ? Number(limit) : 0;
}

function frameDue(now: number, last: number, fps: number): boolean {
  return fps <= 0 || last <= 0 || now - last >= 1000 / fps - EARLY_MS;
}

function pump(now: number): void {
  scheduled = false;
  if (!queued.size) return;
  if (!frameDue(now, lastFrame, cap)) {
    scheduled = true;
    nativeRequest(pump);
    return;
  }
  if (cap > 0) {
    const interval = 1000 / cap;
    lastFrame = lastFrame > 0 && now - lastFrame < interval * 2 ? lastFrame + interval : now;
  }
  const due = [...queued.values()];
  queued.clear();
  for (const callback of due) {
    try { callback(now); } catch (error) { queueMicrotask(() => { throw error; }); }
  }
}

function install(): void {
  installed = true;
  nativeRequest = window.requestAnimationFrame.bind(window);
  nativeCancel = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback: FrameRequestCallback): number => {
    const id = nextId++;
    queued.set(id, callback);
    if (!scheduled) { scheduled = true; nativeRequest(pump); }
    return id;
  };
  window.cancelAnimationFrame = (id: number): void => {
    if (id >= FIRST_ID) queued.delete(id);
    else nativeCancel(id);
  };
}

/** 应用帧率上限：vsync 不限制，数字为每秒最多画几帧。 */
export function applyFrameLimit(limit: FrameLimit): void {
  cap = frameCap(limit);
  lastFrame = 0;
  if (cap > 0 && !installed && typeof window !== "undefined") install();
}
