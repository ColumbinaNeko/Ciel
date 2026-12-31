import { DesignReaders } from "./lib/designReaders";
import { useStoryboard } from "./storyboard/useStoryboard";
import { useChartVideo } from "./hooks/useChartVideo";
import type { RelayInput } from "./hooks/useRelay";
import { ExitDialog } from "../shared/ExitDialog";
/** Ciel 编辑器壳：把画布 / 时间轴 / 技能分布 / 左右栏 / 传输条组装到媒体单例与曲库数据上。
 *  依赖注入都在这里完成，子模块只拿自己需要的回调与状态。 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { exitEditor, media, type MediaTrack } from "../media";
import type { SongDiff, SongSet } from "../app/contracts/model";
import { captureLibraryBaseline, type LibraryBaseline, assetUrl, detectBpm, isDesktop, loadChartFor, loadLibrary, loadLibraryInfo } from "../app/capabilities";
import { hashLibraryRoot, setKey, tagLibrarySets } from "../app/setIdentity";
import { destroyDesktopWindow } from "../app/desktopWindow";
import { openChartText } from "../app/capabilities";
import { useEditorMedia } from "./useEditorMedia";
import { useWaveform } from "./hooks/useWaveform";
import { useEditorClock } from "./hooks/useEditorClock";
import { shortcutOverlayIsOpen } from "./hooks/useDialog";
import { useNoteToolActions } from "./hooks/useNoteToolActions";
import { useEditorHotkeys } from "./hooks/useEditorHotkeys";
import { setEditorDirty } from "./lib/dirtyGuard";
import { makeRateId, repairRateDiffs, unsavedRateDrafts } from "./lib/rateId";
import { STORAGE_KEYS, STORAGE_PREFIXES, flushStorage, readJSON, readStorage, writeJSON, writeStorage } from "../app/storage";
import { useRealSkillset } from "./hooks/useRealSkillset";
import { useCoverTheme } from "./hooks/useCoverTheme";
import { ManiaEditor } from "./features/ManiaEditor";
import { BottomTimeline } from "./features/BottomTimeline";
import { EditorLayoutOverlay } from "./features/EditorLayoutOverlay";
import { BookmarkPanel, VersionControlPanel } from "./features/SideRailPanels";
import { AppSidebar, type SidebarEditorData } from "./components/AppSidebar";
import { DifficultyRail } from "./features/DifficultyRail";
import { SetupRail } from "./features/SetupRail";
import { SvModal } from "./features/SvModal";
import { MapSettingsPanel, type MapSettingsDiff, type MapSettingsMeta } from "./features/MapSettingsPanel";
import { remapNoteColumns } from "./lib/keyMapping";
import { registerBuiltinTools, getTool } from "./tools";
import type { RatePreview } from "./tools/base";
registerBuiltinTools();
const RegisteredRatePanel = getTool("rates")?.panel;
const RegisteredNoteToolsPanel = getTool("note_tools")?.panel as import("react").ComponentType<NoteToolsPanelProps> | undefined;
const RegisteredMapCheckPanel = getTool("map_check")?.panel as import("react").ComponentType<MapCheckPanelProps> | undefined;
import { Modal } from "./components/ui/Modal";
import { useSetupRailOpen } from "./hooks/useSetupRail";
import { TransportBar } from "./TransportBar";
import { SkillsetGraph } from "./SkillsetGraph";
import { EditorStatusBar } from "./EditorStatusBar";
import { computeStarRating } from "./lib/starRating";
import { parseOsu, type OsuChart } from "./osu";
import { createEditStore, createRestoredEditStore, countByColumn, notesSignature, useEditStore, type EditStore } from "./editStore";
import { createRateOsuText, downloadOsuFile, osuDownloadName, rateDifficultyName, serializeOsuText, verifySerializedOsu } from "./osuEdit";
import { checkNotes, notesStats } from "./noteCheck";
import { clearRecovery, createProjectVersion, findVersion, listVersions, markRecovery, readRecovery, type VersionProjectDocument, type VersionProjectSnapshot } from "./versionStore";
import { designAssetFingerprint, mergeNormalizedMapPatch, snapshotGuardEqual, snapshotMapPatch, snapshotPatchDiffers, type SnapshotGuard } from "./lib/projectSnapshot";
import type { NoteToolsPanelProps } from "./tools/note_tools/NoteToolsPanel";
import type { MapCheckPanelProps } from "./tools/map_check/MapCheckPanel";
import type { ManiaNote } from "./types";
import { formatOsuTimestamp } from "./lib/osuTimestamp";
import { derivePlaybackRate } from "./lib/playbackRate";
import { bookmarkInDirection, bookmarkKey } from "./lib/bookmarks";
import type { AudioSeekSignal, AudioSeekTransition } from "./lib/audioSeek";
import type { PlayfieldBounds } from "./lib/playfieldGeometry";
import type { AppSettings, TimingPoint, ViewState } from "./types";
import { notesToPattern } from "./lib/patterns";
import { msdSupportsKeyCount } from "./lib/msd/minacalc";
import { pushClip } from "./state/clipboardStore";
import { chartToManiaNotes, useSetRatings } from "./useSetRatings";
import { sortRailItems } from "./difficultyRail";
import { DesignView } from "./features/DesignView";
import { t } from "./i18n/core";
import { Button } from "./components/ui/Controls";
import { Menu } from "./components/ui/Menu";
import { exportChartText, downloadBlobFile, type ChartExportKind } from "./lib/chartExport";
import { saveEditedSet } from "./lib/saveEditedSet";
import { PresetBrowserModal } from "./features/PresetBrowserModal";
import type { VideoExportSource } from "./render/videoExport";
import { videoBodyMs } from "./render/timeline";
import { PpCounter } from "./features/PpCounter";
import { useCielSettings, updateCielSettings, type CielSettings } from "../shared/settings";
import { TimingView } from "./features/TimingView";
import { useReferenceMode } from "./hooks/useReferenceMode";
import { toTimingPoints } from "./lib/osuChartTiming";
import { useDocumentHistory, type DocSnapshot } from "./hooks/useDocumentHistory";
import { withinUndoCoalesceWindow } from "./lib/documentHistory";
import { canSwapReference, mergeReferenceSnapshot, type ReferenceSnapshot } from "./lib/referenceSnapshot";
import { applySetAssetNames, collectEditedTexts as collectEditedDocumentTexts, editorDocTag, suiteWithCreatedDiffs } from "./lib/documentCollect";
import { useEditorBookmarks } from "./hooks/useEditorBookmarks";
import "./styles/index.css";

const ChartImageModal = lazy(() => import("./features/ChartImageModal"));
const VideoExportModal = lazy(() => import("./features/VideoExportModal").then(m => ({ default: m.VideoExportModal })));

export type EditorShellProps = {
  /** 场景已交还给 media 之后，由外层切回曲库界面。 */
  onExit: () => void;
  /** 当前曲库曲目集；缺省时编辑器尝试用 api/songs 的第一个可用曲目作只读预览。 */
  set?: SongSet | null;
  /** 当前难度；缺省时回退到 set.diffs[0]。 */
  diff?: SongDiff | null;
  /** 切换难度时通知外层（受控；编辑器不直接改 props）。 */
  onSelectDiff?: (diff: SongDiff) => void;
  /** 打开应用设置（由 app 壳以覆盖层方式呈现，编辑器保持挂载）。 */
  onOpenSettings?: () => void;
  /** app 壳挂载的设置页插槽；有值时替换工作区卡片内容（侧栏保留）。 */
  settingsSlot?: ReactNode;
  /** 退出并保存：把编辑后的谱面作为本地曲库项目交回 app 壳。 */
  onSaveSet?: (saved: SongSet, activeFile: string, writes: import("../app/projectRepository").ChartWrite[], base: LibraryBaseline | null, suite: SongSet | null) => boolean | void | Promise<boolean | void>;
  /** 同名 folder 是否只有一个来源；有歧义时旧版裸 folder 的 Rate 草稿/书签旧键不回退读取（保留待确认）。 */
  legacyRateDraftsAllowed?: boolean;
  /** 全局 Relay 的输入源（App 持有）：编辑器挂载期间登记当前文档，退出后 App 切回曲库选中的难度。 */
  relaySource?: { current: RelayInput };
  /** 全局 Relay 的改动时间戳（App 持有）：编辑内容变化时写入，驱动 Relay 防抖重发。 */
  relayChanged?: { current: number };
};

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const noop = (): void => {};
const NO_TIMING: TimingPoint[] = [];
const NO_NOTES: ManiaNote[] = [];
const EMPTY_IDS: ReadonlySet<string> = new Set();
/** 书签持久化 I/O 注入（hook 本身不直接依赖 app/storage）。 */
const bookmarkIO = { prefix: STORAGE_PREFIXES.bookmarks, read: readStorage, write: writeJSON };

type EditorTab = "edit" | "design" | "timing";
type DesignFile = { name: string; url: string };
const EDITOR_TABS: EditorTab[] = ["edit", "design", "timing"];
const editorTabLabel = (tab: EditorTab): string => t("shell.tab." + tab);

/** Rate「创建难度」在浏览器内存里生成的新难度（不改动原 .osu，刷新后消失）。 */
type CreatedDiff = {
  id: string;
  file: string;
  diff: SongDiff;
  text: string;
  name: string;
  rate: number;
};

/** 与 App 的 toTrack 保持同一套 id / 音源规则；只有用户按下播放时才会交给 media.play。 */
function toTrack(songSet: SongSet, diff: SongDiff): MediaTrack {
  return {
    id: songSet.folder + "::" + diff.file,
    assetId: songSet.folder,
    title: songSet.title,
    artist: songSet.artist,
    audioUrl: diff.audio || songSet.audio,
    coverUrl: diff.bg ?? songSet.cover,
    rate: diff.rate,
    previewTimeMs: diff.previewTimeMs ?? undefined,
  };
}

function readInitialUpscroll(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.getAttribute("data-ciel-upscroll") === "on";
}

function formatBpm(v: number): string { return String(Math.round(v * 100) / 100); }
function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  return String(Math.floor(total / 60000)).padStart(2, "0") + ":" + String(Math.floor(total / 1000) % 60).padStart(2, "0") + "." + String(total % 1000).padStart(3, "0");
}

