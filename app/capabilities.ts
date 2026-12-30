/**
 * 运行环境能力层：曲库、谱面、资源 URL。
 * - 纯 Web：沿用 Vite dev 的 `api/songs`、`api/info`、`api/chart` 与相对 `api/assets/...` 地址，行为不变。
 * - 桌面壳（Tauri，window.__TAURI_INTERNALS__ 存在）：改走 Rust 命令和只读 `ciel://` 资源协议，
 *   命令返回的 audio / cover / bg 已是可加载的完整 URL，不再硬编码 `/api/assets/...`。
 */
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { SetSource, SongSet } from "./contracts/model";
import { translateApp, type AppMessageKey } from "./i18n";

export function openChartText(text: string): Promise<void> {
  return invoke("ciel_open_chart_text", { text });
}
import { getAppLanguage } from "../shared/language";
import { readLocalChartText, writeLocalChartText } from "./projectRepository";

const tr = (key: AppMessageKey, params?: Record<string, string | number>): string => translateApp(getAppLanguage(), key, params);

export type LibraryInfo = { root: string };
export type ChartDoc = { folder: string; file: string; text: string };

/** Tauri webview 注入的全局对象；纯 Web 下不存在。 */
function tauriWindow(): (Window & { __TAURI_INTERNALS__?: unknown }) | null {
  return typeof window === "undefined" ? null : (window as Window & { __TAURI_INTERNALS__?: unknown });
}

/** 当前是否运行在 Ciel 桌面壳中。 */
export function isDesktop(): boolean {
  return tauriWindow()?.__TAURI_INTERNALS__ != null;
}

function asError(e: unknown): Error {
  return e instanceof Error ? e : new Error(String(e));
}

function keepPlayableSets(data: unknown, label: string): SongSet[] {
  if (!Array.isArray(data)) throw new Error(tr("cap.notSongList", { label }));
  return (data as SongSet[]).filter((s) => s && Array.isArray(s.diffs) && s.diffs.length > 0);
}

async function fetchWebLibrary(): Promise<SongSet[]> {
  const res = await fetch("api/songs", { cache: "no-store" });
  if (!res.ok) throw new Error(tr("cap.songsHttp", { status: res.status }));
  const data: unknown = await res.json();
  return keepPlayableSets(data, tr("cap.labelSongs"));
}

export type LibraryScanProgress = { scanned: number; total: number };

type ScanStep = { sets: SongSet[]; scanned: number; total: number; done: boolean; pending: boolean };

/**
 * 让出主线程给 React 渲染/输入：ms=0 用 MessageChannel 的宏任务（不像 setTimeout 那样被浏览器节流/对齐到 ~4–15ms，
 * 否则上千批的拉取会被拖成好几秒）；需要等待后台线程时用 ms>0 的定时器。
 */
const yieldToUi = (ms = 0) => new Promise<void>((resolve) => {
  if (ms > 0 || typeof MessageChannel === "undefined") { setTimeout(resolve, ms); return; }
  const channel = new MessageChannel();
  channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
  channel.port2.postMessage(0);
});

/**
 * 读取曲库。桌面端分批拉取（后台线程扫描，每批最多 SCAN_BATCH_SIZE 套），每批之间让出主线程，
 * 扫一批就交一批给界面渲染，大曲库不会一次性扫完卡住；纯 Web 仍是一次 fetch。signal 取消时返回 null。
 * 桌面端默认读扫描缓存（不碰磁盘，启动秒开）；options.refresh 为 true 时（手动重新扫描）才做
 * 指纹比对，只重读有变化的目录。refresh 在纯 Web 下忽略。
 */
export async function scanLibrary(
  root: string | undefined,
  onBatch: (sets: SongSet[], progress: LibraryScanProgress) => void,
  signal?: AbortSignal,
  options?: { refresh?: boolean },
): Promise<SongSet[] | null> {
  if (!isDesktop()) {
    const list = await fetchWebLibrary();
    if (signal?.aborted) return null;
    onBatch(list, { scanned: list.length, total: list.length });
    return list;
  }
  let scanId: number;
  try {
    scanId = (await invoke<{ scanId: number }>("ciel_scan_start", { root: root ?? null, refresh: options?.refresh === true })).scanId;
  } catch (e) {
    throw asError(e);
  }
  let cancelled = false;
  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    void invoke("ciel_scan_cancel", { scanId }).catch(() => {});
  };
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();
  const all: SongSet[] = [];
  try {
    for (;;) {
      if (signal?.aborted) return null;
      const step = await invoke<ScanStep>("ciel_scan_next", { scanId });
      if (signal?.aborted) return null;
      if (step.pending) { await yieldToUi(8); continue; }
      const batch = step.sets.length ? keepPlayableSets(step.sets, tr("cap.labelDesktop")) : [];
      if (batch.length) all.push(...batch);
      onBatch(batch, { scanned: step.scanned, total: step.total });
      if (step.done) return all;
      await yieldToUi();
    }
  } catch (e) {
    if (signal?.aborted) return null;
    throw asError(e);
  } finally {
    signal?.removeEventListener("abort", cancel);
    cancel();
  }
}

/** 读取完整曲库列表（编辑器兜底等一次性调用方）；桌面端同样走分批扫描，不阻塞主线程。纯 Web 忽略 root。 */
export async function loadLibrary(root?: string): Promise<SongSet[]> {
  if (!isDesktop()) return fetchWebLibrary();
  const list = await scanLibrary(root, () => {});
  return list ?? [];
}

