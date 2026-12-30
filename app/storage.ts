/** 统一的浏览器/桌面存储门面：业务层用逻辑键读写；落盘布局见 storageLayout.ts。 */
import { isCielStorageKey, STORAGE_KEYS, STORAGE_PREFIXES } from "./storageKeys";
import {
  parseLegacyStore,
  parseStorageFiles,
  serializeStorageFiles,
  STORAGE_LAYOUT_FILES,
  STORE_SCHEMA_VERSION,
  WEB_STORAGE_FILE_PREFIX,
  type StorageEntryMap,
} from "./storageLayout";

export { STORAGE_KEYS, STORAGE_PREFIXES } from "./storageKeys";

function storageAvailable(): boolean {
  try { return typeof localStorage !== "undefined" && localStorage !== null; } catch { return false; }
}

/* ------------------------------------------------------------------ *
 * 桌面（编译版）：默认数据根 = %APPDATA%\app.ciel.desktop\ciel_data/；旧版 exe 旁的 ciel_data 首次启动自动迁入；设置可迁到别处（Rust 负责指针与搬迁）。
 * 浏览器 Web 版：同一套规范化文件布局，但虚拟落在固定的 localStorage 命名空间 ciel_data/ 下。
 * 两者都在启动前把布局读回内存 Map；接口保持同步，桌面写入 200ms 防抖。
 * ------------------------------------------------------------------ */
let fileMode = false;
let webMode = false;
let store = new Map<string, string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let dirty = false;
let changeVersion = 0;
let flushInFlight: Promise<boolean> | null = null;
let desktopWriteError = "";
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let webFileCache: Record<string, string> = {};
let webManifest: WebManifest | null = null;
let webGenerationSeq = 0;
const PREVIOUS = "ciel_data.txn.previous";
let blocked = "";
/** B10：是否处于“另一个 Ciel 实例更新了磁盘数据”导致的暂停写入状态（与损坏/不可用等其他 blocked 区分）。 */
let conflict = false;
const storageChangeListeners = new Set<() => void>();
export const storageWarning = () => blocked || desktopWriteError;

/** 订阅存储冲突/只读状态变化（界面逃生条用）；返回取消订阅函数。 */
export function subscribeStorageChange(listener: () => void): () => void {
  storageChangeListeners.add(listener);
  return () => { storageChangeListeners.delete(listener); };
}
function notifyStorageChange(): void {
  for (const listener of [...storageChangeListeners]) { try { listener(); } catch { /* ignore listener errors */ } }
}
/** 桌面外部变更冲突（stale generation）后进入暂停写入；界面据此显示“导出内存 / 重新载入 / 放弃”逃生条。 */
export function hasStorageConflict(): boolean { return conflict; }
/** 当前是否处于只读（暂停写入）状态：损坏/备份失败/外部变更冲突都会置位。写回曲库前据此拦截，不绕过 blocked。 */
export function isStorageReadOnly(): boolean { return !!blocked; }
const damaged = "存储数据不完整，已暂停写入。请先备份数据并检查存储目录。";
/** 桌面 store 的乐观并发 token（manifest generation）；保存成功后更新，发现磁盘被别的实例更新时暂停写入。 */
let desktopGeneration: string | null = null;

function validFiles(files: Record<string,string>): boolean {
  try {
    const parsed = Object.fromEntries(STORAGE_LAYOUT_FILES.map(path => [path, JSON.parse(files[path])]));
    if (!Object.values(parsed).every(isRecord)) return false;
    if (parsed["meta.json"].app !== "Ciel" || parsed["meta.json"].schemaVersion !== STORE_SCHEMA_VERSION) return false;
    if (!isRecord(parsed["editor/bookmarks.json"].documents) || !isRecord(parsed["editor/versions.json"].documents)
      || !isRecord(parsed["editor/rate-diffs.json"].folders) || !isRecord(parsed["extra/entries.json"].entries)) return false;
    const { documents: charts = {} } = parsed["library/charts.json"];
    const { sets = [] } = parsed["library/projects.json"];
    if (!isRecord(charts) || !Object.values(charts).every(v => typeof v === "string") || !Array.isArray(sets)) return false;
    return sets.every(set => typeof set?.folder === "string" && Array.isArray(set.diffs)
      && set.diffs.every((d: {file:string}) => typeof d?.file === "string" && typeof charts[set.folder+"::"+d.file] === "string"));
  } catch { return false; }
}

