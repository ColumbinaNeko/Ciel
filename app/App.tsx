import { AboutDialog } from "./AboutDialog";
import { ExitDialog } from "../shared/ExitDialog";
import { composing, controlOwnsKey, isTextEntryTarget } from "../shared/keyboardScope";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import type { SongSet, Diff } from "../main/types";
import { translateApp, useAppLanguage, type AppMessageKey } from "./i18n";
import { useCollections } from "./hooks/useCollections";
import { useVirtualRows } from "./hooks/useVirtualRows";
import { DesktopWindowGuard } from "./DesktopWindowGuard";
import { useLibraryFilters, type View, type SortChoice } from "./hooks/useLibraryFilters";
import { useProjectActions } from "../main/mapping/useProjectActions";
import { commitLocalProjects, loadLocalProjects } from "../main/mapping/localProjects";
import { media } from "../media";
import { PlayerBar } from "../main/player/PlayerBar";
import { loadCielSettings, updateCielSettings, useCielSettings } from "../shared/settings";
import LibraryPalette from "./LibraryPalette";
import type { LibraryCommand } from "./libraryCommands";
import { libraryActionForCode } from "./libraryKeybinds";
import { SideNav } from "../main/shell/SideNav";
import MappingPage from "../main/mapping/MappingPage";
import Inspector, { InspectorToggle, type InspectorMode } from "../main/inspector";
import { StorageEscapeBanner } from "./StorageEscapeBanner";
import { isStorageReadOnly } from "./storage";
import { useRelay, type RelayInput } from "../editor/hooks/useRelay";
import { isDesktop, loadChartFor, loadLibraryChart, loadLibraryInfo, pickLibraryFolder, scanLibrary, saveLibraryProject, type LibraryAssetWrite } from "./capabilities";
import { hashLibraryRoot, migrateLegacyKeys, resolveWriteBackTarget, setKey, tagLibrarySets, tagLocalSets } from "./setIdentity";
import { isTargetOsuFile, makeRateFileName } from "../shared/chartFile";
import { clearSavedLibraryRoot, loadSavedLibraryRoot, saveLibraryRoot } from "./libraryRoot";
import { flushStorage } from "./storage";
import { loadRecentPlayed, loadRecentEdits, rememberPlayed, rememberEdit, saveRecentPlayed, saveRecentEdits, type RecentPlayedEntry, type RecentEdits } from "./recentActivity";
import { destroyDesktopWindow } from "./desktopWindow";
import { installSettingsMediaSync } from "./settingsMedia";
import { applyDisplaySettings } from "./displaySettings";
import type { MediaTrack } from "../media";
import { Cover } from "../main/Cover";
import { buildSongIndex, buildImportedSongSets, mergeImportedSets, MAX_OSU_BYTES } from "../main/library";
import type { OsuImportFile, ImportSkipped } from "../main/library";
import { PlaylistPicker, type PickerAnchor } from "../main/PlaylistPicker";
import { createPlaylist, renamePlaylist, deletePlaylist, addFolderToPlaylist, toggleFolderInPlaylist, removeFolderFromPlaylist, nextPlaylistName } from "../main/playlists";
import type { Playlist } from "../main/playlists";
import "../main/styles.css";

const EditorShell = lazy(() => import("../editor"));
const SettingsPage = lazy(() => import("../main/settings/SettingsPage"));

type Notice = { kind: "ok" | "error" | "info"; text: string };
type PickedFile = { file: File; path: string };
type DropEntry = { entry: FileSystemEntry; path: string };
type PickerState = PickerAnchor & { key: string; folder: string; title: string };
const MAX_DROP_FILES = 3000;
/** 扫描批次合并提交间隔：后台扫得快也按这个节奏刷新列表，避免每批都重算整张索引/重绘长列表。 */
const SCAN_FLUSH_MS = 150;
/** 网格布局每页渲染数量：一次性渲染 2000+ 张大卡片太慢，先铺这一批，点“显示更多”再追加。 */
const GRID_PAGE = 120;

function toTrack(set: SongSet, diff?: Diff): MediaTrack {
  return {
    id: diff ? set.folder + "::" + diff.file : set.folder,
    assetId: set.folder,
    title: set.title,
    artist: set.artist,
    audioUrl: diff?.audio || set.audio,
    coverUrl: diff?.bg ?? set.cover,
    rate: diff?.rate,
    previewTimeMs: diff?.previewTimeMs ?? undefined,
    setKey: setKey(set),
  };
}


function fmt(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

function fmtDate(ms: number) {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}

/** 把拖放的 DataTransfer 同步取出为文件或目录条目（DataTransfer 在事件返回后失效，必须先取）。 */
function collectDropEntries(dt: DataTransfer | null): { entries: DropEntry[]; files: PickedFile[] } {
  const entries: DropEntry[] = [];
  const files: PickedFile[] = [];
  if (dt && dt.items && dt.items.length > 0) {
    for (let i = 0; i < dt.items.length; i++) {
      const item = dt.items[i];
      if (item.kind !== "file") continue;
      let entry: FileSystemEntry | null = null;
      try { entry = typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null; } catch { entry = null; }
      if (entry) { entries.push({ entry, path: entry.name }); continue; }
      const file = item.getAsFile();
      if (file) files.push({ file, path: file.name });
    }
  }
  if (entries.length === 0 && files.length === 0 && dt && dt.files) {
    for (let i = 0; i < dt.files.length; i++) { const file = dt.files[i]; files.push({ file, path: file.name }); }
  }
  return { entries, files };
}

/** 展开拖入的目录（不递归读内容，只收集文件条目；最多 MAX_DROP_FILES 个）。 */
async function readDroppedEntries(entries: DropEntry[], files: PickedFile[]): Promise<PickedFile[]> {
  const out: PickedFile[] = files.slice();
  const walk = async (entry: FileSystemEntry, path: string): Promise<void> => {
    if (out.length >= MAX_DROP_FILES) return;
    if (entry.isFile) {
      const file = await new Promise<File | null>((resolve) => {
        try { (entry as FileSystemFileEntry).file((f) => resolve(f), () => resolve(null)); } catch { resolve(null); }
      });
      if (file) out.push({ file, path });
      return;
    }
    if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      // readEntries 每次最多返回 100 项，要循环读到空批次为止。
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve) => {
          try { reader.readEntries((list) => resolve(list), () => resolve([])); } catch { resolve([]); }
        });
        if (batch.length === 0) break;
        for (const child of batch) { await walk(child, path + "/" + child.name); if (out.length >= MAX_DROP_FILES) return; }
      }
    }
  };
  for (const { entry, path } of entries) { await walk(entry, path); if (out.length >= MAX_DROP_FILES) break; }
  return out;
}

/** D8：App 只关心曲目身份 / 是否播放中 / 时长；用稳定的派生视图订阅，positionMs 等高频字段变化不再重渲整棵 App 树。 */
type AppMediaView = { track: MediaTrack | null; playing: boolean; durationMs: number };
let appMediaViewCache: AppMediaView | null = null;
function appMediaView(): AppMediaView {
  const s = media.getSnapshot();
  const c = appMediaViewCache;
  if (c && c.track === s.track && c.playing === s.playing && c.durationMs === s.durationMs) return c;
  appMediaViewCache = { track: s.track, playing: s.playing, durationMs: s.durationMs };
  return appMediaViewCache;
}
const subscribeAppMedia = (cb: () => void) => media.subscribe(cb);