/** 曲库信息（当前根目录，用于面包屑展示）。桌面端为绝对路径。 */
export async function loadLibraryInfo(): Promise<LibraryInfo> {
  if (isDesktop()) {
    try {
      return await invoke<LibraryInfo>("ciel_library_info");
    } catch (e) {
      throw asError(e);
    }
  }
  const res = await fetch("api/info");
  if (!res.ok) throw new Error(tr("cap.infoHttp", { status: res.status }));
  return (await res.json()) as LibraryInfo;
}

/** 写入单个难度的本地 .osu 文本；存储失败抛错，由调用方处理。 */
export async function storeLocalChart(folder: string, file: string, text: string): Promise<void> {
  writeLocalChartText(folder, file, text);
}

/** 桌面编辑器保存：把多个难度的 .osu 文本写回当前曲库根下对应曲目文件夹的原文件（不是 Ciel 内部项目副本）。 */
/** exclusive=true 表示这是新建文件（如新 Rate）：目标已存在时后端拒绝覆盖，整批不落盘。 */
export type LibraryChartWrite = { folder: string; file: string; text: string; exclusive?: boolean };
export type LibraryAssetWrite = { folder: string; name: string; dataUrl: string };
export type LibraryBaseline = { root: string; folder: string; versions: Record<string, string> };

export async function captureLibraryBaseline(folder: string): Promise<LibraryBaseline> {
  return invoke<LibraryBaseline>("ciel_library_baseline", { folder });
}

export async function saveLibraryProject(base: LibraryBaseline, charts: readonly LibraryChartWrite[], assets: readonly LibraryAssetWrite[]): Promise<void> {
  if (!isDesktop()) throw new Error(tr("cap.noText"));
  try {
    await invoke("ciel_save_library_project", { base, charts, assets });
  } catch (e) {
    throw asError(e);
  }
}

/** 只读本地项目里的 .osu 文本；没有时抛错（本地项目不能悄悄回退去读同名曲库原谱）。 */
export async function loadLocalChart(folder: string, file: string): Promise<string> {
  const local = readLocalChartText(folder, file);
  if (local === null) throw new Error(tr("cap.noText"));
  return local;
}

/** 只读当前曲库根里的 .osu 文本（按打开的来源固定读取，不再本地优先）。桌面端 invoke 不支持 AbortSignal，signal 只作用于 Web fetch；调用方仍用 alive 标志丢弃过期结果。 */
export async function loadLibraryChart(folder: string, file: string, signal?: AbortSignal): Promise<string> {
  if (isDesktop()) {
    let body: { text?: unknown } | null;
    try {
      body = await invoke<{ text?: unknown } | null>("ciel_load_chart", { folder, file });
    } catch (e) {
      throw asError(e);
    }
    if (typeof body?.text !== "string") throw new Error(tr("cap.noText"));
    return body.text;
  }
  const res = await fetch("api/chart?folder=" + encodeURIComponent(folder) + "&file=" + encodeURIComponent(file), { signal });
  const body = (await res.json().catch(() => null)) as { text?: unknown; error?: unknown } | null;
  if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : "HTTP " + res.status);
  if (typeof body?.text !== "string") throw new Error(tr("cap.noText"));
  return body.text;
}

/** 按谱面集来源选择读取通道：library 只读曲库根；local（及来源不明确）只读本地存储。 */
export function loadChartFor(source: SetSource | undefined, folder: string, file: string, signal?: AbortSignal): Promise<string> {
  return source?.kind === "library" ? loadLibraryChart(folder, file, signal) : loadLocalChart(folder, file);
}

/** 旧式「本地优先、再曲库」读取（兼容仍在用的非身份调用方）。新代码按来源使用 loadChartFor。 */
export async function loadChart(folder: string, file: string, signal?: AbortSignal): Promise<string> {
  const local = readLocalChartText(folder, file);
  if (local !== null) return local;
  return loadLibraryChart(folder, file, signal);
}

/** 本地绝对路径（Windows 盘符路径或 UNC 路径）。 */
const LOCAL_ABS_PATH = /^(?:[a-zA-Z]:[\\/]|\\\\)/;

/**
 * 把曲库字段变为可加载 URL：
 * - 桌面端：完整 URL（命令返回的 http://ciel.localhost/... 等）原样返回；裸的本地绝对路径经 convertFileSrc(path, "ciel") 转换。
 * - 纯 Web：保持原规则（已是 scheme / 协议相对 / 绝对路径的原样返回，其它相对路径补前导 "/"）。
 */
export function assetUrl(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  if (value === "") return "";
  if (isDesktop() && LOCAL_ABS_PATH.test(value)) return convertFileSrc(value, "ciel");
  if (/^(?:data:|[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(value)) return value;
  return "/" + value;
}

/**
 * 桌面端「检测 BPM」：对曲库内某个 audio URL 对应的音频文件估一个整首单一 BPM / offset。
 * 传 `bpm` 时按这个已知 BPM 只算 offset（不重新估 BPM）。
 */
export async function detectBpm(audioUrl: string, bpm?: number): Promise<{ bpm: number; offsetMs: number }> {
  if (!isDesktop()) throw new Error("detect-bpm-desktop-only");
  const res = await invoke<{ bpm?: unknown; offsetMs?: unknown }>("ciel_detect_bpm", { audioUrl, bpm: bpm ?? null });
  const detectedBpm = Number(res?.bpm);
  const offsetMs = Number(res?.offsetMs);
  if (!Number.isFinite(detectedBpm) || !Number.isFinite(offsetMs)) throw new Error("detect-bpm-bad-result");
  return { bpm: detectedBpm, offsetMs };
}

/** Desktop only: show a native folder picker for the library directory. Web returns null. */
export async function pickLibraryFolder(): Promise<string | null> {
  if (!isDesktop()) return null;
  const picked = await open({ directory: true, multiple: false, title: tr("cap.pickTitle") });
  return typeof picked === "string" && picked.length > 0 ? picked : null;
}