// Synchronous callers require a single writer for the lifetime of a Web session.
async function claimWriter() {
  if (typeof window === "undefined" || typeof navigator === "undefined") return;
  if (!navigator.locks) { blocked = "浏览器不支持安全写入，请使用 localhost 或 HTTPS。"; return; }
  await new Promise<void>(resolve => {
    void navigator.locks.request("ciel-storage", { ifAvailable: true }, lock => {
      if (!lock) blocked = "另一个标签页正在使用 Ciel。请关闭它并刷新此页后再编辑。";
      resolve();
      if (lock) return new Promise<void>(release => window.addEventListener("pagehide", () => {
        blocked = "请刷新此页后再编辑。";
        release();
      }, { once: true }));
    }).catch(() => { blocked = damaged; resolve(); });
  });
}

/** Web 事务清单：把每个域文件映射到它的版本化 localStorage key；manifest 本身用单次 setItem 原子切换。 */
type WebManifest = { version: 1; generation: string; files: Record<string, string> };
const WEB_TXN_PREFIX = "ciel_data.txn/";
const WEB_TXN_MANIFEST = "ciel_data.txn.manifest";
const isLayoutPath = (path: string): boolean => (STORAGE_LAYOUT_FILES as readonly string[]).includes(path);
function parseWebManifest(raw: string | null): WebManifest | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<WebManifest> | null;
    if (!parsed || parsed.version !== 1 || typeof parsed.generation !== "string" || !parsed.files || typeof parsed.files !== "object") return null;
    const files: Record<string, string> = {};
    for (const [path, key] of Object.entries(parsed.files)) if (isLayoutPath(path) && typeof key === "string") files[path] = key;
    return Object.keys(files).length ? { version: 1, generation: parsed.generation, files } : null;
  } catch { return null; }
}

type TauriHost = { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
function tauriHost(): TauriHost | null {
  try {
    const host = (globalThis as unknown as { __TAURI_INTERNALS__?: TauriHost }).__TAURI_INTERNALS__;
    return host && typeof host.invoke === "function" ? host : null;
  } catch { return null; }
}

export function isFileStorageEnabled(): boolean { return fileMode; }
export function isWebStorageEnabled(): boolean { return webMode; }

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function stringRecord(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(value)) return out;
  for (const [key, item] of Object.entries(value)) if (typeof item === "string") out[key] = item;
  return out;
}

function entriesObject(): StorageEntryMap {
  return Object.fromEntries(store);
}

function legacyLocalEntries(all: boolean): StorageEntryMap {
  const out: StorageEntryMap = {};
  if (!storageAvailable()) return out;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key === null) continue;
      if (!all && !isCielStorageKey(key)) continue;
      if (key.startsWith(WEB_STORAGE_FILE_PREFIX)) continue;
      const value = localStorage.getItem(key);
      if (value !== null) out[key] = value;
    }
  } catch { /* storage unavailable */ }
  return out;
}

/* ------------------------------ 浏览器 Web 版（固定位置） ------------------------------ */
function readWebFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  webManifest = null;
  if (!storageAvailable()) return files;
  try {
    for (const slot of [WEB_TXN_MANIFEST, PREVIOUS]) {
      const manifest = parseWebManifest(localStorage.getItem(slot));
      if (!manifest) continue;
      const candidate: Record<string,string> = {};
      for (const path of STORAGE_LAYOUT_FILES) {
        const key = manifest.files[path];
        if (!key?.startsWith(WEB_TXN_PREFIX) || !key.endsWith("/"+path)) continue;
        const value = localStorage.getItem(key);
        if (value !== null) candidate[path] = value;
      }
      if (validFiles(candidate)) {
        webManifest = manifest;
        if (slot === PREVIOUS) blocked = "当前数据损坏，已读取上一版。请先导出备份，写入已暂停。";
        return candidate;
      }
    }
    if ([WEB_TXN_MANIFEST, PREVIOUS].some(key => localStorage.getItem(key) !== null)
      || Array.from({length:localStorage.length}, (_,i) => localStorage.key(i)).some(k => k?.startsWith(WEB_TXN_PREFIX))) {
      blocked = damaged;
      return {};
    }
    // 3) 旧平铺布局兼容：ciel_data/<path>。
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key === null || !key.startsWith(WEB_STORAGE_FILE_PREFIX)) continue;
      const value = localStorage.getItem(key);
      if (value !== null) files[key.slice(WEB_STORAGE_FILE_PREFIX.length)] = value;
    }
  } catch { blocked = damaged; }
  if (Object.keys(files).length && !validFiles(files)) blocked = damaged;
  return files;
}