export default function App() {
  const appLang = useAppLanguage();
  const tr = (key: AppMessageKey, params?: Record<string, string | number>) => translateApp(appLang, key, params);
  // 视图 / 布局标签与纯 Web 提示依赖当前语言，放在组件内用 tr 计算。
  const VIEWS: [View, string][] = [["packs", tr("library.packs")], ["artists", tr("library.artists")], ["songs", tr("library.playlists")], ["queue", tr("library.queue")], ["recent", tr("library.recent")]];
  const LAYOUTS: ["detailed" | "compact" | "grid", string][] = [["detailed", tr("layout.detailed")], ["compact", tr("layout.compact")], ["grid", tr("layout.grid")]];
  const replaceDirTip = tr("library.replaceDirTip");
  // 远端曲库（dev 的 api/songs）与浏览器内导入的谱面分开存：重新扫描只刷新远端，导入的曲目保留。
  const [remoteSets, setRemoteSets] = useState<SongSet[]>([]);
  const [localSets, setLocalSets] = useState<SongSet[]>(() => tagLocalSets(loadLocalProjects()));
  const sets = useMemo(() => [...remoteSets, ...localSets], [remoteSets, localSets]);
  /** 当前曲库根指纹（由扫描时的实际根算出）；写回前必须与集合来源指纹一致。 */
  const libraryIdRef = useRef("");
  /** 按身份键查集合：两个同名目录/文件的本地项目与曲库谱面不会互相顶替。 */
  const setByKey = useMemo(() => new Map(sets.map((item) => [setKey(item), item])), [sets]);
  const [scan, setScan] = useState<"idle" | "loading" | "ok" | "error">("idle");
  const [scanError, setScanError] = useState("");
  const [scanProgress, setScanProgress] = useState<{ scanned: number; total: number } | null>(null);
  const [gridShown, setGridShown] = useState(GRID_PAGE);
  const [recentPlayed, setRecentPlayed] = useState<RecentPlayedEntry[]>(() => loadRecentPlayed());
  const [recentEdits, setRecentEdits] = useState<RecentEdits>(() => loadRecentEdits());
  /** 每次扫描的令牌：换目录/重新扫描/卸载后，旧扫描的迟到批次不再写入。 */
  const scanTokenRef = useRef(0);
  const scanAbortRef = useRef<AbortController | null>(null);
  /** 还没提交给界面的扫描批次与最新进度（扫描快、渲染慢，按 SCAN_FLUSH_MS 合并提交）。 */
  const pendingSetsRef = useRef<SongSet[]>([]);
  const pendingProgressRef = useRef<{ scanned: number; total: number } | null>(null);
  const flushTimerRef = useRef<number | null>(null);
  /** 最近一次“更换目录”前的 override；新目录首扫失败时据此回滚，不持久化坏路径。 */
  const rootRollbackRef = useRef<{ override: string | null } | null>(null);
  /** 产生 pendingSetsRef 批次的扫描 token；扫描被中止/替换后，过期批次在 flush 时被丢弃。 */
  const pendingScanTokenRef = useRef(0);
  const [selected, setSelected] = useState<{ folder: string; diff?: Diff; key?: string } | null>(null);
  const [scene, setScene] = useState<"library" | "editor">(() => new URLSearchParams(window.location.search).has("editor") ? "editor" : "library");
  const [mappingOpen, setMappingOpen] = useState(false);
  const [inspectorMode, setInspectorMode] = useState<InspectorMode>(() => (new URLSearchParams(window.location.search).has("inspector") ? "docked" : "closed"));
  const [activePlaylist, setActivePlaylist] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(() => new URLSearchParams(window.location.search).has("settings"));
  const [aboutOpen, setAboutOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [quitConfirm, setQuitConfirm] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const cielSettings = useCielSettings();
  // 全局设置对共享播放器的副作用（主音量 / 失焦降量 / preservesPitch）在 app 层挂载一次。
  useEffect(() => { installSettingsMediaSync(); }, []);
  // 桌面端：显示模式 / 窗口大小 / 帧率上限随设置即时应用（Web 下为空操作）。
  useEffect(() => {
    void applyDisplaySettings({ displayMode: cielSettings.displayMode, windowSize: cielSettings.windowSize, frameLimit: cielSettings.frameLimit });
  }, [cielSettings.displayMode, cielSettings.windowSize, cielSettings.frameLimit]);
  const autoRandom = cielSettings.autoRandom;
  const showDiffs = cielSettings.showDiffs;
  const booted = useRef(false);
  // 上次在桌面端选好的曲库目录存到本机，启动直接沿用它；没选过才用 Rust 侧的默认目录。
  const [libraryRoot, setLibraryRoot] = useState(() => loadSavedLibraryRoot() ?? "");
  const [libraryRootOverride, setLibraryRootOverride] = useState<string | null>(() => loadSavedLibraryRoot());
  const desktopShell = isDesktop();
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // 事件/异步回调里读取最新状态用（读取文件是异步的，闭包里的 state 可能过期）。
  const remoteSetsRef = useRef(remoteSets); remoteSetsRef.current = remoteSets;
  const localSetsRef = useRef(localSets); localSetsRef.current = localSets;
  const recentEditsRef = useRef(recentEdits); recentEditsRef.current = recentEdits;
  const { favs, playlists, playlistsRef, commitPlaylists, mutatePlaylists, mutateFavs, toggleFavorite } = useCollections();

  // 旧收藏/歌单只有裸 folder：等一次完整曲库扫描（scan==="ok"）结束后才迁移，避免只看到本地项目或重扫清空窗口时误迁移；
  // 唯一匹配到当前集合时才迁移，同名歧义或尚未加载时保留原样待确认，不猜测。
  useEffect(() => {
    if (scan !== "ok" || sets.length === 0) return;
    const fav = migrateLegacyKeys([...favs], sets);
    if (fav.changed) mutateFavs(() => new Set(fav.keys));
    let playlistsChanged = false;
    const migrated = playlists.map((pl) => {
      const res = migrateLegacyKeys(pl.folders, sets);
      if (!res.changed) return pl;
      playlistsChanged = true;
      return { ...pl, folders: res.keys };
    });
    if (playlistsChanged) mutatePlaylists(() => migrated);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scan, sets, favs, playlists]);

  const play = (set: SongSet, diff?: Diff) => {
    setSelected({ folder: set.folder, diff, key: setKey(set) });
    // 播放队列 = 当前可见列表（顺序播放/列表循环按它走）；点歌不改列表顺序：已在队列里就原位播放，否则去重放队首。
    media.playFromQueue(toTrack(set, diff), { owner: "library", start: "start" });
  };

  /**
   * 启动一次新的曲库扫描（上一次会被取消）。桌面端分批回来，每批立刻追加到列表；
   * initial 用于启动/换目录，rescan 用于手动重新扫描（失败时恢复旧列表）。
   */
  const clearScanBuffer = () => {
    pendingSetsRef.current = [];
    pendingProgressRef.current = null;
    if (flushTimerRef.current !== null) { window.clearTimeout(flushTimerRef.current); flushTimerRef.current = null; }
  };
  /** 把缓冲里的批次与进度合成一次 React 更新，避免每个扫描批次都触发整列表重算/重绘。 */
  const flushScanBuffer = () => {
    if (flushTimerRef.current !== null) { window.clearTimeout(flushTimerRef.current); flushTimerRef.current = null; }
    const batch = pendingSetsRef.current;
    const progress = pendingProgressRef.current;
    const batchToken = pendingScanTokenRef.current;
    pendingSetsRef.current = [];
    pendingProgressRef.current = null;
    if (batchToken !== scanTokenRef.current) return;
    if (progress) setScanProgress(progress);
    if (batch.length) setRemoteSets((prev) => [...prev, ...batch]);
  };
  const scheduleScanFlush = () => {
    if (flushTimerRef.current !== null) return;
    flushTimerRef.current = window.setTimeout(() => { flushTimerRef.current = null; flushScanBuffer(); }, SCAN_FLUSH_MS);
  };
  const runLibraryScan = async (mode: "initial" | "rescan"): Promise<SongSet[] | null> => {
    const token = ++scanTokenRef.current;
    scanAbortRef.current?.abort();
    clearScanBuffer();
    const controller = new AbortController();
    scanAbortRef.current = controller;
    const previous = remoteSetsRef.current;
    setScan("loading"); setScanError(""); setScanProgress(null); setRemoteSets([]);
    try {
      // 本次扫描固定的曲库身份：桌面取当前扫描根，Web 取 dev 曲库根；指纹随扫描结果一起打到集合上。
      const effectiveRoot = libraryRootOverride ?? (await loadLibraryInfo().then((info) => info.root ?? "").catch(() => ""));
      if (token !== scanTokenRef.current) return null;
      // 拿不到根时：桌面按来源不明处理（空指纹 → 不写回）；Web 用同源标识兜底（单曲库部署稳定）。
      const libraryId = hashLibraryRoot(effectiveRoot || (isDesktop() ? "" : "web:" + window.location.origin));
      libraryIdRef.current = libraryId;
      const list = await scanLibrary(libraryRootOverride ?? undefined, (batch, progress) => {
        if (token !== scanTokenRef.current) return;
        pendingScanTokenRef.current = token;
        if (batch.length) pendingSetsRef.current.push(...tagLibrarySets(batch, libraryId));
        pendingProgressRef.current = progress;
        scheduleScanFlush();
      }, controller.signal, { refresh: mode === "rescan" });
      if (token !== scanTokenRef.current) return null;
      if (list === null) { clearScanBuffer(); setScan("idle"); return null; }
      flushScanBuffer();
      setScan("ok");
      if (mode === "initial" && libraryRootOverride) {
        rootRollbackRef.current = null;
        if (!saveLibraryRoot(libraryRootOverride)) {
          setNotice({ kind: "error", text: tr("notice.libraryRootSaveFailed") });
        }
      }
      return tagLibrarySets(list, libraryId);
    } catch (e) {
      if (token !== scanTokenRef.current) return null;
      clearScanBuffer();
      const msg = e instanceof Error ? e.message : String(e);
      if (mode === "initial" && libraryRootOverride && msg.includes("不存在")) {
        // 记住的目录被删 / 移走了：清掉旧记录并回到默认目录，别让下次启动也卡在同一个错误上。
        clearSavedLibraryRoot();
        setLibraryRootOverride(null);
        setLibraryRoot("");
        setScan("idle");
        setNotice({ kind: "error", text: tr("notice.libraryRootFallback") });
        return null;
      }
      setScan("error"); setScanError(msg);
      if (mode === "rescan") {
        setRemoteSets(previous);
        setNotice({ kind: "error", text: tr("notice.rescanFailed", { msg }) });
      } else {
        // First scan / new folder failed: keep the last known list visible instead of an empty library.
        setRemoteSets(previous);
        const rollback = rootRollbackRef.current;
        rootRollbackRef.current = null;
        if (libraryRootOverride && rollback) {
          // The chosen folder failed to scan: undo the root switch so the bad path is not persisted.
          if (rollback.override) {
            saveLibraryRoot(rollback.override);
            setLibraryRootOverride(rollback.override);
            setLibraryRoot(rollback.override);
          } else {
            clearSavedLibraryRoot();
            setLibraryRootOverride(null);
            setLibraryRoot("");
          }
          setScan("idle");
        }
        setNotice({ kind: "error", text: tr("notice.libraryLoadFailed", { msg }) });
      }
      return null;
    }
  };

  // 项目工作流（新建/合谱/格式转换/马拉松/格式导入导出）由 hook 承担；这里只注入状态回调。
  const { handleNewProject, handleCreateMergedPack, handleConcatMarathon, handleImportFormat } = useProjectActions({
    setLocalSets, localSetsRef, setSelected, setMappingOpen, setScene, setNotice,
  });
  const handleChangeDir = async (): Promise<void> => {
    if (!desktopShell) return;
    try {
      const dir = await pickLibraryFolder();
      if (!dir) return;
      rootRollbackRef.current = { override: libraryRootOverride };
      setLibraryRoot(dir);
      setLibraryRootOverride(dir);
    } catch (e) {
      setNotice({ kind: "error", text: tr("notice.dirPickerFailed", { msg: e instanceof Error ? e.message : String(e) }) });
    }
  };

  useEffect(() => {
    let alive = true;
    // 有记住的目录时直接用它（scanLibrary 的 scan_start 会同步 Rust 侧根目录）；没记住才去问默认根目录。
    if (!libraryRootOverride) loadLibraryInfo().then((info) => { if (alive) setLibraryRoot(info.root ?? ""); }).catch(() => {});
    void runLibraryScan("initial").then((list) => {
      if (!alive || !list || list.length === 0) return;
      // 曲库全部扫完后才随机选曲播放，保证随机范围覆盖整个曲库。
      if (autoRandom && !booted.current) {
        booted.current = true;
        const pick = list[Math.floor(Math.random() * list.length)];
        play(pick);
      }
    });
    return () => {
      alive = false;
      // 卸载 / 换目录：作废进行中的扫描、丢掉没提交的批次并取消后台任务。
      scanTokenRef.current += 1;
      scanAbortRef.current?.abort();
      clearScanBuffer();
    };
  }, [libraryRootOverride]);

  /** 编辑器把谱面写回源曲库后，后台重读该曲库并更新扫描缓存，界面先立即用已保存集合避免闪烁。 */
  const refreshLibraryAfterSourceSave = async (): Promise<void> => {
    const token = ++scanTokenRef.current;
    scanAbortRef.current?.abort();
    clearScanBuffer();
    pendingScanTokenRef.current = token;
    const controller = new AbortController();
    scanAbortRef.current = controller;
    setScan("loading"); setScanError("");
    try {
      const list = await scanLibrary(libraryRootOverride ?? undefined, () => {}, controller.signal, { refresh: true });
      if (token !== scanTokenRef.current) return;
      clearScanBuffer();
      if (!list) { setScan("idle"); return; }
      const libraryId = libraryIdRef.current;
      const tagged = tagLibrarySets(list, libraryId);
      remoteSetsRef.current = tagged;
      setRemoteSets(tagged);
      setScan("ok");
    } catch (e) {
      // 原文件已写入成功；后台刷新失败不阻止编辑器退出，下次手动重扫会更新。
      if (token !== scanTokenRef.current) return;
      clearScanBuffer();
      setScan("error");
      setScanError(e instanceof Error ? e.message : String(e));
    }
  };

  /** 顶部「重新扫描」：重新读取本地曲库接口，保留已导入的本地谱面。 */
  const rescanLibrary = async () => {
    if (scan === "loading") return;
    const list = await runLibraryScan("rescan");
    if (!list) return;
    const kept = localSetsRef.current.length;
    setNotice({ kind: "ok", text: kept ? tr("notice.rescanDoneKept", { count: list.length, kept }) : tr("notice.rescanDone", { count: list.length }) });
  };

  /** 跳过原因 -> 当前语言的提示文案（曲库解析返回的 detail 固定为中文，这里按 reason 重新本地化）。 */
  const skipReasonLabel = (item: ImportSkipped): string => {
    switch (item.reason) {
      case "too-large": return tr("import.skipTooLarge", { mb: Math.round(MAX_OSU_BYTES / 1024 / 1024) });
      case "unreadable": return tr("import.skipUnreadable");
      case "not-osu": return tr("import.skipNotOsu");
      case "empty": return tr("import.skipEmpty");
      case "unrecognized": return tr("import.skipUnrecognized");
      case "not-mania": {
        const mode = /Mode\s*=\s*([^）)\s]+)/.exec(item.detail);
        if (mode) return tr("import.skipNotManiaMode", { mode: mode[1] });
        if (/未声明|undeclared/i.test(item.detail)) return tr("import.skipNotManiaUndeclared");
        return tr("import.skipNotMania");
      }
      default: return item.detail;
    }
  };

  /** 导入一批本地文件（来自文件选择框或拖放）：只读取 .osu 文本并解析为 SongSet。 */
  const importPicked = useCallback(async (picked: PickedFile[]) => {
    if (picked.length === 0) { setNotice({ kind: "error", text: tr("notice.importNone") }); return; }
    const read: OsuImportFile[] = [];
    const readSkipped: ImportSkipped[] = [];
    let nonOsu = 0;
    for (const { file, path } of picked) {
      const name = path || file.name;
      if (!/\.osu$/i.test(file.name)) { nonOsu += 1; continue; }
      if (file.size > MAX_OSU_BYTES) { readSkipped.push({ file: name, reason: "too-large", detail: tr("import.skipTooLarge", { mb: Math.round(MAX_OSU_BYTES / 1024 / 1024) }) }); continue; }
      try {
        const text = await file.text();
        read.push({ name, text, lastModified: file.lastModified });
      } catch {
        readSkipped.push({ file: name, reason: "unreadable", detail: tr("import.skipUnreadable") });
      }
    }
    const existing = [...remoteSetsRef.current, ...localSetsRef.current];
    const result = buildImportedSongSets(read, existing);
    const skipped = [...readSkipped, ...result.skipped];
    const merged = mergeImportedSets(localSetsRef.current, result.sets, result.writes);
    if (merged.addedSets > 0 || merged.addedDiffs > 0) {
      if (!await commitLocalProjects(merged.sets, merged.writes)) {
        setNotice({kind:"error", text:tr("notice.importIndexFailed")});
        return;
      }
      localSetsRef.current = merged.sets;
      setLocalSets(merged.sets);
    }
    const skippedByLabel = new Map<string, number>();
    for (const s of skipped) { const label = skipReasonLabel(s); skippedByLabel.set(label, (skippedByLabel.get(label) ?? 0) + 1); }
    const comma = tr("list.comma");
    const skipText = [...skippedByLabel.entries()].map(([detail, n]) => tr("import.skipEntry", { count: n, detail })).join(tr("list.semicolon"));
    const parts: string[] = [];
    if (merged.addedSets > 0) parts.push(tr("import.addedSets", { count: merged.addedSets }));
    if (merged.addedDiffs > 0) parts.push(tr("import.addedDiffs", { count: merged.addedDiffs }));
    else if (merged.addedSets > 0) parts.push(tr("import.containsDiffs", { count: result.diffCount }));
    if (merged.duplicateDiffs > 0) parts.push(tr("import.duplicatesSkipped", { count: merged.duplicateDiffs }));
    if (nonOsu > 0) parts.push(tr("import.nonOsuIgnored", { count: nonOsu }));
    if (skipText) parts.push(tr("import.skippedSummary", { skipText }));
    if (merged.addedSets > 0 || merged.addedDiffs > 0) {
      setNotice({ kind: "ok", text: tr("notice.importComplete", { parts: parts.join(comma) }) });
    } else {
      setNotice({ kind: "error", text: tr("notice.importNothingAdded", { parts: parts.length ? parts.join(comma) : tr("import.noManiaParsed") }) });
    }
  }, [appLang]);
  const importPickedRef = useRef(importPicked); importPickedRef.current = importPicked;

  // 窗口级拖放：.osu 文件或包含 .osu 的文件夹拖到窗口任意位置即可导入。
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => {
      const types = e.dataTransfer?.types;
      if (!types) return false;
      for (let i = 0; i < types.length; i++) if (types[i] === "Files") return true;
      return false;
    };
    const onEnter = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); depth += 1; setDropActive(true); };
    const onOver = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = "copy"; setDropActive(true); };
    const onLeave = (e: DragEvent) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (depth === 0) setDropActive(false); };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0; setDropActive(false);
      // DataTransfer 只在事件同步阶段有效：先取出条目，再异步读文件。
      const { entries, files } = collectDropEntries(e.dataTransfer);
      void readDroppedEntries(entries, files).then((picked) => importPickedRef.current(picked));
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  const index = useMemo(() => buildSongIndex(sets), [sets]);
  /** 真正命中当前已加载集合的收藏数：旧歧义/未迁移的裸键不计入界面显示。 */
  const likedCount = useMemo(() => sets.filter((x) => favs.has(setKey(x))).length, [sets, favs]);
  const { view, setView, query, setQuery, keyFilter, setKeyFilter, favOnly, setFavOnly, hasBgOnly, setHasBgOnly, hasAudioOnly, setHasAudioOnly, sortKey, setSortKey, descending, setDescending, layout, setLayout, visible, artistGroups } = useLibraryFilters(index, favs, recentEdits);
  // 主曲库列表（谱面集视图）只挂载视口附近的几十行；行高按 folder 实测缓存，未测的按「主行 + 难度子行」估算。
  const vlist = useVirtualRows({
    count: visible.length,
    getKey: (i) => setKey(visible[i]),
    estimateHeight: (i) => {
      const song = visible[i];
      return (layout === "compact" ? 34 : 48) + (showDiffs ? song.diffs.length * 32 + 3 : 0);
    },
    clearKey: layout + "|" + showDiffs,
    orderKey: [view, sortKey, descending, query, keyFilter, favOnly, hasBgOnly, hasAudioOnly, favs.size, visible.length, visible[0]?.folder ?? "", visible[visible.length - 1]?.folder ?? ""].join("|"),
  });
  const mediaSnap = useSyncExternalStore(subscribeAppMedia, appMediaView);
  // 「最近播放」= 最近播放过的 50 个音频（按 audioKey 去重，存 localStorage），不是播放顺序队列。
  const recentRows = useMemo(() => {
    const out: { key: string; set: SongSet; diff?: Diff }[] = [];
    for (const entry of recentPlayed) {
      const sep = entry.id.indexOf("::");
      const folder = sep >= 0 ? entry.id.slice(0, sep) : entry.id;
      const st = index.byFolder.get(folder);
      if (!st) continue;
      const file = sep >= 0 ? entry.id.slice(sep + 2) : undefined;
      out.push({ key: entry.id, set: st, diff: file ? st.diffs.find((d) => d.file === file) : undefined });
    }
    return out;
  }, [recentPlayed, index]);
  // 选中项按身份键回查；没有 key 的旧选中才回退按 folder 查找。
  const activeSet = selected ? (selected.key ? setByKey.get(selected.key) ?? null : index.byFolder.get(selected.folder) ?? null) : null;
  const isSelectedSet = (s: SongSet) => !!selected && (selected.key ? setKey(s) === selected.key : s.folder === selected.folder);

  // 播放器的 track 派生出 PlayerBar 展示用的 playingSet/playingDiff；曲库场景下 selected 跟随实际播放曲目，
  // 避免自动切歌、上一首/下一首后列表灰底还停在旧歌（浏览时的临时键盘选中只由用户方向键改写）。
  const trackId = mediaSnap.track?.id ?? null;
  const playingSep = trackId ? trackId.indexOf("::") : -1;
  const playingFolder = trackId ? (playingSep >= 0 ? trackId.slice(0, playingSep) : trackId) : null;
  const playingFile = playingSep >= 0 && trackId ? trackId.slice(playingSep + 2) : undefined;
  const playingSet = (() => {
    if (!playingFolder) return null;
    // D12：自动切歌（ended/next）后按 track 自带的 setKey 回查集合，不依赖 play() 时的旧键，也不先猜 byFolder。
    const tracked = mediaSnap.track?.setKey ? setByKey.get(mediaSnap.track.setKey) : undefined;
    if (tracked && tracked.folder === playingFolder) {
      const d = playingFile ? tracked.diffs.find((x) => x.file === playingFile) : undefined;
      if ((!playingFile || d) && toTrack(tracked, d).id === trackId) return tracked;
    }
    return index.byFolder.get(playingFolder) ?? null;
  })();
  const playingDiff = playingSet && playingFile ? playingSet.diffs.find((d) => d.file === playingFile) : undefined;

  /* ---------------- Ciel Relay（桌面端，全局）：主界面发选中难度，编辑器发当前编辑文档 ---------------- */
  const relaySource = useRef<RelayInput>({ id: "", serialize: () => null, background: "", time: () => 0, length: 0, playing: false });
  const libDiff = activeSet ? (selected?.diff ?? activeSet.diffs[0] ?? null) : null;
  const libKey = activeSet && libDiff ? setKey(activeSet) + "::" + libDiff.file : "";
  // 未选具体难度时曲库播的是整首（track id = folder）；选了难度则是 folder::file。
  const libTrackKey = activeSet ? (selected?.diff ? activeSet.folder + "::" + selected.diff.file : activeSet.folder) : null;
  const [libChart, setLibChart] = useState<{ key: string; text: string } | null>(null);
  const libRelayInput: RelayInput = {
    id: scene === "library" && libKey ? "library::" + libKey : "",
    serialize: () => (libChart && libChart.key === libKey ? libChart.text : null),
    background: libDiff ? (libDiff.bg || activeSet?.cover || "") : "",
    time: () => {
      const s = media.getSnapshot();
      return libTrackKey && s.track?.id === libTrackKey ? s.positionMs : 0;
    },
    length: libTrackKey && mediaSnap.track?.id === libTrackKey ? mediaSnap.durationMs : 0,
    playing: Boolean(libTrackKey && mediaSnap.track?.id === libTrackKey && mediaSnap.playing),
  };
  // 主界面（曲库/设置/项目页）由 App 提供发布源；编辑器挂载时 EditorShell 会覆盖为当前编辑文档。
  useEffect(() => {
    if (scene !== "editor") relaySource.current = libRelayInput;
  });
  const relay = useRelay(relaySource, desktopShell && cielSettings.relayAutoStart, cielSettings.relayPort, (error) => {
    const text = tr(error === "occupied" ? "relay.occupied" : "relay.failed", { port: cielSettings.relayPort });
    setNotice({ kind: "error", text: error === "occupied" ? text : text + " " + error });
  });
  // 曲库选中难度变化或 Relay 刚开启时读取 .osu 文本；未开启不读。
  useEffect(() => {
    setLibChart(null);
    if (scene !== "library" || !relay.enabled || !activeSet || !libDiff) return;
    const controller = new AbortController();
    const key = libKey;
    // Native chart reads cannot be interrupted after dispatch. Skip transient selections.
    const timer = window.setTimeout(() => {
      loadChartFor(activeSet.source, activeSet.folder, libDiff.file, controller.signal).then((text) => {
        if (controller.signal.aborted) return;
        setLibChart({ key, text });
        relay.changed.current = Date.now();
      }).catch(() => { if (!controller.signal.aborted) setLibChart(null); });
    }, 100);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [scene, relay.enabled, activeSet, libDiff, libKey]);

  // 曲库高亮跟随实际播放：trackId 变化（自动下一首、上一首/下一首、进/出编辑器）才同步；纯方向键浏览不触发。
  useEffect(() => {
    if (scene !== "library" || !playingSet) return;
    const playingKey = setKey(playingSet);
    setSelected((prev) => {
      const prevSet = prev?.key ? setByKey.get(prev.key) : null;
      if (
        prev && prevSet && prevSet.folder === playingFolder
        && toTrack(prevSet, prev.diff).id === trackId
        && (prev.diff?.file ?? undefined) === (playingDiff?.file ?? undefined)
      ) return prev;
      if (prev?.key === playingKey && (prev.diff?.file ?? undefined) === (playingDiff?.file ?? undefined)) return prev;
      return { folder: playingSet.folder, diff: playingDiff, key: playingKey };
    });
  }, [scene, trackId]);

  // 记录「最近播放」：最多 50 条，同一音频只占一条；界面“最近播放”读的是这份历史，不是播放顺序队列。
  useEffect(() => {
    const track = mediaSnap.track;
    if (!track) return;
    setRecentPlayed((prev) => {
      const next = rememberPlayed(prev, track);
      if (next === prev) return prev;
      saveRecentPlayed(next);
      return next;
    });
  }, [trackId]);

  // 播放顺序 = 当前可见列表（一套谱面里每个有自己音频的难度各成一项；没有难度音频就用 set 自己的音频）。
  // 顺序播放 / 列表循环 / 上一首下一首按这个队列走（b9c6536 的展开）；“最近播放”只是显示用的历史。
  useEffect(() => {
    const tracks = visible.flatMap((set) => {
      const playable = set.diffs.filter((d) => d.audio || set.audio);
      if (!playable.length) return [toTrack(set)];
      return playable.map((d) => toTrack(set, d));
    });
    media.setQueue(tracks);
  }, [visible]);

  useEffect(() => { setGridShown(GRID_PAGE); }, [view, layout, sortKey, descending, query, keyFilter, favOnly, hasBgOnly, hasAudioOnly]);

  const showAllSongs = () => {
    setMappingOpen(false);
    setQuery(""); setFavOnly(false); setHasBgOnly(false); setHasAudioOnly(false); setKeyFilter(0); setSortKey("default"); setView("packs");
  };
  const openProjects = () => { setSettingsOpen(false); setMappingOpen(true); };
  const openLiked = () => { setMappingOpen(false); setView("liked"); };

  /** 打开/关闭“加入歌单”小弹层，并按触发按钮的位置做视口内钳制。 */
  const openPicker = (e: ReactMouseEvent<HTMLElement>, set: SongSet) => {
    e.stopPropagation();
    const key = setKey(set);
    if (picker && picker.key === key) { setPicker(null); return; }
    const r = e.currentTarget.getBoundingClientRect();
    const width = 264;
    const height = 360;
    const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
    const top = r.bottom + 8 + height > window.innerHeight - 8 ? Math.max(48, r.top - height - 8) : r.bottom + 8;
    setPicker({ key, folder: set.folder, title: set.title, left, top });
  };
  const togglePickerPlaylist = (playlistId: string) => {
    if (!picker) return;
    const key = picker.key;
    mutatePlaylists((prev) => toggleFolderInPlaylist(prev, playlistId, key));
  };
  const createPickerPlaylist = (name: string) => {
    if (!picker) return;
    const key = picker.key;
    const created = createPlaylist(playlistsRef.current, name);
    commitPlaylists(addFolderToPlaylist(created.playlists, created.playlist.id, key));
  };

  const startRename = (pl: Playlist) => { setConfirmDeleteId(null); setRenaming({ id: pl.id, name: pl.name }); };
  const commitRename = () => {
    if (!renaming) return;
    const { id, name } = renaming;
    // 保存成功后才关闭输入框；存储写入失败时保留新名称和原歌单，可直接重试。
    if (!mutatePlaylists((prev) => renamePlaylist(prev, id, name))) {
      setNotice({ kind: "error", text: tr("notice.playlistSaveFailed") });
      return;
    }
    setRenaming(null);
  };
  const confirmDeletePlaylist = (id: string) => {
    if (!mutatePlaylists((prev) => deletePlaylist(prev, id))) {
      setNotice({ kind: "error", text: tr("notice.playlistSaveFailed") });
      return;
    }
    setConfirmDeleteId(null);
    if (renaming && renaming.id === id) setRenaming(null);
    if (activePlaylist === id) { setActivePlaylist(null); if (view === "playlist") setView("songs"); }
  };
  const createNewPlaylist = () => {
    const created = createPlaylist(playlistsRef.current, nextPlaylistName(playlistsRef.current));
    if (!commitPlaylists(created.playlists)) {
      setNotice({ kind: "error", text: tr("notice.playlistSaveFailed") });
      return;
    }
    setConfirmDeleteId(null);
    setRenaming({ id: created.playlist.id, name: created.playlist.name });
  };

  /** 曲库谱面集卡片/行：详细/紧凑走虚拟列表，网格按页渲染；rowIndex 只在虚拟列表里传，用于行高测量。 */
  const renderSetRow = (s: SongSet, rowIndex?: number) => {
    const noAudio = !index.hasAudio.has(s.folder);
    const key = setKey(s);
    const rowSel = isSelectedSet(s) && !selected?.diff;
    return (
      <div key={key} data-vrow={rowIndex} className={rowSel ? "cm-set sel" : "cm-set"}>
        <div className="cm-row-main">
          <button type="button" className={rowSel ? "cm-row sel" : "cm-row"} onClick={() => play(s)}>
            <Cover set={s} size={42} />
            <span className="cm-title-cell"><span className="cm-title">{s.title}</span><span className="cm-sub">{s.artist} · {s.creator}{noAudio && <span className="cm-noaudio" title={tr("song.noAudioTitle")}>{tr("song.noAudio")}</span>}</span></span>
            <span className="cm-col">{tr("song.difficultyCount", { count: s.diffs.length })}</span>
            <span className="cm-col">{[...new Set(s.diffs.map((d) => d.keys + "K"))].join(" / ")}</span>
            <span className="cm-col cm-col-date">{fmtDate(s.updated)}</span>
          </button>
          <button type="button" className="cm-fav cm-fav-btn" data-ciel-picker-trigger title={tr("song.addToPlaylist")} aria-label={tr("song.addToPlaylistAria", { title: s.title })} aria-haspopup="dialog" aria-expanded={picker?.key === key} onClick={(e) => openPicker(e, s)}>＋</button>
          <button type="button" className={favs.has(key) ? "cm-fav on cm-fav-btn" : "cm-fav cm-fav-btn"} title={favs.has(key) ? tr("song.unlike") : tr("song.like")} aria-label={favs.has(key) ? tr("song.unlikeAria", { title: s.title }) : tr("song.likeAria", { title: s.title })} aria-pressed={favs.has(key)} onClick={() => toggleFavorite(key)}>{favs.has(key) ? "★" : "☆"}</button>
        </div>
        <div className={showDiffs ? "cm-diffs" : "cm-diffs hidden"}>
          {s.diffs.map((d) => (
            <button key={d.file} className={isSelectedSet(s) && selected?.diff?.file === d.file ? "cm-diff sel" : "cm-diff"} onClick={() => play(s, d)}>
              <Cover set={s} size={24} src={d.bg ?? s.cover} />
              <span className="cm-title">{d.name}</span>
              <span className="cm-badge">{d.keys}K</span>
              <span className="cm-col">OD {d.od}</span>
            </button>
          ))}
        </div>
      </div>
    );
  };

  // ---- Esc = 返回上一级（曲库）：弹层由它们自己的 Esc 处理；否则逐级退（设置 → 项目 → 歌单详情 → 其它视图 → 搜索词 → 检查器） ----
  const escBackRef = useRef<(event: KeyboardEvent) => void>(() => {});
  escBackRef.current = (event: KeyboardEvent) => {
    const el = event.target as HTMLElement | null;
    const tag = el?.tagName;
    const inField = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || !!el?.isContentEditable;
    if (paletteOpen) { setPaletteOpen(false); return; }
    if (picker) { setPicker(null); return; }
    if (renaming) { setRenaming(null); return; }
    if (confirmDeleteId) { setConfirmDeleteId(null); return; }
    if (el instanceof HTMLInputElement && el.type === "range") {
      event.preventDefault();
      el.blur();
      return;
    }
    if (inField) {
      // 主曲库搜索框：Esc 清空搜索并退出输入框；其它输入控件/设置页搜索框交给它们自己。
      if (el && el.closest(".cm-search")) {
        if (query !== "") setQuery("");
        (el as HTMLInputElement).blur();
      }
      return;
    }
    if (mappingOpen) { setMappingOpen(false); return; }
    if (view === "playlist") { setView("songs"); return; }
    if (view !== "packs") { setView("packs"); return; }
    if (query !== "") { setQuery(""); return; }
    if (inspectorMode !== "closed") { setInspectorMode("closed"); return; }
    // 已经在最顶层（曲库/谱面集、无搜索无浮层）：Esc 询问是否退出 Ciel。
    event.preventDefault(); // Do not let this same Escape dismiss the newly opened native dialog.
    setQuitConfirm(true);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || composing(event)) return;
      if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
      if (scene !== "library" || settingsOpen || event.repeat) return; // 编辑器由 EditorShell 自己处理
      if (paletteOpen) { event.preventDefault(); setPaletteOpen(false); return; } // Esc 关闭命令面板
      if (quitConfirm) { event.preventDefault(); setQuitConfirm(false); return; } // Esc 关闭退出确认
      if (document.querySelector('[role="dialog"][aria-modal="true"], [role="menu"], [role="listbox"][style*="position: fixed"]')) return;
      escBackRef.current(event);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [scene, quitConfirm, paletteOpen, settingsOpen]);

  const quitApp = () => {
    void (async () => {
      const flushed = await flushStorage().catch(() => false);
      if (!flushed) {
        const message = navigator.language.startsWith("zh")
          ? "存储还没有写入成功。仍要关闭吗？最近的更改可能会丢失。"
          : "Storage could not be saved yet. Close anyway? Recent changes may be lost.";
        if (!window.confirm(message)) return;
      }
      if (isDesktop()) {
        const ok = await destroyDesktopWindow();
        if (ok) return;
      }
      try { window.close(); } catch { /* ignore */ }
    })();
  };

  /* ------------------------- 曲库主界面键盘 / 命令面板 ------------------------- */
  const currentLibrarySet = selected ? (selected.key ? setByKey.get(selected.key) ?? null : index.byFolder.get(selected.folder) ?? null) : null;
  const focusLibrarySearch = () => {
    if (view === "liked") {
      setView("packs");
      window.setTimeout(() => { searchInputRef.current?.focus(); searchInputRef.current?.select(); }, 0);
    } else {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    }
  };
  const toggleLibraryPlayback = () => {
    const snap = media.getSnapshot();
    // 选中的曲目和正在播放的不是同一项时，空格改为播放当前选中项（方向键浏览后不再误控旧歌）；
    // 选中项就是正在播放的曲目（或没有选中）时才执行暂停/继续。
    const selectedTrackId = currentLibrarySet ? toTrack(currentLibrarySet, selected?.diff).id : null;
    if (snap.track && (!selectedTrackId || snap.track.id === selectedTrackId)) { media.toggle(); return; }
    if (currentLibrarySet) { play(currentLibrarySet, selected?.diff); return; }
    if (snap.track) { media.toggle(); return; }
    const first = visible[0];
    if (first) play(first);
  };
  const playSelectedSet = (): boolean => {
    if (!currentLibrarySet) return false;
    play(currentLibrarySet, selected?.diff);
    return true;
  };
  const moveLibrarySelection = (delta: number): boolean => {
    if (view !== "packs" || visible.length === 0) return false;
    const current = selected
      ? visible.findIndex((s) => (selected.key ? setKey(s) === selected.key : s.folder === selected.folder))
      : -1;
    const nextIndex = current < 0 ? (delta > 0 ? 0 : visible.length - 1) : Math.min(visible.length - 1, Math.max(0, current + delta));
    const target = visible[nextIndex];
    if (!target) return false;
    const targetKey = setKey(target);
    if (selected?.key === targetKey && selected.diff === undefined) return true;
    setSelected({ folder: target.folder, key: targetKey });
    if (layout === "grid") {
      if (nextIndex + 1 > gridShown) setGridShown(Math.max(GRID_PAGE, nextIndex + 1));
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          document.querySelector<HTMLElement>(".cm-list .cm-set.sel")?.scrollIntoView({ block: "nearest" });
        });
      });
    } else {
      vlist.scrollToIndex(nextIndex);
    }
    return true;
  };
  const enterEditorFromLibrary = () => {
    if (playingSet) setSelected({ folder: playingSet.folder, diff: playingDiff, key: setKey(playingSet) });
    else if (!currentLibrarySet) return;
    media.enterEditor();
    setScene("editor");
  };
  const openImportFromLibrary = () => {
    if (importInputRef.current) { importInputRef.current.click(); return; }
    if (view === "liked") {
      setView("packs");
      window.setTimeout(() => importInputRef.current?.click(), 0);
    }
  };

  const libraryCommands: LibraryCommand[] = [];
  const pushViewCommand = (id: View, name: string, keywords: string[]) => {
    libraryCommands.push({
      id: "view." + id,
      title: tr("palette.view", { name }),
      keywords: ["view", id, name, ...keywords],
      run: () => { setRenaming(null); setConfirmDeleteId(null); setView(id); },
    });
  };
  libraryCommands.push(
    { id: "playPause", title: tr("palette.playPause"), keywords: ["play", "pause", "toggle", "space", "播放", "暂停"], run: toggleLibraryPlayback },
    { id: "previousTrack", title: tr("palette.previous"), keywords: ["previous", "prev", "track", "song", "上一首"], run: () => media.previous() },
    { id: "nextTrack", title: tr("palette.next"), keywords: ["next", "track", "song", "下一首"], run: () => media.next() },
  );
  if (currentLibrarySet) {
    libraryCommands.push({ id: "playSelected", title: tr("palette.playSelected"), hint: currentLibrarySet.title, keywords: ["play", "selected", "播放", "选中"], run: () => { play(currentLibrarySet, selected?.diff); } });
  }
  if (visible.length > 0) {
    libraryCommands.push({ id: "random", title: tr("palette.random"), keywords: ["random", "shuffle", "随机"], run: () => { const pick = visible[Math.floor(Math.random() * visible.length)]; if (pick) play(pick); } });
  }
  libraryCommands.push({ id: "focusSearch", title: tr("palette.search"), keywords: ["search", "focus", "slash", "搜索"], run: focusLibrarySearch });
  pushViewCommand("packs", tr("library.packs"), ["main", "set", "song", "谱面集"]);
  pushViewCommand("liked", tr("nav.liked"), ["liked", "favorite", "喜欢", "收藏"]);
  pushViewCommand("songs", tr("library.playlists"), ["playlist", "歌单"]);
  pushViewCommand("queue", tr("library.queue"), ["queue", "recent", "最近播放"]);
  pushViewCommand("recent", tr("library.recent"), ["recent", "edited", "最近编辑"]);
  pushViewCommand("artists", tr("library.artists"), ["artist", "艺术家"]);
  pushViewCommand("albums", tr("library.albums"), ["album", "专辑"]);
  pushViewCommand("diffs", tr("library.diffs"), ["diff", "difficulty", "难度"]);
  libraryCommands.push(
    { id: "settings", title: tr("palette.settings"), keywords: ["settings", "preferences", "设置"], run: () => setSettingsOpen(true) },
    { id: "projects", title: tr("palette.projects"), keywords: ["projects", "mapping", "项目"], run: openProjects },
    { id: "import", title: tr("palette.import"), keywords: ["import", "osu", "导入"], run: openImportFromLibrary },
    { id: "rescan", title: tr("palette.rescan"), keywords: ["rescan", "refresh", "scan", "扫描"], run: () => { void rescanLibrary(); } },
    { id: "toggleDiffs", title: tr("palette.toggleDiffs"), keywords: ["diffs", "difficulty", "show", "hide", "难度"], run: () => updateCielSettings({ showDiffs: !showDiffs }) },
    { id: "favOnly", title: tr("palette.favOnly"), keywords: ["like", "favorite", "filter", "收藏"], run: () => setFavOnly(!favOnly) },
  );
  if (currentLibrarySet || playingSet) {
    libraryCommands.push({ id: "enterEditor", title: tr("palette.enterEditor"), keywords: ["editor", "edit", "编辑"], run: enterEditorFromLibrary });
  }

  const libraryKeysRef = useRef<(event: KeyboardEvent) => boolean>(() => false);
  libraryKeysRef.current = (event: KeyboardEvent): boolean => {
    if (aboutOpen || scene !== "library" || event.defaultPrevented) return false;
    const target = event.target as HTMLElement | null;
    // 只有真正接收文字输入的控件拦截曲库快捷键；排序下拉、播放条滑条、按钮/开关等不抢占作用域。
    const textEntry = isTextEntryTarget(target);
    if (textEntry && composing(event)) return false;
    const mod = event.ctrlKey || event.metaKey;
    if (mod && !event.altKey && !event.shiftKey && event.code === "KeyK") {
      if (paletteOpen) { setPaletteOpen(false); return true; }
      if (settingsOpen || mappingOpen || picker || quitConfirm || renaming || confirmDeleteId) return false;
      setPaletteOpen(true);
      return true;
    }
    if (paletteOpen) return false;
    if (settingsOpen || mappingOpen || picker || quitConfirm || renaming || confirmDeleteId) return false;
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
    if (textEntry) return false;
    if (event.key === "Escape") return false;
    const action = libraryActionForCode(event.code, cielSettings.libraryKeybinds);
    if (!action) return false;
    // 播放/暂停与「确认播放选中项」是曲库全局动作，不被旧焦点按钮的 Enter/Space 原生点击抢走。
    if (action !== "playPause" && action !== "confirm" && controlOwnsKey(event)) return false;
    if (event.repeat && action !== "moveUp" && action !== "moveDown") return true;
    switch (action) {
      case "focusSearch": focusLibrarySearch(); return true;
      case "playPause": toggleLibraryPlayback(); return true;
      case "previousTrack": media.previous(); return true;
      case "nextTrack": media.next(); return true;
      case "moveUp": return moveLibrarySelection(-1);
      case "moveDown": return moveLibrarySelection(1);
      case "confirm": return view === "packs" ? playSelectedSet() : false;
      default: return false;
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (libraryKeysRef.current(event)) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const noticeView = notice && (
    <div className={"cm-notice cm-notice-" + notice.kind} role="status" aria-live="polite">
      <span className="cm-notice-text">{notice.text}</span>
      <button type="button" className="cm-notice-close" aria-label={tr("notice.close")} onClick={() => setNotice(null)}>✕</button>
    </div>
  );

  const loadingView = (
    <div role="status" style={{ display: "grid", placeItems: "center", height: "100%", color: "#aab5cf" }}>
      {tr("titlebar.loading").replace("·", "").trim()}
    </div>
  );
  if (scene === "editor") {
    return (
      <>
        <DesktopWindowGuard />
        <StorageEscapeBanner />
        {settingsOpen && noticeView}
        <Suspense fallback={loadingView}>
        <EditorShell
          onExit={() => { setSettingsOpen(false); setScene("library"); }}
          set={activeSet}
          diff={selected?.diff ?? null}
          legacyRateDraftsAllowed={!activeSet || sets.filter((s) => s.folder === activeSet.folder).length <= 1}
          onSelectDiff={(d) => setSelected((prev) => (prev ? { ...prev, diff: d } : prev))}
          onOpenSettings={() => setSettingsOpen(true)}
          settingsSlot={settingsOpen ? <Suspense fallback={loadingView}><SettingsPage embedded onBack={() => setSettingsOpen(false)} backLabel={tr("editor.backToEditor")} /></Suspense> : null}
          relaySource={relaySource}
          relayChanged={relay.changed}
          onSaveSet={async (saved, activeFile, writes, base, editorSet) => {
            // 存储处于只读（外部变更冲突/备份失败/损坏）时绝不写回或另存：保留编辑器修改并返回失败。
            if (isStorageReadOnly()) return false;
            // ?editor 直达/刷新时 activeSet 可能为 null：以编辑器实际使用的 suite 作为写回身份来源（C7）。
            const savingSet = activeSet ?? editorSet ?? null;
            // 保存前核验目标：来源必须是 library、指纹等于当前曲库根、扫描结果里存在同一身份；
            // 否则（本地项目、来源不明、换过曲库根）不原地写回，改为另存本地副本。
            let currentLibraryId = libraryIdRef.current;
            if (isDesktop() && savingSet) {
              try {
                const info = await loadLibraryInfo();
                const liveId = hashLibraryRoot(info.root ?? "");
                if (liveId) currentLibraryId = liveId;
              } catch { /* 拿不到当前根时沿用最近扫描的指纹；仍不匹配就不写回 */ }
            }
            const target = isDesktop() ? resolveWriteBackTarget(savingSet, currentLibraryId, remoteSetsRef.current) : null;
            if (target) {
              const source = target;
              const targetKey = setKey(target);
              const originalFiles = new Set((savingSet?.diffs ?? []).map((d) => d.file));
              // 新建 Rate 文件不覆盖磁盘上已有文件：先探测同名是否已存在，撞名就换新名并同步 saved/activeFile/writes；
              // 后端 exclusive 校验再兜底一次（竞态下目标已存在则整批拒绝，编辑器保留草稿可重试）。
              const usedNames = new Set<string>();
              const keepName = (name: string) => usedNames.add(name.toLowerCase());
              for (const f of originalFiles) keepName(f);
              for (const w of writes) keepName(w.file);
              let renameSeq = 0;
              const existsInLibrary = async (file: string): Promise<boolean> => {
                try { const text = await loadLibraryChart(source.folder, file); return typeof text === "string"; } catch { return false; }
              };
              const freshName = async (): Promise<string> => {
                for (;;) {
                  const gen = makeRateFileName(usedNames, renameSeq, Date.now());
                  renameSeq = gen.seq;
                  keepName(gen.file);
                  if (!(await existsInLibrary(gen.file))) return gen.file;
                }
              };
              const rename = new Map<string, string>();
              for (const w of writes) {
                if (originalFiles.has(w.file)) continue;
                if (isTargetOsuFile(w.file) && !(await existsInLibrary(w.file))) continue;
                rename.set(w.file, await freshName());
              }
              const finalWrites = writes.map((w) => ({ ...w, file: rename.get(w.file) ?? w.file }));
              const savedSet: SongSet = rename.size
                ? { ...saved, diffs: saved.diffs.map((d) => (rename.has(d.file) ? { ...d, file: rename.get(d.file) as string } : d)) }
                : saved;
              const finalActiveFile = rename.get(activeFile) ?? activeFile;
              if (!base || base.folder !== source.folder || hashLibraryRoot(base.root) !== currentLibraryId) throw new Error("external-change");
              const assets: LibraryAssetWrite[] = [];
              if (saved.cover?.startsWith("data:") && saved.design?.bgName) {
                assets.push({ folder: source.folder, name: saved.design.bgName, dataUrl: saved.cover });
              }
              if (saved.audio?.startsWith("data:") && saved.design?.audioName) {
                assets.push({ folder: source.folder, name: saved.design.audioName, dataUrl: saved.audio });
              }
              if (saved.design?.video?.startsWith("data:") && saved.design.videoName) {
                assets.push({ folder: source.folder, name: saved.design.videoName, dataUrl: saved.design.video });
              }
              await saveLibraryProject(base, finalWrites.map((w) => ({
                folder: source.folder, file: w.file, text: w.text, exclusive: !originalFiles.has(w.file),
              })), assets);
              // 写回后的集合保持 library 来源身份（fingerprint 不变），扫描刷新后身份键仍一致。
              const savedSource: SongSet = { ...savedSet, folder: source.folder, source: source.source };
              // 先让编辑器自己完成退出和清理，再更新曲库状态，避免保存途中替换 EditorShell 的 set 触发重新加载。
              window.setTimeout(() => {
                const updatedRemote = remoteSetsRef.current.map((item) => setKey(item) === targetKey ? savedSource : item);
                remoteSetsRef.current = updatedRemote;
                setRemoteSets(updatedRemote);
                setSelected({ folder: source.folder, diff: savedSource.diffs.find((d) => d.file === finalActiveFile) ?? savedSource.diffs[0], key: targetKey });
                const updatedEdits = rememberEdit(recentEditsRef.current, targetKey);
                recentEditsRef.current = updatedEdits;
                saveRecentEdits(updatedEdits);
                setRecentEdits(updatedEdits);
                void refreshLibraryAfterSourceSave();
              }, 0);
              return true;
            }
            // 本地项目 / 另存副本：来源固定为 local，绝不带 library 来源写进 projects.json。
            const localSaved: SongSet = { ...saved, source: { kind: "local" } };
            const localKey = setKey(localSaved);
            const next = [localSaved, ...localSetsRef.current];
            // 显式保存不受本地自动保存开关影响：等索引与本次全部难度/资源事务式落盘，成败由外壳回报给编辑器决定是否退出。
            let ok = false;
            try { ok = await commitLocalProjects(next, writes); } catch { ok = false; }
            if (!ok) return false;
            localSetsRef.current = next;
            setLocalSets(next);
            setSelected({ folder: localSaved.folder, diff: localSaved.diffs.find((d) => d.file === activeFile) ?? localSaved.diffs[0], key: localKey });
            // “最近编辑”= 在这个 App 的编辑器里保存过的谱面（记保存时间，不依赖文件 mtime）。
            // 持久化写在 React updater 之外，避免 StrictMode/重放导致重复副作用。
            const updatedEdits = rememberEdit(recentEditsRef.current, localKey);
            recentEditsRef.current = updatedEdits;
            saveRecentEdits(updatedEdits);
            setRecentEdits(updatedEdits);
            return true;
          }}
        />
        </Suspense>
      </>
    );
  }

  const aboutNav = (
    <button className="cm-nav" aria-haspopup="dialog" onClick={() => setAboutOpen(true)}>
      <span aria-hidden="true">ⓘ</span>{tr("nav.about")}
    </button>
  );
  const relayNav = desktopShell ? (
    <button
      type="button"
      className={"cm-nav cm-relay" + (relay.enabled ? " on cm-relay-on" : "")}
      aria-pressed={relay.enabled}
      title={relay.enabled ? tr("relay.stopDetail", { port: cielSettings.relayPort }) : tr("relay.startDetail")}
      onClick={relay.toggle}
    >
      <span aria-hidden="true">{relay.enabled ? "●" : "○"}</span>Relay
    </button>
  ) : null;

  return (
    <>
    <DesktopWindowGuard />
    <StorageEscapeBanner />
    <div className="ciel-main" data-performance={cielSettings.performanceMode ? "on" : "off"}>
      <div className="cm-bg" aria-hidden="true" />
      {settingsOpen ? (
      <>
      <header className="cm-titlebar"><div className="cm-brand"><img className="cm-brand-icon" src="/ciel.png" alt="" />CIEL</div><div className="cm-titlebar-meta">{tr("nav.settings")}</div></header>
      <div className="cm-body">
        <aside className="cm-side">
          <div className="cm-side-group">
            <div className="cm-group-label">{tr("nav.library")}</div>
            <button className={!mappingOpen && !favOnly && view !== "queue" && view !== "liked" ? "cm-nav on" : "cm-nav"} onClick={showAllSongs}><span>▦</span>{tr("nav.allSongs")}<span className="cm-count">{sets.length}</span></button>
<button className={!mappingOpen && view === "liked" ? "cm-nav on" : "cm-nav"} onClick={openLiked}><span>♡</span>{tr("nav.liked")}<span className="cm-count">{likedCount}</span></button>
            <button className={mappingOpen ? "cm-nav on" : "cm-nav"} onClick={openProjects}><span>＋</span>{tr("nav.projects")}</button>
          </div>
          <div className="cm-side-foot">
            {relayNav}
            {aboutNav}
            <button className="cm-nav" onClick={() => setSettingsOpen(true)}><span>⚙</span>{tr("nav.settings")}</button>
          </div>
        </aside>
        <main className="cm-main">
          <Suspense fallback={loadingView}><SettingsPage onBack={() => setSettingsOpen(false)} /></Suspense>
        </main>
      </div>
      </>
      ) : (
      <>
      <header className="cm-titlebar">
        <div className="cm-brand"><img className="cm-brand-icon" src="/ciel.png" alt="" />CIEL</div>
        <div className="cm-titlebar-meta">{tr("titlebar.localLibrary", { count: sets.length })}{localSets.length > 0 ? tr("titlebar.localImported", { count: localSets.length }) : ""}{scan === "loading" ? (scanProgress && scanProgress.total > 0 ? tr("titlebar.scanProgress", { scanned: scanProgress.scanned, total: scanProgress.total }) : tr("titlebar.loading")) : ""}</div>
      </header>

      <div className={inspectorMode === "docked" ? "cm-body has-inspector" : "cm-body"}>
        <aside className="cm-side">
          <div className="cm-side-group">
            <div className="cm-group-label">{tr("nav.library")}</div>
            <button className={!mappingOpen && !favOnly && view !== "queue" && view !== "liked" ? "cm-nav on" : "cm-nav"} onClick={showAllSongs}><span>▦</span>{tr("nav.allSongs")}<span className="cm-count">{sets.length}</span></button>
<button className={!mappingOpen && view === "liked" ? "cm-nav on" : "cm-nav"} onClick={openLiked}><span>♡</span>{tr("nav.liked")}<span className="cm-count">{likedCount}</span></button>
            <button className={mappingOpen ? "cm-nav on" : "cm-nav"} onClick={openProjects}><span>＋</span>{tr("nav.projects")}</button>
          </div>
          <div className="cm-side-foot">
            {relayNav}
            {aboutNav}
            <button className="cm-nav" onClick={() => setSettingsOpen(true)}><span>⚙</span>{tr("nav.settings")}</button>
          </div>
        </aside>

        <main className="cm-main">
          {mappingOpen ? (
            <MappingPage sets={sets} onCreateProject={() => { void handleNewProject(); }} onCreateMergedPack={handleCreateMergedPack} onConcatMarathon={handleConcatMarathon} onImportFormat={handleImportFormat} />
          ) : (
            <>

          {view === "liked" && (
            <div className="cm-head"><h1>{tr("nav.liked")}</h1></div>
          )}
          {view !== "liked" && (
          <>
          <div className="cm-head">
            <h1>{tr("nav.library")}</h1>
            <span className="cm-path" title={libraryRoot}>{libraryRoot ? "Ciel / " + libraryRoot : tr("nav.library")}</span>
            <span className="cm-spacer" />
            <label className="cm-search"><span>⌕</span><input ref={searchInputRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr("search.placeholder")} /></label>
            <div className="cm-head-actions">
              <InspectorToggle mode={inspectorMode} onModeChange={setInspectorMode} openMode="docked" />
              <button type="button" className="cm-action" title={tr("library.importTitle")} onClick={() => importInputRef.current?.click()}>{tr("library.import")}</button>
              <button type="button" className="cm-action" title={tr("library.rescanTitle")} disabled={scan === "loading"} onClick={() => void rescanLibrary()}>{scan === "loading" ? tr("library.scanning") : tr("library.rescan")}</button>
              {desktopShell ? (
                <button type="button" className="cm-action" title={tr("library.changeDirTitle")} onClick={() => { void handleChangeDir(); }}>{tr("library.changeDir")}</button>
              ) : (
                <>
                  <span className="cm-tip" title={replaceDirTip}>
                    <button type="button" className="cm-action" disabled aria-label={tr("library.changeDirWebAria")} aria-describedby="ciel-replace-dir-tip">{tr("library.changeDir")}</button>
                  </span>
                  <span id="ciel-replace-dir-tip" className="cm-sr-only">{replaceDirTip}</span>
                </>
              )}
              <input ref={importInputRef} className="cm-file-input" type="file" accept=".osu" multiple aria-label={tr("library.chooseFilesAria")} tabIndex={-1} onChange={(e) => { const input = e.currentTarget; const files = Array.from(input.files ?? []); input.value = ""; if (files.length === 0) return; const picked: PickedFile[] = files.map((file) => ({ file, path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name })); void importPickedRef.current(picked); }} />
            </div>
          </div>

          <nav className="cm-tabs" aria-label={tr("library.viewsAria")}>
            {VIEWS.map(([id, label]) => (
              <button key={id} className={view === id || (view === "playlist" && id === "songs") ? "cm-tab on" : "cm-tab"} onClick={() => { setRenaming(null); setConfirmDeleteId(null); setView(id); }}>{label}</button>
            ))}
          </nav>
          </>
          )}

          {view !== "liked" && view !== "playlist" && (
          <div className="cm-toolbar">
            <span className="cm-tag">Pure</span>
            <button type="button" className={keyFilter === 0 ? "cm-chip on" : "cm-chip"} aria-pressed={keyFilter === 0} onClick={() => setKeyFilter(0)}>{tr("filter.all")}</button>
            <button type="button" className={keyFilter === 4 ? "cm-chip on" : "cm-chip"} aria-pressed={keyFilter === 4} onClick={() => setKeyFilter(keyFilter === 4 ? 0 : 4)}>4K</button>
            <button type="button" className={keyFilter === 7 ? "cm-chip on" : "cm-chip"} aria-pressed={keyFilter === 7} onClick={() => setKeyFilter(keyFilter === 7 ? 0 : 7)}>7K</button>
            <span className="cm-spacer" />
            <span className="cm-muted">{tr("filter.songSetCount", { count: visible.length })}</span>
            <label className="cm-sort" title={tr("sort.title")}>{tr("sort.label")}
              <select aria-label={tr("sort.aria")} value={sortKey} onChange={(e) => setSortKey(e.target.value as SortChoice)}>
                <option value="default">{tr("sort.default")}</option>
                <option value="name">{tr("sort.name")}</option>
                <option value="artist">{tr("sort.artist")}</option>
                <option value="creator">{tr("sort.creator")}</option>
                <option value="bpm">{tr("sort.bpm")}</option>
                <option value="spanMs">{tr("sort.length")}</option>
                <option value="od">OD</option>
                <option value="diffCount">{tr("sort.diffCount")}</option>
                <option value="updated">{tr("sort.updated")}</option>
                <option value="keys">{tr("sort.keys")}</option>
              </select>
            </label>
            {sortKey !== "default" && (
              <button type="button" className="cm-sort-direction" onClick={() => setDescending(d => !d)}
                title={tr(descending ? "sort.toAsc" : "sort.toDesc")}
                aria-label={tr(descending ? "sort.toAsc" : "sort.toDesc")}>
                {descending ? "↓" : "↑"}
              </button>
            )}
            <span className="cm-layout-switch">{LAYOUTS.map(([id, label]) => <button key={id} type="button" className={layout === id ? "cm-chip on" : "cm-chip"} onClick={() => setLayout(id)}>{label}</button>)}</span>
          </div>
          )}


          <div className={"cm-list cm-list-" + layout} ref={vlist.containerRef}>
            {view === "packs" && (
              <div className="cm-list-head"><span>{tr("col.song")}</span><span>{tr("col.diffCount")}</span><span>{tr("col.keys")}</span><span>{tr("col.updated")}</span></div>
            )}
            {view === "queue" ? (
              recentRows.length === 0 ? <div className="cm-empty">{tr("queue.empty")}</div> : recentRows.map(({ key, set: qs, diff }) => {
                return (
                <button key={key} className={isSelectedSet(qs) && (selected?.diff?.file ?? undefined) === (diff?.file ?? undefined) ? "cm-row sel" : "cm-row"} onClick={() => play(qs, diff)}>
                  <Cover set={qs} size={38} src={diff?.bg ?? qs.cover} />
                  <span className="cm-title-cell"><span className="cm-title">{qs.title}{diff ? " · " + diff.name : ""}</span><span className="cm-sub">{qs.artist} · {qs.creator}</span></span>
                  <span className="cm-col">{tr("song.difficultyCount", { count: qs.diffs.length })}</span>
                </button>
              ); })
            ) : view === "playlist" ? (
              (() => {
                const pl = playlists.find((x) => x.id === activePlaylist);
                const list = (pl?.folders ?? []).map((f) => setByKey.get(f)).filter((x): x is SongSet => !!x);
                if (!pl) return (
                  <div className="cm-playlist-detail">
                    <div className="cm-playlists-head"><button type="button" className="cm-newpl" onClick={() => setView("songs")}>{tr("playlist.back")}</button><span className="cm-sub">{tr("playlist.missingShort")}</span></div>
                    <div className="cm-empty">{tr("playlist.missingDetail")}</div>
                  </div>
                );
                return (
                  <div className="cm-playlist-detail">
                    <div className="cm-playlists-head">
                      <button type="button" className="cm-newpl" onClick={() => { setRenaming(null); setConfirmDeleteId(null); setView("songs"); }}>{tr("playlist.back")}</button>
                      {renaming && renaming.id === pl.id ? (
                        <form className="cm-pl-rename" onSubmit={(e) => { e.preventDefault(); commitRename(); }}>
                          <input autoFocus value={renaming.name} maxLength={60} aria-label={tr("playlist.name")} placeholder={tr("playlist.name")} onChange={(e) => setRenaming({ id: pl.id, name: e.target.value })} onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setRenaming(null); } }} />
                          <button type="submit" className="cm-pl-op cm-pl-op-text" disabled={renaming.name.trim().length === 0}>{tr("common.save")}</button>
                          <button type="button" className="cm-pl-op cm-pl-op-text" onClick={() => setRenaming(null)}>{tr("common.cancel")}</button>
                        </form>
                      ) : (
                        <>
                          <span className="cm-sub">{pl.name} · {tr("playlist.songCount", { count: list.length })}</span>
                          <span className="cm-spacer" />
                          <span className="cm-pl-ops">
                            {confirmDeleteId === pl.id ? (
                              <>
                                <span className="cm-sub">{tr("playlist.confirmDeletePrompt")}</span>
                                <button type="button" className="cm-pl-op cm-pl-op-text danger" onClick={() => confirmDeletePlaylist(pl.id)}>{tr("playlist.confirmDelete")}</button>
                                <button type="button" className="cm-pl-op cm-pl-op-text" onClick={() => setConfirmDeleteId(null)}>{tr("common.cancel")}</button>
                              </>
                            ) : (
                              <>
                                <button type="button" className="cm-pl-op cm-pl-op-text" title={tr("playlist.renameTitle")} onClick={() => startRename(pl)}>✎ {tr("playlist.rename")}</button>
                                <button type="button" className="cm-pl-op cm-pl-op-text" title={tr("playlist.deleteTitle")} onClick={() => { setRenaming(null); setConfirmDeleteId(pl.id); }}>🗑 {tr("playlist.delete")}</button>
                              </>
                            )}
                          </span>
                        </>
                      )}
                    </div>
                    {list.length === 0 ? <div className="cm-empty">{tr("playlist.emptyDetail")}</div> : list.map((ps) => (
                      <div key={setKey(ps)} className="cm-set">
                        <div className={isSelectedSet(ps) ? "cm-row sel" : "cm-row"} onClick={() => play(ps)}>
                          <Cover set={ps} size={42} />
                          <span className="cm-title-cell"><span className="cm-title">{ps.title}</span><span className="cm-sub">{ps.artist} · {ps.creator}</span></span>
                          <button type="button" className="cm-fav" title={tr("playlist.remove")} aria-label={tr("playlist.removeAria", { title: ps.title })} onClick={(e) => { e.stopPropagation(); mutatePlaylists((prev) => removeFolderFromPlaylist(prev, pl.id, setKey(ps))); }}>✕</button>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()
            ) : view === "liked" ? (
              (() => { const liked = sets.filter((x) => favs.has(setKey(x))); return liked.length ? liked.map((ls) => (
                <button key={setKey(ls)} className={isSelectedSet(ls) ? "cm-row sel" : "cm-row"} onClick={() => play(ls)}>
                  <Cover set={ls} size={40} />
                  <span className="cm-title-cell"><span className="cm-title">{ls.title}</span><span className="cm-sub">{ls.artist} · {ls.creator}</span></span>
                  <span className="cm-col">{tr("song.difficultyCount", { count: ls.diffs.length })}</span>
                </button>
              )) : <div className="cm-empty">{tr("liked.empty")}</div>; })()
            ) : view === "songs" ? (
              <div className="cm-playlists">
                <div className="cm-playlists-head">
                  <span className="cm-muted">{tr("playlist.count", { count: playlists.length })}</span>
                  <button type="button" className="cm-newpl" onClick={createNewPlaylist}>{tr("playlist.new")}</button>
                </div>
                <button type="button" className="cm-pl-card cm-pl-liked" onClick={openLiked}>
                  <div className="cm-pl-cover">♡</div>
                  <div className="cm-pl-copy"><span className="cm-title">{tr("liked.title")}</span><span className="cm-sub">{tr("liked.subtitle", { count: likedCount })}</span></div>
                </button>
                {playlists.length === 0 ? (
                  <div className="cm-empty">{tr("playlist.emptyList")}</div>
                ) : (
                  <div className="cm-pl-list">
                    {playlists.map((pl) => (
                      <div key={pl.id} className={renaming && renaming.id === pl.id ? "cm-pl-card cm-pl-item editing" : "cm-pl-card cm-pl-item"}>
                        {renaming && renaming.id === pl.id ? (
                          <form className="cm-pl-rename" onSubmit={(e) => { e.preventDefault(); commitRename(); }}>
                            <input autoFocus value={renaming.name} maxLength={60} aria-label={tr("playlist.name")} placeholder={tr("playlist.name")} onChange={(e) => setRenaming({ id: pl.id, name: e.target.value })} onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setRenaming(null); } }} />
                            <button type="submit" className="cm-pl-op cm-pl-op-text" disabled={renaming.name.trim().length === 0}>{tr("common.save")}</button>
                            <button type="button" className="cm-pl-op cm-pl-op-text" onClick={() => setRenaming(null)}>{tr("common.cancel")}</button>
                          </form>
                        ) : confirmDeleteId === pl.id ? (
                          <>
                            <div className="cm-pl-open">
                              <div className="cm-pl-cover">♪</div>
                              <div className="cm-pl-copy"><span className="cm-title">{pl.name}</span><span className="cm-sub">{tr("playlist.songCount", { count: pl.folders.length })}</span></div>
                            </div>
                            <span className="cm-pl-ops">
                              <button type="button" className="cm-pl-op cm-pl-op-text danger" onClick={() => confirmDeletePlaylist(pl.id)} aria-label={tr("playlist.confirmDeleteAria", { name: pl.name })}>{tr("playlist.confirmDelete")}</button>
                              <button type="button" className="cm-pl-op cm-pl-op-text" onClick={() => setConfirmDeleteId(null)}>{tr("common.cancel")}</button>
                            </span>
                          </>
                        ) : (
                          <>
                            <button type="button" className="cm-pl-open" title={tr("playlist.openAria", { name: pl.name })} onClick={() => { setActivePlaylist(pl.id); setView("playlist"); }}>
                              <div className="cm-pl-cover">♪</div>
                              <div className="cm-pl-copy"><span className="cm-title">{pl.name}</span><span className="cm-sub">{tr("playlist.songCount", { count: pl.folders.length })}</span></div>
                            </button>
                            <span className="cm-pl-ops">
                              <button type="button" className="cm-pl-op" title={tr("playlist.renameAria", { name: pl.name })} aria-label={tr("playlist.renameAria", { name: pl.name })} onClick={() => startRename(pl)}>✎</button>
                              <button type="button" className="cm-pl-op" title={tr("playlist.deleteAria", { name: pl.name })} aria-label={tr("playlist.deleteAria", { name: pl.name })} onClick={() => { setRenaming(null); setConfirmDeleteId(pl.id); }}>🗑</button>
                            </span>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : view === "albums" ? (
              visible.length ? (
                <div className="cm-albums">
                  {visible.map((s) => (
                    <button key={setKey(s)} className={isSelectedSet(s) ? "cm-album sel" : "cm-album"} onClick={() => play(s)}>
                      <Cover set={s} size={168} />
                      <span className="cm-album-title">{s.title}</span>
                      <span className="cm-sub">{s.artist}</span>
                    </button>
                  ))}
                </div>
              ) : <div className="cm-empty">{tr("library.emptyFiltered")}</div>
            ) : view === "artists" ? (
              visible.length ? (
                  <div className="cm-artists">
                    {artistGroups.map(([artist, list]) => (
                      <section key={artist} className="cm-artist">
                        <div className="cm-artist-head"><span>{artist}</span><span className="cm-muted">{tr("artists.albumCount", { count: list.length })}</span></div>
                        {list.map((s) => (
                          <button key={setKey(s)} className={isSelectedSet(s) ? "cm-row sel" : "cm-row"} onClick={() => play(s)}>
                            <Cover set={s} size={38} />
                            <span className="cm-title-cell"><span className="cm-title">{s.title}</span><span className="cm-sub">{s.creator} · {tr("song.difficultyCount", { count: s.diffs.length })}</span></span>
                            <span className="cm-col">{[...new Set(s.diffs.map((d) => d.keys + "K"))].join(" / ")}</span>
                          </button>
                        ))}
                      </section>
                    ))}
                  </div>
                ) : <div className="cm-empty">{tr("library.emptyFiltered")}</div>
            ) : view === "diffs" ? (
              visible.flatMap((s) => s.diffs.filter((d) => !keyFilter || d.keys === keyFilter).map((d) => (
                <button key={setKey(s) + "::" + d.file} className={isSelectedSet(s) && selected?.diff?.file === d.file ? "cm-row sel" : "cm-row"} onClick={() => play(s, d)}>
                  <Cover set={s} size={38} />
                  <span className="cm-title-cell"><span className="cm-title">{d.name}</span><span className="cm-sub">{s.title} — {s.artist}</span></span>
                  <span className="cm-col">{d.keys}K</span>
                  <span className="cm-col">{d.bpm ? d.bpm + " BPM" : "—"}</span>
              <span className="cm-col">OD {d.od} · HP {d.hp}</span>
                </button>
              )))
            ) : !visible.length ? (
              <div className="cm-empty">
                {sets.length === 0 && scan === "error"
                  ? tr("library.loadError", { error: scanError })
                  : sets.length === 0 && (scan === "idle" || scan === "loading")
                    ? tr("library.loading")
                    : view === "recent" ? tr("library.recentEditedEmpty")
                    : tr("library.emptyFiltered")}
              </div>
            ) : layout === "grid" ? (
              <>
                {visible.slice(0, gridShown).map((s) => renderSetRow(s))}
                {visible.length > gridShown && (
                  <div className="cm-grid-more">
                    <button type="button" className="cm-chip" onClick={() => setGridShown((n) => n + GRID_PAGE)}>{tr("library.showMoreGrid", { shown: gridShown, total: visible.length })}</button>
                  </div>
                )}
              </>
            ) : (
              <div data-vlist-body>
                {vlist.padTop > 0 && <div style={{ height: vlist.padTop }} aria-hidden="true" />}
                {visible.slice(vlist.range[0], vlist.range[1]).map((s, offset) => renderSetRow(s, vlist.range[0] + offset))}
                {vlist.padBottom > 0 && <div style={{ height: vlist.padBottom }} aria-hidden="true" />}
              </div>
            )}
          </div>

            </>
          )}
        </main>
        <Inspector set={activeSet} diff={selected?.diff ?? null} mode={inspectorMode} onModeChange={setInspectorMode} onClose={() => setInspectorMode("closed")} />
      </div>
      </>
      )}


      <PlayerBar
        set={playingSet ?? activeSet}
        diff={playingSet ? playingDiff : selected?.diff}
        onPrev={() => media.previous()}
        onNext={() => media.next()}
        onEnterEditor={enterEditorFromLibrary}
      />

      {paletteOpen && <LibraryPalette commands={libraryCommands} onClose={() => setPaletteOpen(false)} />}

      {picker && (
        <PlaylistPicker
          folder={picker.key}
          title={picker.title}
          anchor={{ left: picker.left, top: picker.top }}
          playlists={playlists}
          onToggle={togglePickerPlaylist}
          onCreate={createPickerPlaylist}
          onClose={() => setPicker(null)}
        />
      )}
      {quitConfirm && (
        <ExitDialog title={tr("quit.title")} cancel={tr("quit.cancel")} confirm={tr("quit.confirm")}
          performanceMode={cielSettings.performanceMode}
          onCancel={() => setQuitConfirm(false)}
          onConfirm={() => { setQuitConfirm(false); quitApp(); }} />
      )}
      {aboutOpen && <AboutDialog onClose={() => setAboutOpen(false)} />}
      {noticeView}
      {dropActive && (
        <div className="cm-drop" aria-hidden="true">
          <div className="cm-drop-card"><b>{tr("drop.title")}</b><small>{tr("drop.subtitle")}</small></div>
        </div>
      )}

    </div>
    </>
  );
}