export function EditorShell({ onExit, set: songSet = null, diff = null, onSelectDiff, onOpenSettings, onSaveSet, settingsSlot = null, legacyRateDraftsAllowed = true, relaySource, relayChanged }: EditorShellProps) {
  const snap = useEditorMedia();
  /** App 设置（编辑器的轨道/时间轴/自动保存等项从这里的持久化偏好看）。 */
  const cielSettings = useCielSettings();
  /* ------------------------- 曲目 / 难度选择 ------------------------- */
  const [fallbackSet, setFallbackSet] = useState<SongSet | null>(null);
  useEffect(() => {
    if (songSet !== null) return;
    let alive = true;
    void (async () => {
      try {
        const list = await loadLibrary();
        // fallback 的集合来自当前曲库：标 library 来源（拿不到根指纹时为空指纹，只读曲库但不写回）。
        let libraryId = "";
        try { libraryId = hashLibraryRoot((await loadLibraryInfo()).root ?? ""); } catch { /* 根未知：library 空指纹 */ }
        if (!alive) return;
        const tagged = tagLibrarySets(list, libraryId);
        setFallbackSet(tagged.find((item) => Array.isArray(item.diffs) && item.diffs.length > 0) ?? null);
      } catch { if (alive) setFallbackSet(null); }
    })();
    return () => { alive = false; };
  }, [songSet]);
  const suite: SongSet | null = songSet ?? fallbackSet;
  /* 打开时固定来源：曲库谱面只读曲库根、本地项目只读本地存储；不再「本地优先、再回退曲库」。 */
  const suiteSourceKind = suite?.source?.kind;
  const suiteLibraryId = suite?.source?.kind === "library" ? suite.source.libraryId : "";
  const loadChart = useCallback(
    (folder: string, file: string, signal?: AbortSignal) =>
      loadChartFor(suiteSourceKind === "library" ? { kind: "library", libraryId: suiteLibraryId } : undefined, folder, file, signal),
    [suiteSourceKind, suiteLibraryId],
  );
  const [localFile, setLocalFile] = useState<string | null>(null);
  const [createdDiffs, setCreatedDiffs] = useState<CreatedDiff[]>([]);
  /* Rate 草稿按集合身份存放；旧版裸 folder 键只读兼容，读出后写入新身份键。 */
  // ?editor 直达/刷新时 songSet 为 null，回退读到的 suite 才是实际编辑的集合（C7）。
  const rateDiffsKey = suite ? STORAGE_PREFIXES.rateDiffs + setKey(suite) : null;
  const legacyRateDiffsKey = suite && legacyRateDraftsAllowed ? STORAGE_PREFIXES.rateDiffs + suite.folder : null;
  const suiteFilesKey = (suite?.diffs ?? []).map((item) => item.file + "|" + item.name + "|" + (item.rate ?? 1)).join(",");
  const createdSeqRef = useRef(0);
  /** D11：草稿读取/写回协调。挂载首轮或切键时，写 effect 要等读出的列表真正进入 state 后再写，
   *  否则会用初始空数组覆盖已存草稿。 */
  const rateDraftsLoadedRef = useRef<{ key: string; list: CreatedDiff[] } | null>(null);
  const rateDraftsPendingKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!rateDiffsKey) return;
    const stored = readStorage(rateDiffsKey) === null && legacyRateDiffsKey
      ? readJSON<CreatedDiff[]>(legacyRateDiffsKey, [])
      : readJSON<CreatedDiff[]>(rateDiffsKey, []);
    const list = Array.isArray(stored) ? stored : [];
    const suiteDiffs = suite?.diffs ?? [];
    const taken = new Set(suiteDiffs.map((item) => item.file));
    // 已随项目保存的 Rate 不再当草稿重复加载：先按稳定 draftId 匹配（改名也认），没有 draftId 的旧数据才回退 name+rate，再修复冲突 ID（C8）。
    const next = repairRateDiffs(unsavedRateDrafts(list, suiteDiffs), taken);
    rateDraftsLoadedRef.current = { key: rateDiffsKey, list: next };
    rateDraftsPendingKeyRef.current = rateDiffsKey;
    setCreatedDiffs(next);
  }, [rateDiffsKey, legacyRateDiffsKey, suiteFilesKey]);
  useEffect(() => {
    if (!rateDiffsKey) return;
    const loaded = rateDraftsLoadedRef.current;
    if (!loaded || loaded.key !== rateDiffsKey) return;
    if (rateDraftsPendingKeyRef.current === rateDiffsKey) {
      if (createdDiffs !== loaded.list) return; // 读出的列表尚未进入 state（挂载首轮/切键过渡），不能写回
      rateDraftsPendingKeyRef.current = null;
    }
    writeJSON(rateDiffsKey, createdDiffs);
  }, [createdDiffs, rateDiffsKey]);
  useEffect(() => { setLocalFile(null); }, [diff?.file, suite?.folder]);
  const activeCreated = useMemo(
    () => (localFile && !(suite?.diffs ?? []).some((item) => item.file === localFile)
      ? createdDiffs.find((item) => item.file === localFile) ?? null
      : null),
    [localFile, suite, createdDiffs],
  );
  const currentDiff: SongDiff | null = useMemo(() => {
    if (!suite) return diff;
    const local = localFile
      ? suite.diffs.find((item) => item.file === localFile) ?? createdDiffs.find((item) => item.file === localFile)?.diff
      : undefined;
    return local ?? diff ?? suite.diffs[0] ?? null;
  }, [suite, diff, localFile, createdDiffs]);
  /** 保存当前难度时补上草稿身份：新建 Rate 即使被改名，落盘后的难度仍能对回旧草稿（C8）。 */
  const saveCurrentDiff = currentDiff && activeCreated ? { ...currentDiff, draftId: activeCreated.id } : currentDiff;

  /* ------------------------- 谱面读取（Web: /api/chart；桌面: ciel_load_chart） ------------------------- */
  const [load, setLoad] = useState<{ status: "idle" | "loading" | "ready" | "error"; text?: string; error?: string; doc?: string }>({ status: "idle" });
  const [reloadTick, setReloadTick] = useState(0);
  const folder = suite?.folder ?? "";
  const file = currentDiff?.file ?? "";
  /** 当前正在载入的文档身份：load 结果只在身份一致时生效，避免切难度时把旧文本当作新底稿。 */
  const openingBase = useRef<{ key: string; pending: Promise<LibraryBaseline | null> } | null>(null);
  const docTag = suite && currentDiff ? editorDocTag(folder, file, activeCreated?.id ?? null) : "";
  useEffect(() => {
    if (docTag === "" || folder === "" || file === "") { setLoad({ status: "idle", doc: docTag }); return; }
    if (isDesktop() && suiteSourceKind === "library" && suite) {
      const key = setKey(suite);
      if (openingBase.current?.key !== key) {
        openingBase.current = { key, pending: captureLibraryBaseline(folder).catch(() => null) };
      }
    } else openingBase.current = null;
    if (activeCreated) { setLoad({ status: "ready", text: activeCreated.text, doc: docTag }); return; }
    let alive = true; const controller = new AbortController();
    setLoad({ status: "loading", doc: docTag });
    Promise.resolve(openingBase.current?.pending).then(() => loadChart(folder, file, controller.signal))
      .then((text) => { if (!alive) return; setLoad({ status: "ready", text, doc: docTag }); })
      .catch((e: unknown) => { if (!alive || (e instanceof DOMException && e.name === "AbortError")) return; setLoad({ status: "error", error: e instanceof Error ? e.message : String(e), doc: docTag }); });
    return () => { alive = false; controller.abort(); };
  }, [docTag, activeCreated, folder, file, reloadTick, loadChart]);
  const loadedText = load.status === "ready" && load.doc === docTag && typeof load.text === "string" ? load.text : null;
  const chart: OsuChart | null = useMemo(() => (loadedText !== null ? parseOsu(loadedText) : null), [loadedText]);
  const baseNotes = useMemo(() => chartToManiaNotes(chart), [chart]);
  /* 每个「曲目::难度」对应一个编辑会话；本次会话内切走再切回仍保留编辑与撤销历史。 */
  const storesRef = useRef<Map<string, EditStore>>(new Map());
  const storeKey = suite && currentDiff && chart ? docTag : null;
  let editStore: EditStore | null = null;
  if (storeKey !== null) {
    let cached = storesRef.current.get(storeKey);
    if (!cached) { cached = createEditStore(baseNotes); storesRef.current.set(storeKey, cached); }
    editStore = cached;
  }
  const editState = useEditStore(editStore);
  const notes = storeKey !== null ? editState.notes : NO_NOTES;
  const stats = useMemo(() => (chart ? notesStats(notes) : null), [chart, notes]);
  const baseTimingPoints = useMemo(() => toTimingPoints(chart), [chart]);
  /** 时序页的内存编辑：只在同一份文档（docTag）下生效；切谱或重载时回到底稿。 */
  // 非音符编辑按文档键（docTag）分槽保存：切到另一个难度再切回来不会丢时序/预览修改。
  const [timingEdits, setTimingEdits] = useState<Record<string, TimingPoint[]>>({});
  // 右侧谱面设置的字段修改也按文档保存，切换难度/切回不丢。
  const [mapPatches, setMapPatches] = useState<Record<string, { meta: Partial<MapSettingsMeta>; diff: Partial<MapSettingsDiff> }>>({});
  /** 当前音符选区的时间范围（右侧栏 SV 工具的区间预填/“使用选区”用）；无选区时为 null。 */
  const [selectionRange, setSelectionRange] = useState<{ start: number; end: number; count: number } | null>(null);
  type DocSnap = DocSnapshot;
  /** 统一文档历史：每份谱面（docTag）一条栈，音符 + 时序 + 预览 + 元数据作为同一个 document 一起快照/回放。 */
  const docHistory = useDocumentHistory();
  function captureDocSnapshot(): DocSnap | null { return docHistory.capture(); }
  function recordUndo(snap: DocSnap | null): void { docHistory.record(snap); }
  /** 连续输入合并：同一文档同一字段在窗口内只留一个撤销步；换字段、超时或撤销/重做后重新计步（E4/C6）。 */
  const undoCoalesceRef = useRef<{ doc: string; key: string; at: number } | null>(null);
  const UNDO_INPUT_MERGE_MS = 900;
  function resetUndoCoalesce(): void { undoCoalesceRef.current = null; }
  function pushUndo(coalesceKey?: string): void {
    if (storeKey === null) return;
    const now = Date.now();
    if (coalesceKey && withinUndoCoalesceWindow(undoCoalesceRef.current, docTag, coalesceKey, now, UNDO_INPUT_MERGE_MS)) {
      undoCoalesceRef.current = { doc: docTag, key: coalesceKey, at: now };
      return;
    }
    undoCoalesceRef.current = coalesceKey ? { doc: docTag, key: coalesceKey, at: now } : null;
    docHistory.push();
  }
  const timingPoints = timingEdits[docTag] ?? baseTimingPoints;
  /** 时序点输入合并键：点数不变且同一批点/字段被连续改写时共用一步撤销；增删/改结构可另起一步。 */
  function timingCoalesceKey(next: TimingPoint[]): string | undefined {
    if (next.length !== timingPoints.length) return undefined;
    const changed: string[] = [];
    for (let i = 0; i < next.length; i++) {
      const a = timingPoints[i]; const b = next[i];
      if (a === b) continue;
      const fields: string[] = [];
      for (const k of ["time", "bpm", "sv", "meter", "volume", "sampleSet", "sampleIndex", "kiai", "omitFirstBarline"] as const) {
        if ((a as unknown as Record<string, unknown>)[k] !== (b as unknown as Record<string, unknown>)[k]) fields.push(k);
      }
      if (fields.length) changed.push(a.id + ":" + fields.join("+"));
    }
    return changed.length ? "timing:" + changed.join("|") : undefined;
  }
  function setTimingPoints(points: TimingPoint[]): void {
    if (storeKey === null) return;
    pushUndo(timingCoalesceKey(points));
    setTimingEdits((prev) => {
      const next = { ...prev };
      if (JSON.stringify(points) === JSON.stringify(baseTimingPoints)) delete next[docTag]; else next[docTag] = points;
      return next;
    });
  }
  const baseKeys = chart?.keys ?? currentDiff?.keys ?? 4;
  // 改键数后（列映射补丁）以补丁里的 keyCount 为准：序列化 CircleSize/x、画布列数都用它；撤销回放 patch 时一起恢复。
  const keys = (mapPatches[docTag]?.diff.keyCount as number | undefined) ?? baseKeys;
  const notesEndMs = stats ? Math.max(stats.lastEndMs, stats.lastMs, 0) : 0;
  // 保留 PreviewTime 原值：-1 未设置、0 显式零、正数位置分开；只在播放游标处取 max(0,...)。
  const diffPreview = typeof currentDiff?.previewTimeMs === "number" && Number.isFinite(currentDiff.previewTimeMs) ? currentDiff.previewTimeMs : -1;
  const basePreview = chart ? chart.previewTimeMs : diffPreview;
  const [previewEdits, setPreviewEdits] = useState<Record<string, number>>({});
  const editedPreview = Object.prototype.hasOwnProperty.call(previewEdits, docTag) ? previewEdits[docTag] : basePreview;
  const previewTime = Math.max(0, editedPreview);
  const selection = editState.selection;
  const selectionCount = selection.size;
  /** 当前选区的图案表示，供预设浏览器保存。 */
  const selectionPattern = useMemo(
    () => notesToPattern(notes.filter((n) => selection.has(n.id)), timingPoints),
    [notes, selection, timingPoints],
  );
  const selectionHolds = useMemo(
    () => notes.filter((n) => selection.has(n.id) && n.endTime !== undefined && n.endTime > n.startTime).length,
    [notes, selection],
  );
  const holdCount = useMemo(
    () => notes.filter((n) => n.endTime !== undefined && n.endTime > n.startTime).length,
    [notes],
  );
  const svSelectionRange = useMemo(() => {
    const chosen = notes.filter((n) => selection.has(n.id));
    if (chosen.length < 2) return null;
    let start = Infinity, end = -Infinity;
    for (const n of chosen) { start = Math.min(start, n.startTime); end = Math.max(end, n.endTime ?? n.startTime); }
    return { start, end, count: chosen.length };
  }, [notes, selection]);
  const storeRef = useRef<EditStore | null>(null);
  storeRef.current = editStore;
  const notesRef = useRef<ManiaNote[]>(notes);
  notesRef.current = notes;
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const textRef = useRef<string | null>(loadedText);
  textRef.current = loadedText;

  /* ------------------------- 共享 media 时钟适配 ------------------------- */
  const expectedTrack: MediaTrack | null = useMemo(() => (suite && currentDiff ? toTrack(suite, currentDiff) : null), [suite, currentDiff]);
  const persistedDesign = suite?.design ?? null;
  const persistedAudioUrl = persistedDesign?.audioName && suite?.audio ? suite.audio : null;
  const persistedBgUrl = persistedDesign?.bgName && suite?.cover ? suite.cover : null;
  const persistedVideoUrl = persistedDesign?.video ?? null;
  const persistedAudioFile: DesignFile | null = persistedAudioUrl && persistedDesign?.audioName ? { name: persistedDesign.audioName, url: persistedAudioUrl } : null;
  const persistedBgFile: DesignFile | null = persistedBgUrl && persistedDesign?.bgName ? { name: persistedDesign.bgName, url: persistedBgUrl } : null;
  const persistedVideoFile: (DesignFile & { offsetMs: number }) | null = persistedVideoUrl && persistedDesign?.videoName ? { name: persistedDesign.videoName, url: persistedVideoUrl, offsetMs: persistedDesign.videoOffsetMs ?? 0 } : null;
  const [designAudio, setDesignAudio] = useState<DesignFile | null>(() => persistedAudioFile);
  /** 设计页替换过音频时，播放/波形/检测都改用有效的新音频（旧音轨只用于原曲库标识）。
   *  交换主/参考或切到同音频兄弟难度时沿用媒体快照里同一个音轨 id，保证播放/进度/PP/队列不中断。 */
  /** 当前编辑难度应有的 track（同音频切换兄弟/Rate 难度时 id、rate、名称随难度更新）。 */
  const baseTrack: MediaTrack | null = useMemo(() => {
    if (!expectedTrack) return null;
    const audioUrl = designAudio?.url || expectedTrack.audioUrl || "";
    const id = designAudio?.url ? expectedTrack.id + "::design::" + designAudio.name : expectedTrack.id;
    if (!designAudio?.url && id === expectedTrack.id) return expectedTrack;
    return { ...expectedTrack, id, audioUrl };
  }, [expectedTrack, designAudio]);
  const playbackTrack: MediaTrack | null = useMemo(() => {
    if (!baseTrack) return null;
    const live = snap.track;
    // 同一音源沿用 media 里的 track id 保证时钟/进度连续；元数据由下面的 effect 接管。
    if (live && (live.audioUrl || "") === (baseTrack.audioUrl || "") && live.id !== baseTrack.id) {
      return { ...baseTrack, id: live.id };
    }
    return baseTrack;
  }, [baseTrack, snap.track?.id, snap.track?.audioUrl]);
  // 同音频难度切换：让 media 的 track 元数据跟上当前难度（退出编辑器后曲库才能指回正确难度/倍率）。
  useEffect(() => {
    const live = snap.track;
    if (!baseTrack || !live || live.id === baseTrack.id) return;
    if ((live.audioUrl || "") !== (baseTrack.audioUrl || "")) return;
    media.adoptTrack(baseTrack);
  }, [baseTrack, snap.track]);
  const playbackTrackId = playbackTrack?.id ?? null;
  const detectAudioUrl = (playbackTrack?.audioUrl ?? "").trim();
  /** Rate 难度：谱面时间 = 音频时间 ÷ timeScale（音符/红线已按倍率缩放，音频仍是原文件）。 */
  const timeScale = activeCreated?.rate ?? currentDiff?.rate ?? 1;
  const waveform = useWaveform(playbackTrack?.audioUrl ?? null);
  const trackMatches = playbackTrackId !== null && snap.track !== null && snap.track.id === playbackTrackId;
  // 编辑器里统一用「谱面时间」：Rate 难度下谱面时间 = 音频时间 ÷ timeScale（音频实际按 PP × timeScale 播放）。
  const durationMs = trackMatches ? snap.durationMs / timeScale : 0;
  const totalMs = durationMs > 0 ? durationMs : notesEndMs;
  const spanRef = useRef(totalMs);
  spanRef.current = totalMs;
  const clockSnap = useMemo(
    () => ({
      ...snap,
      positionMs: snap.positionMs / timeScale,
      durationMs: snap.durationMs / timeScale,
      // clock 的 virtual 以谱面时间为单位，速率 = PP 倍率（音频实际 speed 是 PP × timeScale，位置也要 ÷ timeScale）。
      playbackRate: snap.playbackRate ?? 1,
    }),
    [snap, timeScale],
  );
  const { getCurrentTime: getMediaTime, playingNow, markSeek, readVisual, isVisualSeekActive: visualSeekActive, beginVisualSeek, cancelVisualSeek } = useEditorClock(clockSnap, trackMatches, durationMs, timeScale);
  const localMsRef = useRef(0);
  const [seekSignal, setSeekSignal] = useState<AudioSeekSignal>({ revision: 0, transition: "instant", targetTime: 0 });
  const bumpSeek = useCallback((targetTime: number, transition: AudioSeekTransition) => {
    setSeekSignal((s) => ({ revision: s.revision + 1, transition, targetTime }));
  }, []);
  const [localTick, setLocalTick] = useState(0);
  const useMediaClock = trackMatches && durationMs > 0;
  const getCurrentTime = useCallback(() => useMediaClock ? getMediaTime() : localMsRef.current, [useMediaClock, getMediaTime]);
  /** 画面用的视觉时间：在实时时间上叠一层 seek 缓动，跳转时轨道滑向目标而不是硬切。 */
  const getVisualCurrentTime = useCallback((frameNow = performance.now()) => readVisual(getCurrentTime(), frameNow), [readVisual, getCurrentTime]);
  const isVisualSeekActive = useCallback((frameNow = performance.now()) => visualSeekActive(frameNow), [visualSeekActive]);
  const currentMs = clamp(getCurrentTime(), 0, Math.max(totalMs, 1));
  const pendingSeekRef = useRef<number | null>(null);
  const pendingSeekRetryRef = useRef(0);
  const seekTo = useCallback((ms: number, transition: AudioSeekTransition = "instant") => {
    const max = Math.max(0, spanRef.current);
    const target = clamp(Math.round(Number.isFinite(ms) ? ms : 0), 0, max > 0 ? max : Number.MAX_SAFE_INTEGER);
    const now = performance.now();
    // 先记下跳转前的画面位置：平滑滚动时轨道从这里滑向目标。
    const previousVisual = readVisual(getCurrentTime(), now);
    localMsRef.current = target;
    const s = media.getSnapshot();
    // seekTo 的参数是谱面时间；媒体/音频是原始音频时间：音频时间 = 谱面时间 × timeScale。
    if (s.track !== null && playbackTrackId !== null && s.track.id === playbackTrackId && s.durationMs > 0) {
      const seekResult = media.seek(target * timeScale);
      if (seekResult.ok) {
        pendingSeekRef.current = null;
        pendingSeekRetryRef.current = 0;
        markSeek(target);
      } else {
        // seek 未成功：不把时钟锁到目标，保留待定位请求，等重试或音频再次就绪后再落位（F5）。
        pendingSeekRef.current = target;
        pendingSeekRetryRef.current = 0;
        setLocalTick((n) => n + 1);
      }
    } else {
      pendingSeekRef.current = target;
      setLocalTick((n) => n + 1);
    }
    beginVisualSeek(previousVisual, target, cielSettings.smoothScrolling ? transition : "instant", now);
    bumpSeek(target, transition);
  }, [playbackTrackId, bumpSeek, timeScale, markSeek, readVisual, getCurrentTime, beginVisualSeek, cielSettings.smoothScrolling]);

  // 进入编辑器：拿到媒体控制权（暂停曲库播放，不换曲）。
  useEffect(() => {
    if (media.getSnapshot().owner !== "editor") media.enterEditor();
    return () => { /* 离开由 handleExit 调 exitEditor 负责 */ };
  }, []);

  // Rate 难度：让音频实际按 PP × timeScale 播放（snapshot.playbackRate 仍是 PP 倍率，界面上的 25/50/75/100% 不变）。
  useEffect(() => {
    cancelVisualSeek();
    media.setTimeScale(timeScale);
    return () => { media.setTimeScale(media.getSnapshot().track?.rate ?? 1); };
  }, [timeScale, cancelVisualSeek]);

  // 切换难度：旧音源若还在播先暂停；本地游标与待定位归零。
  useEffect(() => {
    const s = media.getSnapshot();
    if (s.playing && s.track?.id !== playbackTrackId) media.pause();
    pendingSeekRef.current = null;
    pendingSeekRetryRef.current = 0;
    localMsRef.current = 0;
    cancelVisualSeek();
    setLocalTick((n) => n + 1);
  }, [playbackTrackId, cancelVisualSeek]);

  // 关闭「平滑滚动」时，正在进行的视觉缓动立即结束，画面回到实时时钟。
  useEffect(() => {
    if (!cielSettings.smoothScrolling) cancelVisualSeek();
  }, [cielSettings.smoothScrolling, cancelVisualSeek]);

  // 音源元数据就绪后，应用按下播放/定位时记录的目标时间。
  useEffect(() => {
    if (!trackMatches || pendingSeekRef.current === null || snap.durationMs <= 0) return;
    const target = clamp(pendingSeekRef.current, 0, snap.durationMs / timeScale);
    const seekResult = media.seek(target * timeScale);
    if (!seekResult.ok) {
      // seek 失败：保留待定位请求并有限重试；不提前 markSeek，画面/时钟保持原位置（F5）。
      if (pendingSeekRetryRef.current < 2) {
        pendingSeekRetryRef.current += 1;
        const timer = window.setTimeout(() => setLocalTick((n) => n + 1), 120);
        return () => window.clearTimeout(timer);
      }
      // 重试耗尽：清理残留的待定位请求并把游标对齐媒体真实位置，避免 pendingSeekRef 永久挂着无恢复触发。
      pendingSeekRef.current = null;
      pendingSeekRetryRef.current = 0;
      const actual = media.getSnapshot();
      localMsRef.current = clamp(actual.positionMs / timeScale, 0, Math.max(totalMs, 0));
      cancelVisualSeek();
      setLocalTick((n) => n + 1);
      return;
    }
    pendingSeekRef.current = null;
    pendingSeekRetryRef.current = 0;
    markSeek(target);
    localMsRef.current = target;
  }, [trackMatches, snap.durationMs, snap.track, timeScale, markSeek, localTick, totalMs, cancelVisualSeek]);

  /** 保存已落盘、仅草稿清理写失败时的提示：用户关闭提示后再继续退出，避免提示随编辑器卸载而看不见。 */
  const exitAfterNoticeRef = useRef(false);
  function finishSavedExit(): void {
    clearRecovery(versionStoreKey ?? undefined);
    editStore?.markSaved();
    setExitPrompt(false);
    leaveEditor();
  }
  /** 保存 / 丢弃之后离开编辑器：这次若是桌面关窗触发的，就真正销毁窗口；否则只回到曲库。 */
  function leaveEditor(): void {
    const closeWindow = closeAfterExitRef.current;
    closeAfterExitRef.current = false;
    exitAfterNoticeRef.current = false;
    setEditorDirty(false);
    exitEditor(media);
    if (!closeWindow) { onExit(); return; }
    // 关窗前把防抖中的存储写盘也落下去，避免最后 200ms 的改动随窗口销毁丢失。
    void flushStorage().catch(() => false).then((flushed) => {
      if (!flushed && !window.confirm(t("shell.closeStorageFailed"))) { onExit(); return; }
      return destroyDesktopWindow().then((closed) => { if (!closed) onExit(); });
    });
  }
  function handleExit(): void {
    // 弹保存确认时不要暂停：退出后曲库要继续继承当前的播放状态与进度。
    closeAfterExitRef.current = false;
    // 退出拦按「项目」是否脏判断，而不是看当前 editStore 是否存在：
    // 切换难度时当前文档可能还在读取或读取失败（editStore 为 null），但其它难度的修改仍必须被拦住。
    if (documentDirty) { setExitPrompt(true); return; }
    leaveEditor();
  }
  // Esc 兜底：音符区自己的逐级后退（取消拖动→清选区→切选择工具）在捕获阶段先处理并 preventDefault；
  // 没被消费的 Esc 就返回曲库（未保存修改走退出确认）。对话框/菜单/输入控件各自处理 Esc 时不抢。
  const escExitRef = useRef(handleExit);
  escExitRef.current = handleExit;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (settingsSlot || event.repeat || event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
      const el = event.target as HTMLElement | null;
      const tag = el?.tagName;
      if ((tag === "INPUT" && (el as HTMLInputElement).type !== "range") || tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable) return;
      if (shortcutOverlayIsOpen()) return;
      // 标记已消费：退出后同一事件若再流到曲库层的 Esc 处理（场景切换后），不能再弹“退出 Ciel？”确认。
      event.preventDefault();
      escExitRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settingsSlot]);
  /** 桌面壳关窗请求（标题栏关闭按钮 / Alt+F4）：有未保存修改时先弹确认，确认后关窗而不是只回曲库。 */
  function handleWindowCloseRequest(): void {
    closeAfterExitRef.current = true;
    // 同 handleExit：当前难度未就绪（读取中/失败）也不能绕过项目级未保存拦截。
    if (documentDirty) { setExitPrompt(true); return; }
    leaveEditor();
  }
  function exitSummary(): string {
    const changed = new Set([...Object.keys(timingEdits), ...Object.keys(previewEdits), ...Object.keys(mapPatches)]);
    for (const [key, store] of storesRef.current) if (store.getState().dirty) changed.add(key);
    for (const item of createdDiffs) changed.add(editorDocTag(folder, item.file, item.id));
    if (timingDirty || previewDirty || metaDirty || editState.dirty) changed.add(docTag);
    const library = isDesktop() && suiteSourceKind === "library" && !!suiteLibraryId;
    const destination = createdDiffs.length
      ? t(library ? "shell.exitBodyRateLibrary" : "shell.exitBodyRateLocal")
      : t(library ? "shell.exitLibrary" : "shell.exitLocal");
    const count = assetDirty ? (suite?.diffs.length ?? 0) + createdDiffs.length : changed.size;
    return t("shell.exitScope", { count }) + " " + destination;
  }
  function cancelExitPrompt(): void {
    closeAfterExitRef.current = false;
    setExitPrompt(false);
  }
  /** 保存并退出：当前难度写成新的 .osu 文本，连同其它难度（含本次创建的 Rate）一起存成本地曲库项目。 */
  async function saveAndExit(): Promise<void> {
    if (savingRef.current) return;
    const text = serializeCurrent();
    if (text === null) {
      // 当前难度不可用（仍在读取 / 读取失败 / 无文档）：不能宣称已保存，也不清理恢复标记、不退出。
      // 其它难度的修改仍留在 storesRef 与各编辑槽里，用户取消后可重试读取或切回可用难度再保存。
      setNotice({ title: t("nav.file"), body: t("shell.saveCurrentUnavailable") });
      return;
    }
    savingRef.current = true;
    try {
      let editedTexts: Record<string, string>;
      try {
        editedTexts = await collectEditedDocumentTexts({
          suite: suite ?? { folder: "", diffs: [] },
          createdDiffs,
          currentFile: currentDiff?.file ?? null,
          slots: { stores: storesRef.current, timingEdits, previewEdits, mapPatches },
          loadChart,
          assetNames: {
            audio: designAudio?.name ?? null,
            background: designBg?.name ?? null,
            backgroundRemoved,
            video: designVideo?.name ? { name: designVideo.name, offsetMs: designVideo.offsetMs ?? 0 } : null,
            videoRemoved,
          },
        });
      } catch (error) {
        const file = error instanceof Error ? error.message : String(error);
        setNotice({ title: t("nav.file"), body: t("shell.saveFailedFiles", { files: file }) });
        return;
      }
      const nextDesign = designAudio || designBg || designVideo ? {
        audioName: designAudio?.name ?? null,
        bgName: designBg?.name ?? null,
        video: designVideo?.url ?? null,
        videoName: designVideo?.name ?? null,
        videoOffsetMs: designVideo?.offsetMs ?? 0,
      } : null;
      const result = await saveEditedSet({
        text, suite: suiteWithCreatedDiffs(suite, createdDiffs), currentDiff: saveCurrentDiff, diffName, keys, bpm: bpmNumeric ?? null,
        meta: { title: mapSettingsMeta.title, artist: mapSettingsMeta.artist, creator: mapSettingsMeta.creator },
        fallbackTitle: title, fallbackArtist: artist, cover: designBgUrl || null,
        audio: designAudio?.url ?? expectedTrack?.audioUrl ?? null, bpmFallback: suite?.bpm ?? null,
        editedTexts,
        replaceAudio: designAudio !== null,
        replaceCover: designBg !== null || backgroundRemoved,
        design: nextDesign,
      });
      if (!result.ok) {
        setNotice({ title: t("nav.file"), body: t("shell.saveFailedFiles", { files: result.failedFiles.join(", ") }) });
        return;
      }
      if (!onSaveSet || await onSaveSet(result.set, result.activeFile, result.writes, await openingBase.current?.pending ?? null, suite) === false) {
        setNotice({ title: t("nav.file"), body: t("shell.saveIndexFailed") });
        return;
      }
      // 仅在成功落盘后清理已保存的 Rate 草稿；保存失败时保留草稿可重试。
      if (rateDiffsKey && createdDiffs.length > 0) {
        const savedIds = new Set(createdDiffs.map((c) => c.id));
        const stored = readJSON<CreatedDiff[]>(rateDiffsKey, []);
        const left = (Array.isArray(stored) ? stored : []).filter((c) => !savedIds.has(c.id));
        if (!writeJSON(rateDiffsKey, left)) {
          // 草稿清理写失败：保留内存草稿并提示；关闭提示后再退出，已保存的项目不受影响（下次载入按 draftId 去重）。
          exitAfterNoticeRef.current = true;
          setNotice({ title: t("nav.file"), body: t("shell.rateDraftCleanupFailed") });
          return;
        }
        setCreatedDiffs(left);
      }
      finishSavedExit();
    } catch (error) {
      const reason = error instanceof Error ? error.message : "";
      const message = reason === "external-change" || reason === "exists" ? "shell.saveConflict"
        : reason === "rollback-failed" ? "shell.rollbackFailed" : "shell.saveIndexFailed";
      setNotice({ title: t("nav.file"), body: t(message) });
    } finally {
      savingRef.current = false;
    }
  }
  function togglePlayback(): void {
    if (!suite || !currentDiff || !playbackTrack) return;
    const s = media.getSnapshot();
    const url = playbackTrack.audioUrl?.trim() ?? "";
    if (s.playing && s.track?.id === playbackTrack.id) { media.pause(); return; }
    if (url === "") return;
    if (s.track?.id === playbackTrack.id && s.error !== "no-audio" && s.durationMs > 0) { media.toggle(); return; }
    // 未就绪也把目标位置交给 MediaService：先 seek 再播放，避免先从曲首出声再跳到位置（F4）。
    const startAtMs = localMsRef.current > 0 ? Math.round(clamp(localMsRef.current, 0, Math.max(totalMs, 0))) * timeScale : undefined;
    pendingSeekRef.current = null;
    pendingSeekRetryRef.current = 0;
    media.play(playbackTrack, { owner: "editor", startAtMs });
  }

  /* ------------------------- 视图 / 布局设置 ------------------------- */
  const [view, setView] = useState<ViewState>({ scrollSpeed: 25, snapDivisor: 4, snapFree: false, snapGrid: true });
  /* 直接由共享设置派生，不再拷贝成本地 state（设置页/浮层改动即时生效）。 */
  const settings = useMemo<AppSettings>(() => ({
    playfieldScale: cielSettings.playfieldScale, dimBackground: cielSettings.dimBackground, playfieldHitPosition: 0,
    noteHeightScale: cielSettings.noteHeightScale, longNoteBodyScale: cielSettings.longNoteBodyScale,
    upscroll: cielSettings.upscroll, backgroundBlur: cielSettings.backgroundBlur, smoothScrolling: cielSettings.smoothScrolling,
    showTimingLines: cielSettings.showTimingLines, svPreview: cielSettings.svPreviewPlayback,
  }), [cielSettings.playfieldScale, cielSettings.dimBackground, cielSettings.noteHeightScale, cielSettings.longNoteBodyScale, cielSettings.upscroll, cielSettings.backgroundBlur, cielSettings.smoothScrolling, cielSettings.showTimingLines, cielSettings.svPreviewPlayback]);
  const [layoutEditing, setLayoutEditing] = useState(false);
  const playfieldBoundsRef = useRef<PlayfieldBounds | null>(null);
  /** 布局浮层改动即时写回持久化偏好（只映射 Ciel 设置里有对应字段的那些）。 */
  const patchSettings = useCallback((patch: Partial<AppSettings>) => {
    const toCiel: Partial<CielSettings> = {};
    if (patch.playfieldScale !== undefined) toCiel.playfieldScale = patch.playfieldScale;
    if (patch.dimBackground !== undefined) toCiel.dimBackground = patch.dimBackground;
    if (patch.noteHeightScale !== undefined) toCiel.noteHeightScale = patch.noteHeightScale;
    if (patch.longNoteBodyScale !== undefined) toCiel.longNoteBodyScale = patch.longNoteBodyScale;
    if (patch.upscroll !== undefined) toCiel.upscroll = patch.upscroll;
    if (patch.backgroundBlur !== undefined) toCiel.backgroundBlur = patch.backgroundBlur;
    if (patch.smoothScrolling !== undefined) toCiel.smoothScrolling = patch.smoothScrolling;
    if (patch.showTimingLines !== undefined) toCiel.showTimingLines = patch.showTimingLines;
    if (patch.svPreview !== undefined) toCiel.svPreviewPlayback = patch.svPreview;
    if (Object.keys(toCiel).length) updateCielSettings(toCiel);
  }, []);

  /* ------------------------- 顶部页签：编辑 / 设计 / 时序 ------------------------- */
  const [activeTab, setActiveTab] = useState<EditorTab>("edit");
  const moveNotesWithTiming = cielSettings.moveNotesWithTiming;
  /** 设计页里选的文件只生成内存 object URL 做即时预览，不写回曲库，也不重建音轨。 */
  const [designBg, setDesignBg] = useState<DesignFile | null>(() => persistedBgFile);
  const [backgroundRemoved, setBackgroundRemoved] = useState(false);
  const [designVideo, setDesignVideo] = useState<(DesignFile & { offsetMs: number }) | null>(() => persistedVideoFile);
  const [videoRemoved, setVideoRemoved] = useState(false);
  // 文档级脏标记：音符之外，时序/预览点/元数据字段/设计资源改了也算未保存。
  const timingDirty = JSON.stringify(timingPoints) !== JSON.stringify(baseTimingPoints);
  const previewDirty = editedPreview !== basePreview;
  const currentMapPatch = mapPatches[docTag];
  docHistory.setCurrent(docTag && storeKey ? { doc: docTag, notes, timing: timingPoints, preview: editedPreview, patch: currentMapPatch } : null);
  const canUndoDoc = storeKey !== null && docHistory.canUndo(docTag);
  const canRedoDoc = storeKey !== null && docHistory.canRedo(docTag);
  // 值比较而不是「补丁非空」：把字段改回原值（或撤销恢复）后 dirty 要清掉。
  const baseMetaValues: Record<string, string> = {
    title: suite?.title?.trim() || chart?.title?.trim() || "",
    titleUnicode: chart?.titleUnicode ?? "",
    artist: suite?.artist?.trim() || chart?.artist?.trim() || "",
    artistUnicode: chart?.artistUnicode ?? "",
    creator: chart?.creator || suite?.creator || "",
    source: chart?.source ?? "",
    tags: chart?.tags ?? "",
    beatmapSetId: chart?.beatmapSetId ?? "",
  };
  const baseDiffValues: Record<string, unknown> = {
    name: currentDiff?.name?.trim() || chart?.version.trim() || "",
    overallDifficulty: chart?.od ?? currentDiff?.od ?? 0,
    hpDrainRate: chart?.hp ?? currentDiff?.hp ?? 0,
    keyCount: baseKeys,
    beatmapId: chart?.beatmapId ?? "",
  };
  const metaDirty = !!currentMapPatch && (Object.entries(currentMapPatch.meta).some(([k, v]) => v !== undefined && v !== baseMetaValues[k]) || Object.entries(currentMapPatch.diff).some(([k, v]) => v !== undefined && v !== baseDiffValues[k]));
  const assetDirty =
    (designAudio?.url ?? null) !== (persistedAudioUrl ?? null)
    || (designBg?.url ?? null) !== (persistedBgUrl ?? null)
    || backgroundRemoved
    || (designVideo?.url ?? null) !== (persistedVideoUrl ?? null)
    || (designVideo?.offsetMs ?? 0) !== (persistedDesign?.videoOffsetMs ?? 0)
    || videoRemoved;
  // 多难点：切走的难度改过音符也算未保存（storesRef 里每个难度一个 EditStore 缓存）。
  let anyNoteDirty = false;
  for (const cached of storesRef.current.values()) { try { if (cached.getState().dirty) { anyNoteDirty = true; break; } } catch { /* ignore */ } }
  // 其它难度槽里还存在非音符编辑时也算未保存（切走后退出/关窗不能静默丢掉）。
  const otherNonNoteDirty = Object.keys(timingEdits).some((k) => k !== docTag) || Object.keys(previewEdits).some((k) => k !== docTag) || Object.keys(mapPatches).some((k) => k !== docTag);
  const documentDirty = editState.dirty || anyNoteDirty || timingDirty || previewDirty || metaDirty || assetDirty || otherNonNoteDirty || createdDiffs.length > 0;
  // 浏览器/WebView 关闭或刷新前的兜底提示（异步写入无法在此等待，只拦下误关）。
  useEffect(() => {
    if (!documentDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [documentDirty]);
  // 桌面壳原生关窗请求：有未保存修改时打开保存确认（由 App 壳转发事件）。
  useEffect(() => { setEditorDirty(documentDirty); return () => setEditorDirty(false); }, [documentDirty]);
  useEffect(() => {
    const onExitRequest = () => handleWindowCloseRequest();
    window.addEventListener("ciel:editor-exit-request", onExitRequest);
    return () => window.removeEventListener("ciel:editor-exit-request", onExitRequest);
  }, [documentDirty]);
  // 设计资源（音频/背景/视频）是 set 级：同一套谱面的所有难度共用，切难度不重置（保存时 cover/audio 也写 set 级字段）。

  /* ------------------------- 左侧栏（难度列表与工具入口） ------------------------- */
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const diffPanelOpen = cielSettings.difficultyPanelOpen;
  const [rateOpen, setRateOpen] = useState(false);
  const [ratePreview, setRatePreview] = useState<RatePreview | null>(null);
  const ratePreviewActive = rateOpen && ratePreview !== null;
  /** 底部时间轴的波形灵敏度（滚轮调节，0.5..3）；由 BottomTimeline 的 onSensitivity 写回（E11）。 */
  const [timelineSensitivity, setTimelineSensitivity] = useState(1);
  // 试听倍率的单一派生源（F7）：慢放键按住 > Rate 面板试听 > 底部速度基准；只由一个 effect 写入 media。
  const [basePlaybackRate, setBasePlaybackRate] = useState<number>(() => {
    const saved = media.getSnapshot().playbackRate;
    return Number.isFinite(saved) && saved > 0 ? saved : 1;
  });
  const [slowMoHeld, setSlowMoHeld] = useState(false);
  const derivedPlaybackRate = derivePlaybackRate({
    baseRate: basePlaybackRate,
    previewRate: ratePreviewActive && ratePreview ? ratePreview.rate : null,
    slowMo: slowMoHeld,
  });
  useEffect(() => {
    media.setPlaybackRate(derivedPlaybackRate);
  }, [derivedPlaybackRate]);
  useEffect(() => {
    if (ratePreviewActive && ratePreview) {
      media.setPreservesPitch(ratePreview.keepPitch);
      return;
    }
    // 非预览（底部速度/慢放/退出）的保持音高跟随设置项；变速面板的「不改变音高」只作用于面板试听期间（D4）。
    media.setPreservesPitch(cielSettings.keepPitchWhenSlowed);
  }, [ratePreviewActive, ratePreview?.keepPitch, cielSettings.keepPitchWhenSlowed]);
  const keepPitchRef = useRef(cielSettings.keepPitchWhenSlowed);
  keepPitchRef.current = cielSettings.keepPitchWhenSlowed;
  const basePlaybackRateRef = useRef(basePlaybackRate);
  basePlaybackRateRef.current = basePlaybackRate;
  useEffect(() => () => {
    media.setPlaybackRate(basePlaybackRateRef.current);
    media.setPreservesPitch(keepPitchRef.current);
  }, []);
  const [noteToolsOpen, setNoteToolsOpen] = useState(false);
  const [mapCheckOpen, setMapCheckOpen] = useState(false);
  const [presetOpen, setPresetOpen] = useState(false);
  const [notice, setNotice] = useState<{ title: string; body: string } | null>(null);
  const [imageOpen, setImageOpen] = useState(false);
  // Defer first mount, then retain dialog options across close/reopen.
  const [videoExportOpen, setVideoExportOpen] = useState<boolean | null>(null);
  const [exitPrompt, setExitPrompt] = useState(false);
  /** 本次退出确认是否来自桌面关窗（true 时保存 / 丢弃后销毁窗口，而不只是回曲库）。 */
  const closeAfterExitRef = useRef(false);
  const savingRef = useRef(false);
  // 默认收缩成紧凑一行；用户展开/收起的选择记在本机。
  const [skillsetCollapsed, setSkillsetCollapsed] = useState<boolean>(() => {
    const saved = readStorage(STORAGE_KEYS.skillsetCollapsed);
    if (saved === "0" || saved === "1") return saved === "1";
    return false;
  });
  const toggleSkillsetCollapsed = () => setSkillsetCollapsed((v) => {
    const next = !v;
    writeStorage(STORAGE_KEYS.skillsetCollapsed, next ? "1" : "0");
    return next;
  });
  const [jumpOpen, setJumpOpen] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  /* 右侧 setup rail 的展开状态（持久化键 ciel.editor.setupRailOpen） */
  const [railOpen, setRailOpen] = useSetupRailOpen();
  /* 难度星数（SR）：逐个读谱（capabilities.loadChart）+ 旧 starRating 计算，folder::file 缓存 */
  const ratings = useSetRatings(suite);
  /* 参考模式（候选、选中、参考谱加载、右栏展开自动关闭）收在独立 hook 里。 */
  // 参考右侧显示的是该难度当前会话的内存态；已经编辑过的兄弟难度也叠加未保存修改，不读回旧底稿。
  const resolveReferenceSnapshot = (file: string, base: ReferenceSnapshot): ReferenceSnapshot => {
    if (!suite) return base;
    const key = editorDocTag(suite.folder, file, null);
    const cachedStore = storesRef.current.get(key);
    const patch = mapPatches[key];
    return mergeReferenceSnapshot(base, {
      name: patch?.diff.name,
      keys: typeof patch?.diff.keyCount === "number" ? patch.diff.keyCount : undefined,
      notes: cachedStore?.getState().notes,
      timing: timingEdits[key],
      preview: previewEdits[key],
    });
  };
  const { referenceOptions, referenceDiff, referenceActive, referenceData, setReferenceId } = useReferenceMode({
    suite, currentDiff, keys, ratings, railOpen, loadChart, resolveSnapshot: resolveReferenceSnapshot,
  });
  const currentDocReady = load.status === "ready" && load.doc === docTag && editStore !== null;
  const canSwapReferenceNow = canSwapReference({
    referenceActive,
    currentReady: currentDocReady,
    activeCreated: activeCreated !== null,
    currentRate: activeCreated?.rate ?? currentDiff?.rate ?? 1,
    referenceRate: referenceDiff?.rate ?? 1,
  });

  /* ------------------------- 书签（本机持久化小状态已收在 useEditorBookmarks） ------------------------- */
  const { bookmarks, bookmarkLabels, commitBookmarks, addBookmark, renameBookmark, removeBookmark } =
    useEditorBookmarks(suite, currentDiff, (n) => t("shell.defaultBookmark", { n }), bookmarkIO, legacyRateDraftsAllowed, loadedText);

  /* ------------------------- 写入模型回调 / 选区同步 ------------------------- */
  const handleSelectionRange = useCallback((range: { start: number; end: number; count: number; ids: ReadonlySet<string> } | null) => {
    storeRef.current?.setSelection(range?.ids ?? EMPTY_IDS);
    setSelectionRange(range ? { start: range.start, end: range.end, count: range.count } : null);
  }, []);
  const getSelectionTimestamp = useCallback((): string | null => {
    if (!selection.size) return null;
    return formatOsuTimestamp(notes.filter((n) => selection.has(n.id)));
  }, [notes, selection]);
  // 每次真正改了音符的操作：编辑前快照 → 变更 → 入统一文档栈（和时序/预览/元数据同一个顺序）。
  const onPlaceNote = useCallback((note: ManiaNote) => { const snap = captureDocSnapshot(); if (storeRef.current?.addNote(note)) recordUndo(snap); }, []);
  const onDeleteNote = useCallback((id: string) => { const snap = captureDocSnapshot(); if (storeRef.current?.deleteNote(id)) recordUndo(snap); }, []);
  const onAddNotes = useCallback((list: ManiaNote[]) => { const snap = captureDocSnapshot(); if ((storeRef.current?.addNotes(list) ?? 0) > 0) recordUndo(snap); }, []);
  const onDeleteNotes = useCallback((ids: string[]) => { const snap = captureDocSnapshot(); if ((storeRef.current?.deleteNotes(ids) ?? 0) > 0) recordUndo(snap); }, []);
  const onMoveNotes = useCallback((list: ManiaNote[]) => { const snap = captureDocSnapshot(); if ((storeRef.current?.moveNotes(list) ?? 0) > 0) recordUndo(snap); }, []);
  /** 回放统一文档快照：音符写回 EditStore（不记它自己的历史），时序/预览/元数据按槽写回。 */
  function applyDocSnapshot(snap: DocSnap): void {
    if (snap.markers) commitBookmarks(snap.markers.list, snap.markers.labels);
    storeRef.current?.overwriteNotes(snap.notes);
    // 回到基线值时删掉槽位而不是留下等值副本，否则切走后会被 otherNonNoteDirty 误判为未保存。
    setTimingEdits((prev) => {
      const next = { ...prev };
      if (snap.doc === docTag && JSON.stringify(snap.timing) === JSON.stringify(baseTimingPoints)) delete next[snap.doc]; else next[snap.doc] = snap.timing;
      return next;
    });
    setPreviewEdits((prev) => {
      const next = { ...prev };
      if (snap.doc === docTag && snap.preview === basePreview) delete next[snap.doc]; else next[snap.doc] = snap.preview;
      return next;
    });
    setMapPatches((prev) => { const next = { ...prev }; if (snap.patch) next[snap.doc] = snap.patch; else delete next[snap.doc]; return next; });
  }
  /** 文档级撤销/重做：音符、时序、预览、元数据共用同一条按操作顺序排列的栈（每份谱面独立）。 */
  function handleUndo(): void {
    resetUndoCoalesce();
    if (storeKey === null) return;
    const prev = docHistory.undo();
    if (!prev) return;
    applyDocSnapshot(prev);
  }
  function handleRedo(): void {
    resetUndoCoalesce();
    if (storeKey === null) return;
    const next = docHistory.redo();
    if (!next) return;
    applyDocSnapshot(next);
  }

  /** 当前编辑状态序列化回 .osu 文本（只重写 [HitObjects]，其余原样保留）。 */
  function serializeCurrent(): string | null {
    const store = storeRef.current;
    const source = textRef.current;
    if (!store || source === null) return null;
    const serialized = serializeOsuText(source, store.getState().notes, keysRef.current, {
      version: mapSettingsDiff.name,
      timingPoints, previewTimeMs: editedPreview,
      meta: {
        title: mapSettingsMeta.title, titleUnicode: mapSettingsMeta.titleUnicode, artist: mapSettingsMeta.artist, artistUnicode: mapSettingsMeta.artistUnicode,
        creator: mapSettingsMeta.creator, source: mapSettingsMeta.source, tags: mapSettingsMeta.tags, beatmapId: mapSettingsDiff.beatmapId, beatmapSetId: mapSettingsMeta.beatmapSetId,
        overallDifficulty: mapSettingsDiff.overallDifficulty, hpDrainRate: mapSettingsDiff.hpDrainRate, keyCount: mapSettingsDiff.keyCount,
      },
    });
    // 设计页替换过资源时，同步改写文本里的 AudioFilename / [Events] 背景名与 Video；点“移除”则删除对应引用。
    return applySetAssetNames(serialized, {
      audio: designAudio?.name, background: designBg?.name, backgroundRemoved,
      video: designVideo, videoRemoved,
    });
  }
  function handleDownload(): void {
    const store = storeRef.current;
    const text = serializeCurrent();
    if (!store || text === null) return;
    const parsed = verifySerializedOsu(text);
    if (parsed.notes !== store.getState().notes.length) {
      setNotice({ title: t("shell.selfCheckTitle"), body: t("shell.selfCheckBody", { serialized: parsed.notes, current: store.getState().notes.length }) });
      return;
    }
    const filename = osuDownloadName({
      file: activeCreated ? null : currentDiff?.file,
      artist, title,
      creator: chart?.creator || suite?.creator || "",
      version: diffName,
    });
    downloadOsuFile(filename, text);
  }
  /** Rate「创建难度」：基于当前编辑内容生成内存新难度并切过去，原难度不受影响。 */
  function handleCreateRate(rate: number): string | null {
    const store = storeRef.current;
    // 基于当前编辑后的完整文本（含未落盘元数据/时序/预览点）变速，而不是原始文件文本。
    const source = serializeCurrent();
    if (!store || source === null || !suite || !currentDiff) return t("shell.noChartForRate");
    const existingNames = [...suite.diffs.map((item) => item.name), ...createdDiffs.map((item) => item.diff.name)];
    const effectiveRate = Math.round(timeScale * rate * 1e6) / 1e6;
    if (!Number.isFinite(effectiveRate) || effectiveRate < 0.5 || effectiveRate > 2) return t("shell.rateLimit");
    const newName = rateDifficultyName(diffName, effectiveRate, existingNames);
    const text = createRateOsuText(source, store.getState().notes, keysRef.current, rate, newName);
    // 唯一 ID：会话内序号 + 时间戳 base36，重载后继续创建也不会与已持久化的旧难度撞名。
    const taken = new Set([...createdDiffs.map((item) => item.id), ...(suite?.diffs ?? []).map((item) => item.file)]);
    const nextRate = makeRateId(taken, createdSeqRef.current);
    createdSeqRef.current = nextRate.seq;
    const id = nextRate.id;
    const baseBpmValue = bpmNumeric;
    const diff: SongDiff = {
      ...currentDiff,
      file: id, rate: effectiveRate, draftId: id,
      name: newName,
      audio: currentDiff.audio ?? suite.audio ?? null,
      bg: currentDiff.bg ?? suite.cover ?? null,
      bpm: baseBpmValue && baseBpmValue > 0 ? Math.round(baseBpmValue * rate * 100) / 100 : currentDiff.bpm ?? 0,
    };
    setCreatedDiffs((prev) => [...prev, { id, file: id, diff, text, name: newName, rate: effectiveRate }]);
    setLocalFile(id);
    return t("shell.rateCreated", { name: newName, rate: rate.toFixed(2) });
  }
  function handleApplyTool(): string | null {
    const store = storeRef.current;
    if (!store) return t("shell.noChart");
    const state = store.getState();
    const before = captureDocSnapshot();
    const result = store.applyTool(state.tool, keysRef.current);
    if (result.applied > 0) {
      recordUndo(before);
      return t("shell.toolApplied", { count: result.applied });
    }
    switch (result.reason) {
      case "select-tool": return t("shell.toolSelectOnly");
      case "empty": return t("shell.toolEmpty");
      case "collision": return t("shell.toolCollision");
      case "no-change": return t("shell.toolNoChange");
      default: return null;
    }
  }
  const { handleFullLong, handleFullRice, handleSelectionLong, handleSelectionRice, handleShiftLnEnds, handleDropShortLn } = useNoteToolActions({
    storeRef, keysRef, timingPoints, selection, snapDivisor: view.snapDivisor,
    onBeforeApply: captureDocSnapshot,
    onApplied: (token) => recordUndo(token as DocSnap | null),
  });
  /* ------------------------- 版本快照（localStorage） ------------------------- */
  const versionStoreKey = suite ? "project::" + setKey(suite) : null;
  const versionKeyRef = useRef<string | null>(null);
  versionKeyRef.current = versionStoreKey;
  const recoveryNotifiedRef = useRef<string | null>(null);
  /** 自动快照写入后递增，让打开着的版本面板刷新列表。 */
  const [versionTick, setVersionTick] = useState(0);
  /** 连续编辑中最长等待 60 秒必存一次自动快照（否则一直重置 8 秒防抖）。 */
  const autosaveDirtySinceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!versionStoreKey || load.status !== "ready" || load.doc !== docTag) return;
    if (recoveryNotifiedRef.current === versionStoreKey) return;
    const marker = readRecovery(versionStoreKey);
    if (marker && findVersion(versionStoreKey, marker.stamp)) {
      recoveryNotifiedRef.current = versionStoreKey;
      setNotice({ title: t("versions.recoveryTitle"), body: t("versions.recoveryBody") });
    }
  }, [versionStoreKey, load]);
  /** 手动/自动快照都按整个项目抓：当前文档 + 其它难度（含未保存修改）+ 本次创建的 Rate 定义。 */
  async function makeSnapshot(): Promise<{ project: VersionProjectSnapshot; label?: string } | null> {
    if (restoringRef.current) return null;
    if (!suite || !currentDiff || !currentDocReady) return null;
    const currentText = serializeCurrent();
    if (currentText === null) return null;
    // 收集兄弟难度/资源是异步的：开始时记下状态指纹，读完后若状态变了就放弃这份混合快照（C10）。
    const startGuard = currentSnapshotGuard();
    let others: Record<string, string>;
    try {
      others = await collectEditedDocumentTexts({
        suite, createdDiffs, currentFile: currentDiff.file,
        slots: { stores: storesRef.current, timingEdits, previewEdits, mapPatches },
        loadChart,
        assetNames: {
          audio: designAudio?.name ?? null, background: designBg?.name ?? null, backgroundRemoved,
          video: designVideo?.name ? { name: designVideo.name, offsetMs: designVideo.offsetMs ?? 0 } : null,
          videoRemoved,
        },
        includeAll: true,
      });
    } catch (error) {
      setNotice({ title: t("nav.file"), body: t("shell.saveFailedFiles", { files: error instanceof Error ? error.message : String(error) }) });
      return null;
    }
    if (!snapshotGuardEqual(startGuard, currentSnapshotGuard())) return null;
    const documents: VersionProjectDocument[] = [
      { doc: docTag, file: currentDiff.file, text: currentText, createdId: activeCreated?.id ?? null },
    ];
    for (const d of suite.diffs) {
      if (d.file === currentDiff.file) continue;
      const text = others[d.file];
      if (typeof text === "string") documents.push({ doc: editorDocTag(suite.folder, d.file, null), file: d.file, text, createdId: null });
    }
    for (const c of createdDiffs) {
      if (suite.diffs.some((d) => d.file === c.file) || c.file === currentDiff.file) continue;
      documents.push({ doc: editorDocTag(suite.folder, c.file, c.id), file: c.file, text: others[c.file] ?? c.text, createdId: c.id });
    }
    return {
      label: diffName,
      project: {
        folder: suite.folder, activeFile: currentDiff.file, documents,
        createdDiffs: createdDiffs.map((c) => ({ ...c, diff: { ...c.diff } })),
        assets: {
          audio: designAudio ? { name: designAudio.name, url: designAudio.url } : null,
          background: designBg ? { name: designBg.name, url: designBg.url } : null,
          video: designVideo ? { name: designVideo.name, url: designVideo.url, offsetMs: designVideo.offsetMs ?? 0 } : null,
          backgroundRemoved,
          videoRemoved,
        },
      },
    };
  }
  /* 快照恢复的会话锁与“当前编辑”探测：异步读齐底稿期间若出现新编辑、切难度或创建 Rate，放弃本次恢复而不是覆盖它们。 */
  const restoringRef = useRef(false);
  const timingEditsRef = useRef(timingEdits); timingEditsRef.current = timingEdits;
  const previewEditsRef = useRef(previewEdits); previewEditsRef.current = previewEdits;
  const mapPatchesRef = useRef(mapPatches); mapPatchesRef.current = mapPatches;
  const createdDiffsRef = useRef(createdDiffs); createdDiffsRef.current = createdDiffs;
  const docTagRef = useRef(docTag); docTagRef.current = docTag;
  const designStateRef = useRef("");
  designStateRef.current = designAssetFingerprint({
    audio: designAudio ? { name: designAudio.name, url: designAudio.url } : null,
    background: designBg ? { name: designBg.name, url: designBg.url } : null,
    video: designVideo ? { name: designVideo.name, url: designVideo.url, offsetMs: designVideo.offsetMs ?? 0 } : null,
    backgroundRemoved,
    videoRemoved,
  });
  function storesFingerprint(): string {
    // 按音符内容签名（影响序列化）而不是 revision：选区/工具切换也会递增 revision，但不改变要写入的快照内容（C10）。
    return JSON.stringify([...storesRef.current].map(([k, s]) => [k, notesSignature(s.getState().notes)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
  }
  /** 快照/恢复共用的并发状态指纹（含设计资源）；异步前后相等才允许继续。 */
  function currentSnapshotGuard(): SnapshotGuard {
    return {
      docTag: docTagRef.current,
      stores: storesFingerprint(),
      timing: JSON.stringify(timingEditsRef.current),
      preview: JSON.stringify(previewEditsRef.current),
      patches: JSON.stringify(mapPatchesRef.current),
      created: JSON.stringify(createdDiffsRef.current),
      design: designStateRef.current,
    };
  }
  async function restoreSnapshot(stamp: string): Promise<void> {
    const store = storeRef.current;
    if (!store || versionStoreKey === null) throw new Error(t("shell.noChartLoaded"));
    if (restoringRef.current) throw new Error(t("versions.restoreBusy"));
    const entry = findVersion(versionStoreKey, stamp);
    if (!entry) throw new Error(t("shell.snapshotMissing"));
    if (!entry.project) {
      if (typeof entry.text !== "string") throw new Error(t("shell.snapshotMissing"));
      const parsed = parseOsu(entry.text);
      // 兼容旧式单难度文本快照：完整恢复当前文档并作为一个撤销量。
      pushUndo();
      store.restoreNotes(chartToManiaNotes(parsed));
      const restoredTiming = toTimingPoints(parsed);
      setTimingEdits((prev) => {
        const next = { ...prev };
        if (JSON.stringify(restoredTiming) === JSON.stringify(baseTimingPoints)) delete next[docTag]; else next[docTag] = restoredTiming;
        return next;
      });
      setPreviewEdits((prev) => {
        const next = { ...prev };
        if (parsed.previewTimeMs === basePreview) delete next[docTag]; else next[docTag] = parsed.previewTimeMs;
        return next;
      });
      setMapPatches((prev) => {
        const next = { ...prev };
        if (chart && snapshotPatchDiffers(chart, parsed)) next[docTag] = snapshotMapPatch(parsed);
        else delete next[docTag];
        return next;
      });
      return;
    }
    const project = entry.project;
    if (!suite || project.folder !== suite.folder) throw new Error(t("shell.snapshotMissing"));
    if (!chart) throw new Error(t("shell.noChartLoaded"));
    restoringRef.current = true;
    try {
      const incomingCreated: CreatedDiff[] = project.createdDiffs
        ? project.createdDiffs.map((c) => ({ ...c, diff: { ...c.diff } }))
        : createdDiffs;
      type PlannedDoc = { doc: string; parsed: OsuChart; base: OsuChart; notes: ManiaNote[] };
      const plans: PlannedDoc[] = [];
      // 异步读底稿期间可能有新编辑 / 切换难度 / 创建 Rate / 改设计资源：记录开始时的状态指纹，应用前核对；变了就放弃本次恢复。
      const startGuard = currentSnapshotGuard();
      // 先读齐底稿并解析，全部成功后才动内存，避免读到一半失败留下半恢复状态。
      for (const doc of project.documents) {
        const parsed = parseOsu(doc.text);
        let baseParsed: OsuChart;
        if (doc.doc === docTag) {
          baseParsed = chart;
        } else if (suite.diffs.some((d) => d.file === doc.file)) {
          baseParsed = parseOsu(await loadChart(suite.folder, doc.file));
        } else {
          const created = incomingCreated.find((c) => c.file === doc.file);
          if (!created) throw new Error(t("shell.snapshotMissing"));
          baseParsed = parseOsu(created.text);
        }
        plans.push({ doc: doc.doc, parsed, base: baseParsed, notes: chartToManiaNotes(parsed) });
      }
      if (storeRef.current !== store || !snapshotGuardEqual(startGuard, currentSnapshotGuard())) throw new Error(t("versions.restoreStale"));
      const nextTiming: Record<string, TimingPoint[]> = { ...timingEditsRef.current };
      const nextPreview: Record<string, number> = { ...previewEditsRef.current };
      const nextPatches: Record<string, { meta: Partial<MapSettingsMeta>; diff: Partial<MapSettingsDiff> }> = { ...mapPatchesRef.current };
      if (plans.some((plan) => plan.doc === docTag)) pushUndo();
      for (const plan of plans) {
        if (plan.doc === docTag) store.restoreNotes(plan.notes);
        // 其它难度以各自原谱为基线应用恢复内容：只有真正不同于原谱的音符才算 dirty，才会被保存收集器带出。
        else storesRef.current.set(plan.doc, createRestoredEditStore(chartToManiaNotes(plan.base), plan.notes));
        const restoredTiming = toTimingPoints(plan.parsed);
        if (JSON.stringify(restoredTiming) === JSON.stringify(toTimingPoints(plan.base))) delete nextTiming[plan.doc];
        else nextTiming[plan.doc] = restoredTiming;
        if (plan.parsed.previewTimeMs === plan.base.previewTimeMs) delete nextPreview[plan.doc];
        else nextPreview[plan.doc] = plan.parsed.previewTimeMs;
        if (snapshotPatchDiffers(plan.base, plan.parsed)) nextPatches[plan.doc] = snapshotMapPatch(plan.parsed);
        else delete nextPatches[plan.doc];
      }
      // 恢复旧快照可能删掉之后新建的 Rate：不在 suite.diffs ∪ incomingCreated 的 EditStore 与非音符槽位一起清掉，
      // 否则 documentDirty 会被残留 store 永远顶成 true（收集器也不会保存它）（C3）。
      const aliveDocs = new Set<string>();
      for (const d of suite.diffs) aliveDocs.add(editorDocTag(suite.folder, d.file, null));
      for (const c of incomingCreated) aliveDocs.add(editorDocTag(suite.folder, c.file, c.id));
      for (const doc of Object.keys(nextTiming)) if (!aliveDocs.has(doc)) delete nextTiming[doc];
      for (const doc of Object.keys(nextPreview)) if (!aliveDocs.has(doc)) delete nextPreview[doc];
      for (const doc of Object.keys(nextPatches)) if (!aliveDocs.has(doc)) delete nextPatches[doc];
      for (const key of [...storesRef.current.keys()]) if (!aliveDocs.has(key)) storesRef.current.delete(key);
      setTimingEdits(nextTiming);
      setPreviewEdits(nextPreview);
      setMapPatches(nextPatches);
      if (project.createdDiffs) setCreatedDiffs(incomingCreated);
      // 设计页资源（替换/移除/视频偏移）随快照恢复；旧快照没有 assets 时保持当前设计状态不动。
      const assets = project.assets;
      if (assets) {
        setDesignAudio(assets.audio ? { name: assets.audio.name, url: assets.audio.url } : null);
        setDesignBg(assets.background ? { name: assets.background.name, url: assets.background.url } : null);
        setDesignVideo(assets.video ? { name: assets.video.name, url: assets.video.url, offsetMs: assets.video.offsetMs ?? 0 } : null);
        setBackgroundRemoved(assets.backgroundRemoved === true);
        setVideoRemoved(assets.videoRemoved === true);
      }
      docHistory.clearOtherDocs(docTag);
      if (!aliveDocs.has(docTag)) docHistory.keepOnly(new Set<string>());
      const activeFile = project.activeFile;
      if (activeFile && activeFile !== currentDiff?.file) {
        const targetOrig = suite.diffs.find((d) => d.file === activeFile);
        if (targetOrig) { setLocalFile(activeFile); onSelectDiff?.(targetOrig); }
        else if (incomingCreated.some((c) => c.file === activeFile)) setLocalFile(activeFile);
      }
    } finally {
      restoringRef.current = false;
    }
  }
  /** 自动保存：开关打开且项目有未保存改动时，停手 8 秒后按整个项目存一份快照供恢复；连续编辑最多 60 秒必存一次。 */
  useEffect(() => {
    if (!cielSettings.localAutosaveEnabled || versionStoreKey === null || !documentDirty) { autosaveDirtySinceRef.current = null; return; }
    let alive = true;
    const since = autosaveDirtySinceRef.current ?? (autosaveDirtySinceRef.current = Date.now());
    const delay = Math.min(8000, Math.max(0, since + 60000 - Date.now()));
    const timer = window.setTimeout(() => {
      void makeSnapshot().then((snap) => {
        if (!alive || !snap) return;
        const created = createProjectVersion(versionStoreKey, snap.project, t("versions.autosaveLabel"), true);
        if (!created) setNotice({ title: t("nav.file"), body: t("versions.autosaveFailed") });
        else {
          markRecovery(versionStoreKey, created.stamp, created.savedAt);
          autosaveDirtySinceRef.current = Date.now();
          setVersionTick((n) => n + 1);
        }
      }).catch(() => { if (alive) setNotice({ title: t("nav.file"), body: t("versions.autosaveFailed") }); });
    }, delay);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [cielSettings.localAutosaveEnabled, versionStoreKey, documentDirty, currentDocReady, editState.revision, timingPoints, editedPreview, mapPatches, designAudio, designBg, designVideo, backgroundRemoved, videoRemoved, createdDiffs, docTag, currentDiff?.file]);
  /* ------------------------- 开发期调试口（仅 vite dev 暴露，供 CDP 验证交互） ------------------------- */
  const actionsRef = useRef({ serialize: serializeCurrent, download: handleDownload, createRate: handleCreateRate });
  actionsRef.current = { serialize: serializeCurrent, download: handleDownload, createRate: handleCreateRate };
  useEffect(() => {
    const env = (import.meta as unknown as { env?: { DEV?: boolean } }).env;
    if (!env?.DEV) return;
    const host = window as unknown as { __cielEditorDebug?: unknown };
    host.__cielEditorDebug = {
      getStore: () => storeRef.current,
      getNotes: () => notesRef.current,
      getKeys: () => keysRef.current,
      getText: () => textRef.current,
      serialize: () => actionsRef.current.serialize(),
      download: () => actionsRef.current.download(),
      createRate: (rate: number) => actionsRef.current.createRate(rate),
      check: () => checkNotes(notesRef.current, keysRef.current),
      getBounds: () => playfieldBoundsRef.current,
      getSnapshots: () => listVersions(versionKeyRef.current ?? "ciel-editor"),
      getMedia: () => media.getSnapshot(),
      versionKey: () => versionKeyRef.current,
    };
    return () => { delete host.__cielEditorDebug; };
  }, []);

  /* ------------------------- 全局快捷键（实现见 hooks/useEditorHotkeys） ------------------------- */
  useEditorHotkeys({ durationMs: totalMs, suspended: !!settingsSlot, settings: cielSettings, updateSettings: updateCielSettings, handleDownload, handleUndo, handleRedo, togglePlayback, setActiveTab, railOpen, setRailOpen, setZenMode, setView, patchSettings, getCurrentTime, seekTo, bookmarks, addBookmark, setSlowMoHeld, setJumpOpen });

  /* ------------------------- 派生展示值 ------------------------- */
  const diffName = currentDiff?.name?.trim() || (chart?.version.trim() ?? "") || t("status.unnamed");
  const title = suite?.title?.trim() || chart?.title?.trim() || t("shell.noSongOpen");
  const artist = suite?.artist?.trim() || chart?.artist?.trim() || "";
  const storyboard = useStoryboard(suiteSourceKind === "library" ? folder : "", suiteLibraryId, loadedText);
  const previewVideo = useChartVideo(
    !videoRemoved && suiteSourceKind === "library" ? loadedText : null,
    folder, suiteLibraryId, videoRemoved ? null : designVideo,
  );
  const bgUrl = assetUrl(currentDiff?.bg || suite?.cover || "");
  // “移除”= 当前设计页不显示背景/视频且保存时删掉 .osu 引用；“还原”= 回到打开时已保存的基线（未保存过设计资源时即原谱资源）。
  // Let the compositor present each decoded frame once, behind both canvases.
  const videoStage = useRef<HTMLDivElement>(null);
  const editingVideo = activeTab === "design" ? null : previewVideo.element;
  useEffect(() => {
    if (!editingVideo || !videoStage.current) return;
    editingVideo.className = "h-full w-full object-cover";
    videoStage.current.appendChild(editingVideo);
    return () => editingVideo.remove();
  }, [editingVideo]);
  const designBgUrl = backgroundRemoved ? "" : (designBg?.url ?? bgUrl);
  const theme = useCoverTheme(designBgUrl, cielSettings.accentMode === "auto", cielSettings.performanceMode);
  const fileLabel = (url: string | null | undefined, fallback: string): string => {
    if (!url) return fallback;
    let raw = url.split("?")[0].split("#")[0];
    try { raw = decodeURIComponent(raw); } catch { /* keep raw */ }
    // URL 是 / 分隔，Windows 路径是 \ 分隔：两种都要剥到只剩文件名。
    const name = raw.split(/[\\/]/).filter(Boolean).pop() ?? "";
    return name || fallback;
  };
  const designBackgroundFile = backgroundRemoved ? null : (designBg ?? (bgUrl ? { name: fileLabel(bgUrl, t("shell.backgroundImage")), url: bgUrl } : null));
  const canRevertAudio = (designAudio?.url ?? null) !== (persistedAudioUrl ?? null);
  const canRevertBackground = (designBg?.url ?? null) !== (persistedBgFile?.url ?? null) || backgroundRemoved;
  const canRevertVideo = (designVideo?.url ?? null) !== (persistedVideoFile?.url ?? null) || (designVideo?.offsetMs ?? 0) !== (persistedVideoFile?.offsetMs ?? 0) || videoRemoved;
  const designAudioName = designAudio?.name ?? fileLabel(expectedTrack?.audioUrl, t("shell.noFilesYet"));
  // 设计页资源用 data URL：随保存的谱面集/难度写进本地索引后，重启仍能解析（blob URL 会话结束即失效）。
  const readers = useMemo(() => new DesignReaders(), []);
  useEffect(() => () => readers.clear(), [readers]);
  const reportDesignReadFailed = () => setNotice({ title: t("nav.file"), body: t("shell.designReadFailed") });
  const pickDesignAudio = (file: File) => readers.read("audio", file, url => {
    setDesignAudio({ name: file.name, url });
  }, reportDesignReadFailed);
  const pickDesignBackground = (file: File) => readers.read("background", file, url => {
    setDesignBg({ name: file.name, url });
    setBackgroundRemoved(false);
  }, reportDesignReadFailed);
  const pickDesignVideo = (file: File) => readers.read("video", file, url => {
    setDesignVideo({ name: file.name, url, offsetMs: 0 });
    setVideoRemoved(false);
  }, reportDesignReadFailed);
  const revertDesignAudio = () => { readers.cancel("audio"); setDesignAudio(persistedAudioFile); };
  const removeDesignBackground = () => { readers.cancel("background"); setDesignBg(null); setBackgroundRemoved(true); };
  const revertDesignBackground = () => { readers.cancel("background"); setDesignBg(persistedBgFile); setBackgroundRemoved(false); };
  const removeDesignVideo = () => { readers.cancel("video"); setDesignVideo(null); setVideoRemoved(true); };
  const revertDesignVideo = () => { readers.cancel("video"); setDesignVideo(persistedVideoFile); setVideoRemoved(false); };
  async function exportDesignBackground(): Promise<void> {
    if (!designBgUrl) return;
    try {
      const res = await fetch(designBgUrl);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const href = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = href;
      a.download = designBg?.name ?? fileLabel(designBgUrl, "background.png");
      document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch {
      setNotice({ title: t("shell.exportBgTitle"), body: t("shell.exportBgFailed") });
    }
  }
  /** 主难度 / 参考难度交换：等价于切换当前编辑文档，但参考模式保持开启且右侧立即显示旧当前的未保存内存态。 */
  function swapReferenceDifficulty(): void {
    if (!canSwapReferenceNow || !referenceDiff || !currentDiff) return;
    const outgoingFile = currentDiff.file;
    const outgoing: ReferenceSnapshot = {
      file: outgoingFile, name: diffName, notes, timing: timingPoints, preview: editedPreview, keys,
    };
    const target = suite?.diffs.find((d) => d.file === referenceDiff.file) ?? referenceDiff;
    setReferenceId(outgoingFile, outgoing);
    setLocalFile(referenceDiff.file);
    onSelectDiff?.(target);
  }
  function setPreviewPoint(ms: number): void {
    if (storeKey === null) return;
    const nextValue = ms >= 0 ? Math.round(ms) : -1;
    if (nextValue === editedPreview) return;
    pushUndo();
    setPreviewEdits((prev) => {
      const next = { ...prev };
      if (nextValue === basePreview) delete next[docTag]; else next[docTag] = nextValue;
      return next;
    });
  }
  function shiftMarkers(deltaMs: number): void {
    const delta = Math.round(deltaMs);
    if (!delta) return;
    // 整体平移是一条统一的文档操作：时序 + 预览 +（可选）音符 + 书签一起动、撤销时一起回来。
    const before = captureDocSnapshot();
    const shiftedTiming = timingPoints.map((p) => ({ ...p, time: p.time + delta }));
    setTimingEdits((prev) => {
      const next = { ...prev };
      if (JSON.stringify(shiftedTiming) === JSON.stringify(baseTimingPoints)) delete next[docTag]; else next[docTag] = shiftedTiming;
      return next;
    });
    if (editedPreview >= 0) {
      const shiftedPreview = editedPreview + delta;
      setPreviewEdits((prev) => {
        const next = { ...prev };
        if (shiftedPreview === basePreview) delete next[docTag]; else next[docTag] = shiftedPreview;
        return next;
      });
    }
    if (bookmarks.length) {
      const labels: Record<string, string> = {};
      for (const ms of bookmarks) { const lbl = bookmarkLabels[bookmarkKey(ms)]; if (lbl) labels[bookmarkKey(ms + delta)] = lbl; }
      const list = bookmarks.map(ms => ms + delta);
      if (before) {
        before.markers = { list: bookmarks, labels: bookmarkLabels };
        before.reverseMarkers = { list, labels };
      }
      commitBookmarks(list, labels);
    }
    recordUndo(before);
    if (moveNotesWithTiming) {
      storeRef.current?.moveNotes(notes.map((n) => ({ ...n, startTime: n.startTime + delta, endTime: n.endTime !== undefined ? n.endTime + delta : undefined })));
    }
  }
  const redBpms = timingPoints.filter((p) => p.uninherited).map((p) => p.bpm);
  const bpmLabel = redBpms.length ? (Math.min(...redBpms) === Math.max(...redBpms) ? formatBpm(Math.min(...redBpms)) : formatBpm(Math.min(...redBpms)) + "–" + formatBpm(Math.max(...redBpms))) : "";
  const bpmNumeric: number | null = chart?.bpmMin ?? (typeof currentDiff?.bpm === "number" && currentDiff.bpm > 0 ? currentDiff.bpm : null) ?? (typeof suite?.bpm === "number" && suite.bpm > 0 ? suite.bpm : null);
  const graphDuration = Math.max(totalMs, notesEndMs, 1000);
  const skillDocument = JSON.stringify([versionStoreKey, storeKey, keys]);
  const analysis = useRealSkillset(notes, keys, cielSettings.showSkillsetGraph && cielSettings.showBottomTimeline && !skillsetCollapsed, skillDocument);
  // 与源项目一致：只显示真实 MinaCalc 结果，计算中/不支持的键数不拿近似值顶替。
  const graphSupported = notes.length > 0 && msdSupportsKeyCount(keys);
  const lnPercent = stats ? stats.lnPercent.toFixed(0) + "%" : null;
  const avgNps = stats ? stats.avgNps.toFixed(1) : null;
  const peakNps = stats ? String(stats.peakNps) : null;
  const playKeyLabel = "Space";
  const emptyMessage = !suite ? t("shell.notOpen") : load.status === "error" ? t("shell.loadFailed", { error: load.error ?? "" }) : load.status === "loading" || load.status === "idle" ? t("shell.loading") : null;

  /* ------------------------- 侧栏数据适配（Ciel props / media / debug Songs） ------------------------- */
  /** Live SR of the edited difficulty; the other rows keep their parsed-once ratings. */
  const liveStar = useMemo(() => (notes.length ? computeStarRating(notes as ManiaNote[], keys) : undefined), [notes, keys]);
  const sessionStars = useRef(new WeakMap<ManiaNote[], { keys: number; star: number }>());
  function sessionStar(file: string, count: number, createdId: string | null) {
    if (file === currentDiff?.file) return liveStar;
    const tag = editorDocTag(folder, file, createdId);
    const state = storesRef.current.get(tag)?.getState();
    const keyCount = mapPatches[tag]?.diff.keyCount ?? count;
    if (!state || (!state.dirty && !createdId && keyCount === count)) return undefined;
    const cached = sessionStars.current.get(state.notes);
    if (cached?.keys === keyCount) return cached.star;
    const star = computeStarRating(state.notes, keyCount);
    sessionStars.current.set(state.notes, { keys: keyCount, star });
    return star;
  }
  const railItems = useMemo(
    () =>
      sortRailItems([
        ...(suite?.diffs ?? []).map((item) => ({
          id: item.file,
          name: item.name,
          keyCount: item.keys,
          star: sessionStar(item.file, item.keys, null) ?? (suite ? ratings[setKey(suite) + "::" + item.file] : undefined),
        })),
        ...createdDiffs.map((item) => ({
          id: item.file,
          name: item.diff.name,
          keyCount: item.diff.keys,
          star: sessionStar(item.file, item.diff.keys, item.id),
        })),
      ]),
    [suite, ratings, createdDiffs, currentDiff?.file, liveStar, mapPatches],
  );
  const activeRailId = currentDiff?.file ?? null;

  const sidebarEditor: SidebarEditorData = {
    tree: suite && (suite.diffs.length > 0 || createdDiffs.length > 0) ? (
      <DifficultyRail
        items={railItems}
        activeId={activeRailId}
        onSelect={(file) => {
          const target = suite.diffs.find((item) => item.file === file);
          if (target) {
            setLocalFile(file);
            onSelectDiff?.(target);
            return;
          }
          if (createdDiffs.some((item) => item.file === file)) setLocalFile(file);
        }}
      />
    ) : (
      <p className="px-2 py-2 text-[11.5px] leading-relaxed text-slate-500">{t("shell.noManiaDiff")}</p>
    ),
    panelOpen: diffPanelOpen,
    onAdd: noop,
    addDisabled: true,
    onTogglePanel: () => updateCielSettings({ difficultyPanelOpen: !diffPanelOpen }),
    rateOpen,
    onToggleRate: () => setRateOpen((v) => !v),
    ratePanel: RegisteredRatePanel ? <RegisteredRatePanel open={rateOpen} context={{ difficultyName: diffName, bpm: bpmNumeric ?? 0, rateScale: timeScale, existingNames: railItems.map(item => item.name), onCreateRate: handleCreateRate, onRatePreview: setRatePreview }} /> : null,
    onAiMod: () => { setNotice(null); setMapCheckOpen(true); },
    count: (suite?.diffs.length ?? 0) + createdDiffs.length,
    noteToolsOpen,
    onPresets: cielSettings.showPatternTools ? () => setPresetOpen(true) : undefined,
    onToggleNoteTools: () => setNoteToolsOpen((v) => !v),
    noteToolsPanel: RegisteredNoteToolsPanel ? (
      <RegisteredNoteToolsPanel
        open={noteToolsOpen}
        context={{ difficultyName: diffName, bpm: bpmNumeric ?? 0 }}
        tool={editState.tool}
        keyCount={keys}
        selectionCount={selectionCount}
        totalCount={notes.length}
        columnCounts={countByColumn(notes, keys)}
        snapDivisor={view.snapDivisor}
        selectionHolds={selectionHolds}
        holdCount={holdCount}
        onFullLong={handleFullLong}
        onFullRice={handleFullRice}
        onSelectionLong={handleSelectionLong}
        onSelectionRice={handleSelectionRice}
        onShiftLnEnds={handleShiftLnEnds}
        onDropShortLn={handleDropShortLn}
        onToolChange={(tool) => storeRef.current?.setTool(tool)}
        onApply={handleApplyTool}
        onSelectColumn={(column) => storeRef.current?.selectColumn(column)}
        onSelectAll={() => storeRef.current?.selectAll()}
        onClearSelection={() => storeRef.current?.clearSelection()}
      />
    ) : null,
  };

  /* 右侧「谱面设置」字段：优先读当前难度 .osu 的 [Metadata] / [Difficulty]，回退到 Ciel 曲库元数据。 */
  const activeMapPatch = mapPatches[docTag] ?? null;
  /** 写入当前难度的谱面设置补丁：合并后若等于基线就删槽，避免切走后被当未保存或被重写到兄弟难度（C4/D6）。 */
  function setNormalizedMapPatch(patch: { meta?: Partial<MapSettingsMeta>; diff?: Partial<MapSettingsDiff> }): void {
    setMapPatches((prev) => {
      const next = { ...prev };
      const merged = mergeNormalizedMapPatch<MapSettingsMeta, MapSettingsDiff>(prev[docTag], patch, baseMetaValues, baseDiffValues);
      if (merged) next[docTag] = merged; else delete next[docTag];
      return next;
    });
  }
  function applyMetaPatch(patch: Partial<MapSettingsMeta>): void {
    if (storeKey === null) return;
    pushUndo("meta:" + Object.keys(patch).sort().join(","));
    setNormalizedMapPatch({ meta: patch });
  }
  /** 改键数：全部音符按列中心等比例映射到新键数；CircleSize/x 由同一个 keys 写回，可整体撤销。 */
  function remapKeyCount(nextKeys: number): void {
    if (storeKey === null) return;
    const n = Math.round(nextKeys);
    if (!Number.isFinite(n) || n < 1 || n > 18 || n === keys) return;
    const store = storeRef.current;
    if (!store) return;
    const before = captureDocSnapshot();
    store.overwriteNotes(remapNoteColumns(store.getState().notes, keys, n));
    setNormalizedMapPatch({ diff: { keyCount: n } });
    recordUndo(before);
  }
  function applyDiffPatch(patch: Partial<MapSettingsDiff>): void {
    if (storeKey === null) return;
    pushUndo("diff:" + Object.keys(patch).sort().join(","));
    setNormalizedMapPatch({ diff: patch });
  }
  const mapSettingsMeta: MapSettingsMeta = {
    title: activeMapPatch?.meta.title ?? title,
    titleUnicode: activeMapPatch?.meta.titleUnicode ?? chart?.titleUnicode ?? "",
    artist: activeMapPatch?.meta.artist ?? artist,
    artistUnicode: activeMapPatch?.meta.artistUnicode ?? chart?.artistUnicode ?? "",
    creator: activeMapPatch?.meta.creator ?? (chart?.creator || suite?.creator || ""),
    source: activeMapPatch?.meta.source ?? chart?.source ?? "",
    tags: activeMapPatch?.meta.tags ?? chart?.tags ?? "",
    beatmapSetId: activeMapPatch?.meta.beatmapSetId ?? chart?.beatmapSetId ?? "",
  };
  const mapSettingsDiff = {
    name: (activeMapPatch?.diff.name as string | undefined) ?? diffName,
    overallDifficulty: (activeMapPatch?.diff.overallDifficulty as number | undefined) ?? chart?.od ?? currentDiff?.od ?? 0,
    hpDrainRate: (activeMapPatch?.diff.hpDrainRate as number | undefined) ?? chart?.hp ?? currentDiff?.hp ?? 0,
    keyCount: (activeMapPatch?.diff.keyCount as number | undefined) ?? keys,
    beatmapId: (activeMapPatch?.diff.beatmapId as string | undefined) ?? chart?.beatmapId ?? "",
  };

  /* 导出视频的数据快照：正片沿用编辑器当前显示设置（轨道、压暗、背景模糊等）。 */
  const videoExportAudioUrl = designAudio?.url ?? expectedTrack?.audioUrl ?? "";
  const videoExportSrc: VideoExportSource | null = currentDocReady && editStore ? {
    notes: notes as ManiaNote[],
    keyCount: keys,
    timingPoints,
    startMs: stats?.firstMs ?? 0,
    bodyMs: stats ? videoBodyMs(stats.spanMs) : 0,
    rate: timeScale,
    upscroll: settings.upscroll === true,
    hitPosition: settings.playfieldHitPosition,
    svPreview: settings.svPreview === true,
    // 成片落速固定 31（不再沿用编辑器里当前拉杆值）。
    scrollSpeed: 31,
    noteHeightScale: settings.noteHeightScale,
    longNoteBodyScale: settings.longNoteBodyScale,
    dimBackground: settings.dimBackground,
    backgroundBlur: settings.backgroundBlur ?? 0,
    snapColours: cielSettings.snapColouredNotes,
    laneColourScheme: cielSettings.colourblindLanes ? "colourblind" : "default",
    backgroundUrl: designBgUrl || null,
    audioUrl: videoExportAudioUrl,
    info: {
      title: (mapSettingsMeta.titleUnicode || mapSettingsMeta.title || "").trim(),
      artist: (mapSettingsMeta.artistUnicode || mapSettingsMeta.artist || "").trim(),
      difficulty: mapSettingsDiff.name.trim() || diffName,
      credit: mapSettingsMeta.creator.trim() ? t("video.mappedBy", { name: mapSettingsMeta.creator.trim() }) : "",
      sub: [
        bpmLabel ? bpmLabel + " BPM" : "",
        keys + "K",
        t("video.noteCount", { count: notes.length }),
      ].filter(Boolean).join(" · "),
    },
    defaultFileName: (mapSettingsMeta.titleUnicode || mapSettingsMeta.title || title || "ciel") + " - " + diffName,
  } : null;
  const videoExportBlocked = !currentDocReady ? null
    : notes.length === 0 ? t("video.disabledNoNotes")
    : !videoExportAudioUrl.trim() ? t("video.disabledNoAudio")
    : Math.abs(timeScale - 1) > 1e-6 ? t("video.disabledRate")
    : null;

  // 把当前编辑文档登记为全局 Relay 的输入源；Relay 的开关在 App 主界面，服务不随退出编辑器而停止。
  useEffect(() => {
    if (!relaySource) return;
    relaySource.current = {
      id: currentDocReady ? docTag : "", serialize: serializeCurrent, background: designBgUrl,
      time: getCurrentTime, length: totalMs, playing: playingNow,
    };
  });
  useEffect(() => {
    if (relayChanged) relayChanged.current = Date.now();
  }, [editState.revision, timingPoints, editedPreview, mapPatches, designAudio, designBg, designVideo,
    backgroundRemoved, videoRemoved, loadedText, keys, relayChanged]);

  /** 文件菜单：把当前编辑结果导出成其它格式（实现见 lib/chartExport）。 */
  async function exportCurrentChart(kind: ChartExportKind): Promise<void> {
    const text = serializeCurrent();
    if (text === null) return;
    try {
      // 音符 sampleFile 引用的自定义音效样本：桌面走曲库根目录拼 URL，Web 走 dev 的 api/assets；取不到会在 missingMedia 里列出。
      const sampleNames = Array.from(new Set(notes.map((n) => (n.sampleFile ?? "").trim()).filter(Boolean)));
      let sampleUrls: Record<string, string> | null = null;
      if (kind === "osz" && sampleNames.length && folder) {
        sampleUrls = {};
        if (isDesktop()) {
          try {
            const info = await loadLibraryInfo();
            const root = info.root.replace(/[\\/]+$/, "");
            for (const n of sampleNames) sampleUrls[n] = assetUrl(root + "\\" + folder + "\\" + n);
          } catch { /* 取不到时会在 missingMedia 里列出 */ }
        } else {
          for (const n of sampleNames) sampleUrls[n] = "api/assets/" + encodeURIComponent(folder) + "/" + encodeURIComponent(n);
        }
      }
      const missingMedia = await exportChartText(kind, text, title, diffName, {
        audioUrl: designAudio?.url ?? expectedTrack?.audioUrl ?? null,
        bgUrl: designBgUrl || null,
        bgName: designBg?.name ?? suite?.design?.bgName ?? null,
        videoUrl: previewVideo.clip?.url ?? null,
        videoName: previewVideo.clip?.name ?? null,
        sampleUrls,
      });
      if (missingMedia.length) setNotice({ title: t("nav.file"), body: t("shell.exportMissingMedia", { files: missingMedia.join(", ") }) });
    } catch (error) {
      setNotice({ title: t("nav.file"), body: error instanceof Error ? error.message : String(error) });
    }
  }

  const transportRow = (
            <div className="ce-transport-row flex shrink-0 items-stretch gap-2 pt-2">
              <div className="min-w-0 flex-1">
                <TransportBar
                  playing={playingNow}
                  currentMs={currentMs}
                  getCurrentMs={getCurrentTime}
                  durationMs={durationMs > 0 ? durationMs : notesEndMs}
                  onTogglePlay={togglePlayback}
                  onSeek={(ms) => seekTo(ms, "smooth")}
                  snapDivisor={view.snapDivisor}
                  snapFree={view.snapFree}
                  snapGrid={view.snapGrid}
                  onSnap={(snapDivisor) => setView((v) => ({ ...v, snapDivisor, snapGrid: true }))}
                  onSnapFreeChange={(snapFree) => setView((v) => ({ ...v, snapFree }))}
                  onSnapGridChange={(snapGrid) => setView((v) => ({ ...v, snapGrid }))}
                  scrollSpeed={view.scrollSpeed}
                  onScrollSpeed={(scrollSpeed) => setView((v) => ({ ...v, scrollSpeed }))}
                  jumpOpen={jumpOpen}
                  onJumpOpenChange={setJumpOpen}
                  getSelectionTimestamp={selectionCount > 0 ? getSelectionTimestamp : undefined}
                  playDisabled={!currentDiff || !(playbackTrack?.audioUrl?.trim())}
                  playKey={playKeyLabel}
                />
              </div>
              {cielSettings.showPpCounter && (
                <PpCounter
                  embedded
                  notes={notes}
                  keyCount={keys}
                  playbackRate={ratePreviewActive ? basePlaybackRate : (typeof snap.playbackRate === "number" ? snap.playbackRate : 1)}
                  disabled={ratePreviewActive}
                  onPlaybackRateChange={(rate) => {
                    if (ratePreviewActive) return;
                    media.setPreservesPitch(cielSettings.keepPitchWhenSlowed);
                    setBasePlaybackRate(rate);
                  }}
                />
              )}
            </div>
  );

  return (
    <div className="ce-root" style={theme.style} data-performance={cielSettings.performanceMode ? "on" : "off"} data-zen={zenMode ? "on" : "off"}>
      <div className="ce-wallpaper" aria-hidden="true" style={theme.cover.url ? { backgroundImage: 'url("' + theme.cover.url.replace(/"/g, '%22') + '")' } : undefined}>
        {theme.cover.previous && <img key={theme.cover.url} className="ce-cover-out" src={theme.cover.previous} alt="" />}
      </div>
      <div className="relative z-10 flex h-full min-h-0 gap-2.5 overflow-hidden p-2.5">
        {/* 左：编辑器侧栏（app-card-rail，展开 w-64 / 折叠 w-[52px]） */}
        {!zenMode && (
          <AppSidebar
            collapsed={sidebarCollapsed}
            onToggleCollapsed={() => setSidebarCollapsed((v) => !v)}
            onBackToLibrary={handleExit}
            onSettings={() => onOpenSettings?.()}
            editor={sidebarEditor}
          />
        )}

        {/* 右侧工作区卡片 */}
        <div className="app-card relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {settingsSlot ? (
            <>
              <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{settingsSlot}</div>
              <div className="flex shrink-0 flex-col pt-2">{transportRow}</div>
            </>
          ) : (
          <>
          <header className="ce-editor-head relative flex h-[38px] shrink-0 items-center gap-2 border-b border-white/[0.07] px-3 text-xs text-slate-300">
            <div role="tablist" aria-label={t("shell.tablistAria")} className="absolute left-1/2 top-0 flex h-full -translate-x-1/2 shrink-0 items-stretch">
              {EDITOR_TABS.map((tab) => (
                <button key={tab} type="button" role="tab" aria-selected={activeTab === tab} onClick={() => setActiveTab(tab)} className="ce-top-tab">{editorTabLabel(tab)}</button>
              ))}
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {referenceOptions.length > 0 && !railOpen && (
                <Menu
                  label={<span className="block max-w-[9.5rem] truncate">{referenceDiff ? t("shell.referenceName", { name: referenceData?.file === referenceDiff.file ? referenceData.name : referenceDiff.name }) : t("shell.reference")}</span>}
                  items={[
                    ...referenceOptions.map((d) => ({ label: d.name + " (" + d.keys + "K)", title: d.name, onClick: () => setReferenceId(d.file) })),
                    ...(referenceDiff ? [{ separator: true as const }, { label: t("shell.referenceOff"), danger: true, onClick: () => setReferenceId(null) }] : []),
                  ]}
                />
              )}
              {referenceActive && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!canSwapReferenceNow}
                  title={canSwapReferenceNow ? t("shell.referenceSwapTitle") : t("shell.referenceSwapRateBlocked")}
                  onClick={swapReferenceDifficulty}
                >
                  {t("shell.referenceSwap")}
                </Button>
              )}
              {load.status === "error" && <Button size="sm" variant="ghost" className="text-rose-300" onClick={() => setReloadTick((n) => n + 1)}>{t("shell.retry")}</Button>}
              <Button size="sm" variant="ghost" onClick={handleUndo} disabled={!canUndoDoc} title={t("shell.undoTitle")}>{t("shell.undo")}</Button>
              <Button size="sm" variant="ghost" onClick={handleRedo} disabled={!canRedoDoc} title={t("shell.redoTitle")}>{t("shell.redo")}</Button>
              <Menu label={t("nav.file")} items={[
                { label: t("file.exportOsz"), disabled: !editStore, onClick: () => { void exportCurrentChart("osz"); } },
                { label: t("file.exportSm"), disabled: !editStore, onClick: () => { void exportCurrentChart("sm"); } },
                { label: t("file.exportQua"), disabled: !editStore, onClick: () => { void exportCurrentChart("qua"); } },
                { label: t("file.exportMc"), disabled: !editStore, onClick: () => { void exportCurrentChart("mc"); } },
                { separator: true },
                { label: t("file.exportImage"), disabled: !videoExportSrc || !notes.length, onClick: () => setImageOpen(true) },
                ...(isDesktop() ? [{ label: t("file.exportVideo"), disabled: !editStore || !currentDocReady, onClick: () => setVideoExportOpen(true) }] : []),
                { separator: true },
                { label: t("file.backups"), onClick: () => { void import("../shared/backup").then(m => m.buildBackupBlob()).then((blob) => downloadBlobFile("ciel-backup.zip", blob)).catch(() => {}); } },
                { separator: true },
                { label: t("file.openText"), disabled: !editStore, onClick: () => {
                  const text = serializeCurrent();
                  if (text === null) return;
                  if (!isDesktop()) {
                    downloadBlobFile("Ciel.osu.txt", new Blob([text], { type: "text/plain;charset=utf-8" }));
                    return;
                  }
                  void openChartText(text).catch(() => setNotice({ title: t("nav.file"), body: t("file.openTextFailed") }));
                } },
              ]} />
            </div>
          </header>

          {/* 中间：画布 + 传输条 + 技能分布/时间轴卡片 + 状态条 */}
          <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="relative isolate flex min-h-0 w-full flex-1">
              <div ref={videoStage} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden"
                style={editingVideo && settings.backgroundBlur > 0 ? { filter: "blur(" + settings.backgroundBlur + "px)" } : undefined} />
              <ManiaEditor
                notes={notes}
                keyCount={keys}
                timingPoints={timingPoints}
                previewTime={previewTime}
                view={view}
                getCurrentTime={getCurrentTime}
                getVisualCurrentTime={getVisualCurrentTime}
                isVisualSeekActive={isVisualSeekActive}
                isPlaying={playingNow}
                seekSignal={seekSignal}
                backgroundUrl={designBgUrl || null}
                storyboard={storyboard.scene}
                designVisible={activeTab === "design"}
                videoElement={previewVideo.element}
                videoOffsetMs={previewVideo.clip?.offsetMs}
                backgroundKey={designBgUrl || null}
                backgroundStage={referenceActive ? { share: 0.535, part: 0 } : undefined}
                dimBackground={settings.dimBackground}
                backgroundBlur={settings.backgroundBlur}
                skin={null}
                playfieldScale={settings.playfieldScale}
                noteHeightScale={settings.noteHeightScale}
                longNoteBodyScale={settings.longNoteBodyScale}
                smoothScrolling={settings.smoothScrolling}
                playbackRate={typeof snap.playbackRate === "number" ? snap.playbackRate : 1}
                timeScale={timeScale}
                upscroll={settings.upscroll}
                zenMode={zenMode}
                onPlaceNote={onPlaceNote}
                onDeleteNote={onDeleteNote}
                onAddNotes={onAddNotes}
                onDeleteNotes={onDeleteNotes}
                onMoveNotes={onMoveNotes}
                onView={setView}
                onSeek={seekTo}
                currentHitSound={0}
                currentSampleSet={0}
                onCurrentHitSound={noop}
                onCurrentSampleSet={noop}
                patternTitle={title + (artist ? " – " + artist : "")}
                difficultyName={diffName}
                keyboardShortcuts={activeTab === "edit"}
                laneColourScheme={cielSettings.colourblindLanes ? "colourblind" : "default"}
                snapColours={cielSettings.snapColouredNotes}
                waveformTransparency={cielSettings.waveformTransparency}
                hitPosition={settings.playfieldHitPosition}
                hitLight={false}
                showTimingLines={settings.showTimingLines}
                svPreview={settings.svPreview ?? cielSettings.svPreviewPlayback}
                editorKeybinds={cielSettings.editorKeybinds}
                bookmarks={bookmarks}
                songEndMs={durationMs > 0 ? durationMs : notesEndMs + 1000}
                svEndMs={graphDuration}
                rightInset={railOpen && !zenMode ? 376 : 0}
                playfieldBoundsRef={playfieldBoundsRef}
                onSelectionRange={handleSelectionRange}
                selectionIds={selection}
                waveformOverlay={cielSettings.showWaveform ? waveform : null}
                onToggleWaveformOverlay={() => updateCielSettings({ showWaveform: !cielSettings.showWaveform })}
              />
              {referenceDiff && (
                <div className="relative z-10 h-full min-h-0 shrink-0 overflow-hidden border-l border-white/[0.06]" style={{ width: "46.5%" }}>
                  {referenceData?.file === referenceDiff.file ? (
                    <div className="ce-reference-pane h-full w-full">
                      <ManiaEditor
                        key={referenceData.file}
                        notes={referenceData.notes}
                        keyCount={referenceData.keys}
                        timingPoints={referenceData.timing}
                        previewTime={referenceData.preview}
                        view={view}
                        getCurrentTime={getCurrentTime}
                        getVisualCurrentTime={getVisualCurrentTime}
                        isVisualSeekActive={isVisualSeekActive}
                        isPlaying={playingNow}
                        seekSignal={seekSignal}
                        backgroundUrl={designBgUrl || null}
                        storyboard={storyboard.scene}
                        designVisible={activeTab === "design"}
                        videoElement={previewVideo.element}
                        videoOffsetMs={previewVideo.clip?.offsetMs}
                        backgroundKey={designBgUrl || null}
                        backgroundStage={{ share: 0.535, part: 1 }}
                        dimBackground={settings.dimBackground}
                        backgroundBlur={settings.backgroundBlur}
                        skin={null}
                        playfieldScale={settings.playfieldScale}
                        noteHeightScale={settings.noteHeightScale}
                        longNoteBodyScale={settings.longNoteBodyScale}
                        smoothScrolling={settings.smoothScrolling}
                        playbackRate={typeof snap.playbackRate === "number" ? snap.playbackRate : 1}
                        timeScale={timeScale}
                        upscroll={settings.upscroll}
                        zenMode={zenMode}
                        onPlaceNote={noop}
                        onDeleteNote={noop}
                        onAddNotes={noop}
                        onDeleteNotes={noop}
                        onMoveNotes={noop}
                        onView={noop}
                        onSeek={noop}
                        currentHitSound={0}
                        currentSampleSet={0}
                        onCurrentHitSound={noop}
                        onCurrentSampleSet={noop}
                        patternTitle={title + (artist ? " – " + artist : "")}
                        difficultyName={referenceData.name}
                        keyboardShortcuts
                        laneColourScheme={cielSettings.colourblindLanes ? "colourblind" : "default"}
                        snapColours={cielSettings.snapColouredNotes}
                        waveformTransparency={cielSettings.waveformTransparency}
                        hitPosition={settings.playfieldHitPosition}
                        hitLight={false}
                        showTimingLines={settings.showTimingLines}
                        svPreview={settings.svPreview ?? cielSettings.svPreviewPlayback}
                                editorKeybinds={cielSettings.editorKeybinds}
                        songEndMs={durationMs > 0 ? durationMs : notesEndMs + 1000}
                svEndMs={graphDuration}
                        readOnly
                        referenceSelectOnly
                        hideClipboard
                        hideHints
                      />
                    </div>
                  ) : (
                    <div className="grid h-full w-full place-items-center text-xs text-slate-500">{t("shell.referenceLoading")}</div>
                  )}
                </div>
              )}
              {!suite && <div className="pointer-events-none absolute inset-0 grid place-items-center bg-ink-950/70 text-xs text-slate-400">{t("shell.notOpen")}</div>}
              {suite && (load.status !== "ready" || load.doc !== docTag) && <div className="pointer-events-none absolute inset-x-0 top-3 z-20 mx-auto w-fit rounded-md border border-ink-600 bg-ink-900/95 px-3 py-1.5 text-xs text-slate-200">{emptyMessage ?? t("shell.loading")}</div>}
              {layoutEditing && (
                <EditorLayoutOverlay
                  settings={settings}
                  scrollSpeed={view.scrollSpeed}
                  playfieldBoundsRef={playfieldBoundsRef}
                  onPatch={patchSettings}
                  onScrollSpeed={(scrollSpeed) => setView((v) => ({ ...v, scrollSpeed }))}
                  onDone={() => setLayoutEditing(false)}
                />
              )}
              {/* 右：挂在 #map-settings-host 上的 setup rail（谱面设置 / 书签 / 版本 / SV） */}
              {!zenMode && (
                <SetupRail
                  settings={<MapSettingsPanel inline open={railOpen} onClose={() => {}} meta={mapSettingsMeta} diff={mapSettingsDiff} onMetaChange={applyMetaPatch} onDiffChange={applyDiffPatch} onRemapKeys={remapKeyCount} />}
                  bookmarks={<BookmarkPanel bookmarks={bookmarks} labels={bookmarkLabels} onSeek={(ms) => seekTo(ms, "instant")} currentTime={() => getCurrentTime()} onChange={(list, labels) => commitBookmarks(list, labels)} />}
        versions={<VersionControlPanel key={versionStoreKey ?? "none"} storageKey={versionStoreKey ?? "ciel-editor"} onCreate={makeSnapshot} onRestore={restoreSnapshot} refreshTick={versionTick} />}
                  sv={<SvModal inline open onClose={noop} timingPoints={timingPoints} onTimingPoints={setTimingPoints} getCurrentTime={getCurrentTime} selectionRange={selectionRange} readOnly={!currentDocReady} bookmarks={bookmarks} bookmarkLabels={bookmarkLabels} endMs={Math.max(totalMs, notesEndMs, 1000)} key={docTag} />}
                />
              )}
                        {activeTab === "design" && (
              <DesignView
                onClose={noop}
                audio={{ name: designAudioName }}
                onAudioFile={pickDesignAudio}
                onRevertAudio={revertDesignAudio}
                canRevertAudio={canRevertAudio}
                background={designBackgroundFile}
                dimBackground={settings.dimBackground}
                backgroundBlur={settings.backgroundBlur}
                onBackgroundFile={pickDesignBackground}
                onClearBackground={removeDesignBackground}
                onRevertBackground={revertDesignBackground}
                canRevertBackground={canRevertBackground}
                onExportBackground={() => { void exportDesignBackground(); }}
                storyboardState={storyboard}
                storyboardTime={() => getCurrentTime() * timeScale}
                playing={playingNow}
                videoEnabled={previewVideo.enabled}
                onVideoEnabled={previewVideo.setEnabled}
                video={previewVideo.clip}
                videoElement={previewVideo.element}
                videoFailed={previewVideo.failed}
                videoOffsetMs={previewVideo.clip?.offsetMs ?? 0}
                originalVideo={!designVideo}
                onVideoFile={pickDesignVideo}
                onClearVideo={removeDesignVideo}
                onRevertVideo={revertDesignVideo}
                canRevertVideo={canRevertVideo}
                onVideoOffsetMs={(ms) => setDesignVideo((v) => (v ? { ...v, offsetMs: ms } : v))}
              />
            )}
            {activeTab === "timing" && (
              <TimingView
                key={docTag}
                onClose={noop}
                backgroundUrl={designBgUrl || null}
                dimBackground={settings.dimBackground}
                backgroundBlur={settings.backgroundBlur}
                timing={{
                  timingPoints,
                  onTimingPoints: setTimingPoints,
                  isPlaying: playingNow,
                  getCurrentTime,
                  onToggle: togglePlayback,
                  previewTime: editedPreview,
                  onPreviewTime: setPreviewPoint,
                  onShiftMarkers: shiftMarkers,
                  moveNotes: moveNotesWithTiming,
                  onMoveNotes: (next) => updateCielSettings({ moveNotesWithTiming: next }),
                  metronomeVolume: 1,
                  audioBuffer: waveform?.buffer ?? null,
                  timeScale,
                  // 桌面端「检测 BPM」：读当前音频估单一 BPM + offset；变速难度按 rate 换算（BPM × rate，offset ÷ rate）。
                  onDetectBpm: isDesktop() && detectAudioUrl
                    ? async (bpm?: number) => {
                        // 已知 BPM 是当前难度（谱面时间）的 BPM：换算回音频原始 BPM 再测。
                        const raw = await detectBpm(detectAudioUrl, bpm === undefined ? undefined : bpm / timeScale);
                        return { bpm: bpm === undefined ? raw.bpm * timeScale : bpm, offsetMs: raw.offsetMs / timeScale };
                      }
                    : undefined,
                  detectKey: (playbackTrackId ?? "") + "|" + timeScale + "|" + detectAudioUrl,
                }}
              />
            )}
</div>
            {transportRow}
            <div className="ce-timeline-panel mx-2 mb-1 overflow-hidden rounded-xl border border-white/[0.07]" style={{ maxHeight: 148 }}>
              {cielSettings.showSkillsetGraph && <SkillsetGraph
                open
                collapsed={skillsetCollapsed}
                onToggleCollapsed={toggleSkillsetCollapsed}
                key={skillDocument}
                points={analysis?.points ?? null}
                updating={!!analysis && analysis.notes !== notes}
                duration={graphDuration}
                keyCount={keys}
                supported={graphSupported}
                onSeek={seekTo}
              />}
              {cielSettings.showBottomTimeline && <BottomTimeline
                waveform={waveform}
                notes={notes}
                timingPoints={timingPoints}
                previewTime={previewTime}
                duration={graphDuration}
                timeScale={timeScale}
                getCurrentTime={getCurrentTime}
                getVisualCurrentTime={getVisualCurrentTime}
                isVisualSeekActive={isVisualSeekActive}
                isPlaying={playingNow}
                seekSignal={seekSignal}
                smoothScrolling={settings.smoothScrolling}
                onSeek={seekTo}
                sensitivity={timelineSensitivity}
                onSensitivity={setTimelineSensitivity}
                revealWaveform={cielSettings.showTimelineWaveform}
                showWaveform={cielSettings.showTimelineWaveform}
                simplified={cielSettings.simplifyBottomTimeline}
                bookmarks={bookmarks}
                bookmarkLabels={bookmarkLabels}
                onAddBookmark={addBookmark}
                onRenameBookmark={renameBookmark}
                onRemoveBookmark={removeBookmark}
                onPreviousBookmark={() => { const t = bookmarkInDirection(bookmarks, getCurrentTime(), "previous"); if (t !== null) seekTo(t, "smooth"); }}
                onNextBookmark={() => { const t = bookmarkInDirection(bookmarks, getCurrentTime(), "next"); if (t !== null) seekTo(t, "smooth"); }}
              />}
            </div>
            <EditorStatusBar
              title={title}
              difficultyName={diffName}
              keyCount={keys}
              bpmLabel={bpmLabel}
              notesCount={stats ? stats.count : null}
              lnPercent={lnPercent}
              avgNps={avgNps}
              peakNps={peakNps}
              selectionCount={selectionCount}
              readOnlyLabel={snap.error === "no-audio" && trackMatches ? t("shell.readOnlyNoAudio") : documentDirty ? t("shell.readOnlyDirty") : t("shell.readOnlySynced")}
            />
          </main>
          </>
          )}
        </div>
      </div>
      <div id="ce-portal-host" className="relative z-[100]" />
      {presetOpen && (
        <PresetBrowserModal
          open
          onClose={() => setPresetOpen(false)}
          activeKeyCount={keys}
          selection={selectionPattern}
          onCopy={(pattern) => {
            pushClip({ kind: "notes", id: "preset-" + Date.now(), notes: pattern });
            setPresetOpen(false);
          }}
        />
      )}
      {exitPrompt && !notice && (
        <ExitDialog title={t("shell.exitTitle")}
          body={exitSummary()}
          cancel={t("shell.exitCancel")} confirm={t("shell.exitSave")} busyLabel={t("shell.saving")}
          performanceMode={cielSettings.performanceMode}
          onCancel={cancelExitPrompt} onConfirm={saveAndExit}
        discard={{ label: t("shell.exitDiscard"), run: () => { setExitPrompt(false); clearRecovery(versionStoreKey ?? undefined); leaveEditor(); } }} />
      )}
      {notice && (
        <Modal open title={notice.title} onClose={() => {
          setNotice(null);
          if (exitAfterNoticeRef.current) {
            exitAfterNoticeRef.current = false;
            finishSavedExit();
          }
        }}>
          <p className="text-sm leading-relaxed text-slate-300">{notice.body}</p>
        </Modal>
      )}
      {imageOpen && videoExportSrc && (
        <Suspense fallback={null}>
          <ChartImageModal source={videoExportSrc} onClose={() => setImageOpen(false)} />
        </Suspense>
      )}
      {isDesktop() && videoExportOpen !== null && (
        <Suspense fallback={null}>
          <VideoExportModal
            open={videoExportOpen}
            onClose={() => setVideoExportOpen(false)}
            source={videoExportSrc}
            disabledReason={videoExportBlocked}
            onDone={() => setNotice({ title: t("video.title"), body: t("video.saved") })}
          />
        </Suspense>
      )}
      {mapCheckOpen && RegisteredMapCheckPanel && (
        <Modal open title={t("nav.mapCheck")} onClose={() => setMapCheckOpen(false)}>
          <RegisteredMapCheckPanel
            open
            context={{ difficultyName: diffName, bpm: bpmNumeric ?? 0 }}
            notes={notes}
            keyCount={keys}
            timingPoints={timingPoints}
            metadata={{ title: mapSettingsMeta.title, artist: mapSettingsMeta.artist, creator: mapSettingsMeta.creator, version: mapSettingsDiff.name }}
            audioFile={chart?.audioFilename ?? ""}
            audioAvailable={Boolean((playbackTrack?.audioUrl ?? "").trim())}
            backgroundFile={chart?.backgroundFilename ?? ""}
            backgroundAvailable={Boolean(bgUrl)}
            previewTimeMs={previewTime}
            audioDurationMs={waveform ? waveform.peaks.length * waveform.bucketMs / timeScale : null}
            onJump={(timeMs, ids) => {
              seekTo(timeMs, "smooth");
              storeRef.current?.setSelection(new Set(ids));
              setMapCheckOpen(false);
            }}
          />
        </Modal>
      )}
    </div>
  );
}
export default EditorShell;