/** 把内存条目事务式写成规范化 localStorage 文件：只把变化文件写成新版本 key，全部成功后再原子切换 manifest。 */
function persistWebFiles(): boolean {
  try {
    if (blocked) return false;
    if (!webManifest && localStorage.getItem(WEB_TXN_MANIFEST) !== null) return false;
    if (webManifest && (localStorage.getItem(WEB_TXN_MANIFEST) !== JSON.stringify(webManifest)
      || STORAGE_LAYOUT_FILES.some(p => localStorage.getItem(webManifest!.files[p]) !== webFileCache[p]))) {
      blocked = damaged;
      return false;
    }
    return publishWebFiles();
  } catch { return false; }
}

/** 真实浏览器配额错误（DOMException QuotaExceededError / 老 Firefox NS_ERROR_DOM_QUOTA_REACHED）。 */
function isQuotaFailure(error: unknown): boolean {
  const e = error as { name?: string; code?: number } | null;
  return !!e && (e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED" || e.code === 22 || e.code === 1014);
}

function publishWebFiles(): boolean {
  if (!storageAvailable()) return false;
  let files: Record<string, string>;
  try { files = serializeStorageFiles(entriesObject()); } catch { return false; }
  const previousRaw = localStorage.getItem(PREVIOUS);
  const retired = parseWebManifest(previousRaw);
  const existingKeys = webManifest?.files ?? {};
  const changes: { path: string; content: string }[] = [];
  for (const path of STORAGE_LAYOUT_FILES) {
    const content = files[path] ?? "";
    const key = existingKeys[path];
    if (webFileCache[path] === content && key && localStorage.getItem(key) === content) continue;
    changes.push({ path, content });
  }
  if (!changes.length) { webFileCache = files; return true; }
  const now = Date.now().toString(36).padStart(10, "0");
  webGenerationSeq += 1;
  const gen = "g-" + now + "-" + (globalThis.crypto?.randomUUID?.() ?? webGenerationSeq.toString(36).padStart(3, "0"));
  const newKeys: Record<string, string> = { ...existingKeys };
  const written: string[] = [];
  const manifest: WebManifest = { version: 1, generation: gen, files: newKeys };
  /** 配额临界时腾位删掉的值；若整次提交仍失败则尽量恢复，保证 localStorage 回到调用前。 */
  const evicted = new Map<string, string>();
  const evict = (key: string): void => {
    if (evicted.has(key)) return;
    try {
      const value = localStorage.getItem(key);
      if (value === null) return;
      localStorage.removeItem(key);
      evicted.set(key, value);
    } catch { /* ignore */ }
  };
  const freeSpace = (level: number): void => {
    const keep = new Set(Object.values(existingKeys));
    try {
      if (level >= 1) {
        // 先腾“前前代”的退休 key：它们不属于当前 manifest，失败回滚也不需要。
        for (const key of Object.values(retired?.files ?? {})) {
          if (key.startsWith(WEB_TXN_PREFIX) && !keep.has(key)) evict(key);
        }
        // 历史失败提交残留、当前 manifest 不再引用的代际 key。
        const stale: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key?.startsWith(WEB_TXN_PREFIX) && !keep.has(key)) stale.push(key);
        }
        for (const key of stale) evict(key);
      }
      if (level >= 2) {
        // 仍不够：连 PREVIOUS 后备快照一起腾出（当前 manifest 与其代际 key 完整，数据不丢）。
        if (retired) for (const key of Object.values(retired.files)) if (key.startsWith(WEB_TXN_PREFIX) && !keep.has(key)) evict(key);
        evict(PREVIOUS);
      }
    } catch { /* ignore */ }
  };
  const writeAll = (): void => {
    for (const change of changes) {
      const key = WEB_TXN_PREFIX + gen + "/" + change.path;
      if (localStorage.getItem(key) !== change.content) localStorage.setItem(key, change.content);
      if (!written.includes(key)) written.push(key);
      newKeys[change.path] = key;
    }
    if (webManifest) {
      const previousManifest = JSON.stringify(webManifest);
      if (localStorage.getItem(PREVIOUS) !== previousManifest) localStorage.setItem(PREVIOUS, previousManifest);
    }
    localStorage.setItem(WEB_TXN_MANIFEST, JSON.stringify(manifest));
  };
  let committed = false;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3 && !committed; attempt++) {
    try {
      writeAll();
      committed = true;
    } catch (error) {
      lastError = error;
      if (!isQuotaFailure(error) || attempt === 2) break;
      // B12：配额临界先腾旧代/退休 key（第二次再腾 PREVIOUS 后备），再重试写当前新代。
      freeSpace(attempt + 1);
    }
  }
  if (!committed) {
    for (const key of written) { try { localStorage.removeItem(key); } catch { /* ignore */ } }
    try {
      if (previousRaw === null) localStorage.removeItem(PREVIOUS);
      else localStorage.setItem(PREVIOUS, previousRaw);
    } catch { /* current manifest is still intact */ }
    for (const [key, value] of evicted) { try { localStorage.setItem(key, value); } catch { /* best effort */ } }
    console.warn("[ciel] web storage save failed", lastError);
    return false;
  }
  // 已提交：尽力清理不再被 manifest 引用的旧版本 key 与旧平铺文件（清理失败不影响正确性）。
  try {
    const referenced = new Set([...Object.values(newKeys), ...Object.values(existingKeys)]);
    for (const key of Object.values(retired?.files ?? {})) if (key.startsWith(WEB_TXN_PREFIX) && !referenced.has(key)) localStorage.removeItem(key);
    for (const path of STORAGE_LAYOUT_FILES) {
      const legacyKey = WEB_STORAGE_FILE_PREFIX + path;
      if (!referenced.has(legacyKey)) localStorage.removeItem(legacyKey);
    }
  } catch { /* ignore cleanup errors */ }
  webManifest = manifest;
  webFileCache = files;
  return true;
}

function initWebStorage(): void {
  webMode = true;
  if (!storageAvailable()) { blocked = damaged; return; }
  const files = readWebFiles();
  if (Object.keys(files).length > 0) {
    webFileCache = files;
    store = new Map(Object.entries(parseStorageFiles(files)));
    return;
  }
  // 首次升级：旧散键（ciel.* / ciel-editor:*）迁进规范化文件；成功写完后清掉旧散键。
  const oldKeys: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key !== null && isCielStorageKey(key) && !key.startsWith(WEB_STORAGE_FILE_PREFIX)) oldKeys.push(key);
    }
  } catch { /* ignore */ }
  const migrated = legacyLocalEntries(false);
  store = new Map(Object.entries(migrated));
  if (persistWebFiles()) {
    try { for (const key of oldKeys) localStorage.removeItem(key); } catch { /* keep old keys as backup */ }
  }
}

/* ------------------------------ 桌面版（可改位置） ------------------------------ */
export async function initDesktopStorage(): Promise<void> {
  if (fileMode || webMode) return;
  const host = tauriHost();
  if (!host?.invoke) { await claimWriter(); initWebStorage(); return; }
  let loaded: unknown = null;
  try {
    loaded = await host.invoke("ciel_store_load");
  } catch (error) {
    fileMode = true; blocked = damaged;
    const message = String(error);
    if (/^store-(pointer|unavailable|migration|format|backup):/.test(message)) {
      // Abort before mounting the library or attempting first-run migration.
      throw new Error(message);
    }
    console.warn("[ciel] desktop store load failed", error);
    return;
  }
  fileMode = true;
  const files = isRecord(loaded) ? stringRecord(loaded.files) : {};
  const legacyRaw = isRecord(loaded) && typeof loaded.legacy === "string" ? loaded.legacy : null;
  desktopGeneration = isRecord(loaded) && typeof loaded.generation === "string" ? loaded.generation : null;
  // G2：升级前备份失败时 Rust 仍返回已读数据并带 backupError；进入只读模式（仍可读取/导出），不中止启动。
  const backupError = isRecord(loaded) && typeof loaded.backupError === "string" ? loaded.backupError : "";
  if (files["meta.json"]) {
    let meta: { schemaVersion?: unknown } | null = null;
    try { meta = JSON.parse(files["meta.json"]); } catch { meta = null; }
    // Corrupt meta.json is damage (handled by the blocked/export path below), not an incompatible format.
    if (meta && meta.schemaVersion !== STORE_SCHEMA_VERSION) throw new Error("store-format:meta.json");
  }
  if (Object.keys(files).length && !validFiles(files)) blocked = damaged;
  if (backupError && !blocked) blocked = "升级前备份写入失败，已进入只读模式。请检查数据目录的磁盘空间与写入权限，可先在设置里导出备份，修复后重启。";
  let entries: StorageEntryMap | null = null;
  let needsFlush = false;
  if (Object.keys(files).length > 0) entries = parseStorageFiles(files);
  if (entries === null) {
    const legacy = parseLegacyStore(legacyRaw);
    if (legacyRaw !== null && !legacy) blocked = damaged;
    if (legacy) { entries = legacy; needsFlush = true; }
  }
  if (entries === null) {
    // 首次升级/首次启动：先接管旧的 localStorage（原内容先留着当备份，不删），随后写成规范化文件。
    entries = legacyLocalEntries(true);
    needsFlush = true;
  }
  store = new Map(Object.entries(entries));
  if (needsFlush && !blocked) scheduleFlush();
  // 关窗/切后台时尽量落盘（写操作本来就有 200ms 防抖）。
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", () => { void flushDesktopStorage(); });
    window.addEventListener("beforeunload", () => { void flushDesktopStorage(); });
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") void flushDesktopStorage(); });
    }
  }
}

function scheduleFlush(): void {
  dirty = true;
  changeVersion += 1;
  if (!fileMode || flushTimer !== null) return;
  flushTimer = setTimeout(() => { flushTimer = null; void flushDesktopStorage(); }, 200);
}

/** 桌面写入失败（磁盘满/权限/杀软占用等）后自动退避重试，成功后清除告警。 */
function scheduleDesktopRetry(): void {
  if (retryTimer !== null) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (fileMode && dirty && !blocked) void flushDesktopStorage();
  }, 2500);
}

/** 同一时刻只允许一笔桌面提交；写到一半来的新修改会在本轮返回后作为下一批继续写，绝不并发覆盖。 */
async function writeDesktopSnapshots(): Promise<boolean> {
  while (dirty) {
    dirty = false;
    const version = changeVersion;
    const files = serializeStorageFiles(entriesObject());
    const host = tauriHost();
    try {
      if (!host?.invoke) throw new Error("no host");
      const saved: unknown = await host.invoke("ciel_store_save", { files, expectedGeneration: desktopGeneration });
      if (typeof saved === "string") desktopGeneration = saved;
      desktopWriteError = "";
    } catch (error) {
      const message = String(error);
      if (message.includes("store-external-change")) {
        // Another Ciel instance updated the store after we loaded it; never overwrite its data.
        blocked = "另一个 Ciel 实例已更新了数据，已暂停写入以避免覆盖。可导出当前内存数据，或重新载入磁盘数据。";
        conflict = true;
        notifyStorageChange();
        console.warn("[ciel] desktop store conflict", error);
        return false;
      }
      dirty = true;
      desktopWriteError = "存储写入失败，正在自动重试。请检查磁盘空间与数据目录权限。";
      console.warn("[ciel] desktop store save failed", error);
      scheduleDesktopRetry();
      return false;
    }
    // 提交期间又有写入：保留 dirty，下一轮提交最新快照；本次调用返回前会把最新批也写完。
    if (changeVersion !== version) dirty = true;
  }
  return true;
}

/** 立刻把内存里的规范化文件事务式写进数据根目录（新代全量落盘校验 → manifest 原子切换）。 */
export async function flushDesktopStorage(): Promise<boolean> {
  if (!fileMode) return false;
  if (flushTimer !== null) { clearTimeout(flushTimer); flushTimer = null; }
  if (blocked) return false;
  if (!dirty && !flushInFlight) return true;
  if (!flushInFlight) {
    const run = writeDesktopSnapshots();
    flushInFlight = run;
    try { return await run; } finally { if (flushInFlight === run) flushInFlight = null; }
  }
  const ok = await flushInFlight;
  if (!ok) return false;
  if (dirty) return flushDesktopStorage();
  return true;
}

/** 等当前存储介质确认落盘：桌面等事务提交；Web/旧内存模式同步写已确认。 */
export async function flushStorage(): Promise<boolean> {
  if (fileMode) return flushDesktopStorage();
  return true;
}

/** B10：外部变更冲突后的逃生口——重新读取磁盘数据替换内存并恢复可写；调用方随后刷新界面。成功返回 true。
 *  不覆盖磁盘；失败时保持只读与内存数据，可先导出备份再重试。 */
export async function reloadDesktopStorage(): Promise<boolean> {
  if (!fileMode) return false;
  const host = tauriHost();
  if (!host?.invoke) return false;
  try {
    const loaded: unknown = await host.invoke("ciel_store_load");
    if (!isRecord(loaded)) return false;
    // 重载时磁盘版本仍备份失败：必须保留只读保护，不能清掉 blocked 放行写入（复审建议）。
    if (typeof loaded.backupError === "string" && loaded.backupError) return false;
    const files = stringRecord(loaded.files);
    if (!Object.keys(files).length || !validFiles(files)) return false;
    const entries = parseStorageFiles(files);
    desktopGeneration = isRecord(loaded) && typeof loaded.generation === "string" ? loaded.generation : null;
    store = new Map(Object.entries(entries));
    if (flushTimer !== null) { clearTimeout(flushTimer); flushTimer = null; }
    if (retryTimer !== null) { clearTimeout(retryTimer); retryTimer = null; }
    dirty = false;
    changeVersion += 1;
    desktopWriteError = "";
    blocked = "";
    conflict = false;
    notifyStorageChange();
    return true;
  } catch { return false; }
}

export function readStorage(key: string): string | null {
  if (fileMode || webMode) return store.get(key) ?? null;
  if (!storageAvailable()) return null;
  try { return localStorage.getItem(key); } catch { return null; }
}

/* ---- B11：同步批量事务：把多键 writeStorage/removeStorage 合并为一次持久化发布，失败整批回滚 ---- */
let batchDepth = 0;
let batchPrevious: Map<string, string | undefined> | null = null;
let batchTouched: string[] = [];
/** 旧 localStorage 模式（未进入 fileMode/webMode）的批量事务直接操作 localStorage，失败时按快照回滚。 */
let legacyBatch = false;
let legacyBatchFailed = false;

function legacyRead(key: string): string | undefined {
  if (!storageAvailable()) return undefined;
  try { const value = localStorage.getItem(key); return value === null ? undefined : value; } catch { return undefined; }
}

function rememberForBatch(key: string): void {
  if (batchDepth === 0 || !batchPrevious || batchPrevious.has(key)) return;
  batchPrevious.set(key, legacyBatch ? legacyRead(key) : store.get(key));
  batchTouched.push(key);
}

function rollbackBatch(): void {
  if (!batchPrevious) return;
  for (let i = batchTouched.length - 1; i >= 0; i--) {
    const key = batchTouched[i];
    const previous = batchPrevious.get(key);
    if (legacyBatch) {
      try {
        if (previous === undefined) localStorage.removeItem(key);
        else localStorage.setItem(key, previous);
      } catch { /* best effort */ }
    } else if (previous === undefined) store.delete(key); else store.set(key, previous);
  }
  batchPrevious = null;
  batchTouched = [];
}

/**
 * B11：把一组同步存储改动合并成一次提交。mutator 里照常调用 writeStorage/removeStorage：
 * - Web：整批只 publishWebFiles 一次（一代 manifest），多键变更原子生效或整批回滚；
 * - 桌面/仅内存：整批只 scheduleFlush 一次；
 * - mutator 返回 false 或抛错、持久化失败时，内存条目全部恢复为调用前的值并返回 false。
 * 嵌套调用会并入外层批次。
 */
export function batchStorage(mutate: () => boolean | void): boolean {
  if (batchDepth > 0) {
    batchDepth += 1;
    try { return mutate() !== false; } finally { batchDepth -= 1; }
  }
  if (blocked) return false;
  if (!fileMode && !webMode) {
    // 旧 localStorage 模式：readStorage/writeStorage 都直达 localStorage，不能假借内存 store 批量提交。
    if (!storageAvailable()) return false;
    batchDepth = 1;
    legacyBatch = true;
    legacyBatchFailed = false;
    batchPrevious = new Map();
    batchTouched = [];
    try {
      const result = mutate();
      if (result === false || legacyBatchFailed) { rollbackBatch(); return false; }
      return true;
    } catch {
      rollbackBatch();
      return false;
    } finally {
      batchDepth = 0;
      legacyBatch = false;
      legacyBatchFailed = false;
      batchPrevious = null;
      batchTouched = [];
    }
  }
  batchDepth = 1;
  batchPrevious = new Map();
  batchTouched = [];
  try {
    if (mutate() === false) { rollbackBatch(); return false; }
    let ok = true;
    if (fileMode) scheduleFlush();
    else if (webMode) {
      try { ok = persistWebFiles(); } catch { ok = false; }
    }
    if (!ok) rollbackBatch();
    return ok;
  } catch {
    rollbackBatch();
    return false;
  } finally {
    batchDepth = 0;
    batchPrevious = null;
    batchTouched = [];
  }
}

export function writeStorage(key: string, value: string): boolean {
  if (blocked) return false;
  if (batchDepth > 0) {
    rememberForBatch(key);
    if (legacyBatch) {
      if (!storageAvailable()) { legacyBatchFailed = true; return false; }
      try { localStorage.setItem(key, value); return true; } catch { legacyBatchFailed = true; return false; }
    }
    store.set(key, value);
    return true;
  }
  if (fileMode) { store.set(key, value); scheduleFlush(); return true; }
  if (webMode) {
    const previous = store.get(key);
    store.set(key, value);
    if (persistWebFiles()) return true;
    if (previous === undefined) store.delete(key); else store.set(key, previous);
    return false;
  }
  if (!storageAvailable()) return false;
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}

export function removeStorage(key: string): boolean {
  if (blocked) return false;
  if (batchDepth > 0) {
    rememberForBatch(key);
    if (legacyBatch) {
      if (!storageAvailable()) { legacyBatchFailed = true; return false; }
      try { localStorage.removeItem(key); return true; } catch { legacyBatchFailed = true; return false; }
    }
    store.delete(key);
    return true;
  }
  if (fileMode) { if (store.delete(key)) scheduleFlush(); return true; }
  if (webMode) {
    const previous = store.get(key);
    if (previous === undefined) return true;
    store.delete(key);
    if (persistWebFiles()) return true;
    if (previous !== undefined) store.set(key, previous);
    return false;
  }
  if (!storageAvailable()) return false;
  try { localStorage.removeItem(key); return true; } catch { return false; }
}

export function readJSON<T>(key: string, fallback: T): T {
  const raw = readStorage(key);
  if (raw === null) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}

export function writeJSON(key: string, value: unknown): boolean {
  try { return writeStorage(key, JSON.stringify(value)); } catch { return false; }
}

/** 列出全部逻辑存储条目（备份导出用）。 */
export function listStorageEntries(): { key: string; value: string }[] {
  if (fileMode || webMode) return [...store.entries()].map(([key, value]) => ({ key, value }));
  const out: { key: string; value: string }[] = [];
  if (!storageAvailable()) return out;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key === null) continue;
      const value = localStorage.getItem(key);
      if (value !== null) out.push({ key, value });
    }
  } catch { /* storage unavailable */ }
  return out;
}

// Publish project bodies and index in one snapshot. Refuse overlapping transactions.
let committing = false;
export async function commitEntries(entries: [string,string][], removeKeys: readonly string[] = []): Promise<boolean> {
  if (blocked || committing || (!fileMode && !webMode)) return false;
  committing = true;
  const written = new Set(entries.map(([key]) => key));
  const removed = [...new Set(removeKeys)].filter((key) => !written.has(key));
  const previous = [
    ...entries.map(([key]) => [key, store.get(key)] as const),
    ...removed.map((key) => [key, store.get(key)] as const),
  ];
  let ok = false;
  try {
    for (const [key,value] of entries) store.set(key,value);
    for (const key of removed) store.delete(key);
    const files = serializeStorageFiles(entriesObject());
    if (!validFiles(files)) return false;
    if (entries.some(([key]) => key === STORAGE_KEYS.localCharts || key === STORAGE_KEYS.localProjects)) {
      const recovered = parseStorageFiles(files);
      for (const key of [STORAGE_KEYS.localCharts, STORAGE_KEYS.localProjects]) {
        const raw = store.get(key);
        if (raw !== undefined && JSON.stringify(JSON.parse(raw)) !== recovered[key]) return false;
      }
    }
    if (webMode) ok = persistWebFiles();
    else { scheduleFlush(); ok = await flushDesktopStorage(); }
    return ok;
  } catch { return false; } finally {
    if (!ok) for (const [key,value] of previous) {
      if (value === undefined) store.delete(key);
      else store.set(key,value);
    }
    committing = false;
  }
}
