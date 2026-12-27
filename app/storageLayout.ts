/** 规范化存储布局（纯函数）：逻辑键/值 <-> ciel_data 下的分域 JSON 文件。
 *
 * ciel_data/
 *   meta.json                    布局说明与 schemaVersion
 *   settings/app.json            设置、语言、曲库目录与自选背景（体积大所以单独字段）
 *   library/collections.json     收藏、歌单
 *   library/projects.json        本地项目索引
 *   library/charts.json          本地导入/编辑的谱面正文
 *   library/activity.json        最近播放、最近编辑
 *   editor/preferences.json      编辑器界面状态、预设
 *   editor/bookmarks.json        各谱面书签
 *   editor/versions.json         各谱面版本快照
 *   editor/rate-diffs.json       各谱面集已建的 Rate 难度
 *   editor/recovery.json         未保存恢复标记
 *   extra/entries.json           未纳入布局的其它键（原样留底，避免升级丢数据）
 */
import {
  CIEL_LIBRARY_BACKGROUND_KEY,
  CIEL_SETTINGS_KEY,
  STORAGE_KEYS,
  STORAGE_PREFIXES,
} from "./storageKeys";

export type StorageEntryMap = Record<string, string>;
export const STORE_SCHEMA_VERSION = 1;
export const WEB_STORAGE_FILE_PREFIX = "ciel_data/";
export const STORAGE_LAYOUT_FILES = [
  "meta.json",
  "settings/app.json",
  "library/collections.json",
  "library/projects.json",
  "library/charts.json",
  "library/activity.json",
  "editor/preferences.json",
  "editor/bookmarks.json",
  "editor/versions.json",
  "editor/rate-diffs.json",
  "editor/recovery.json",
  "extra/entries.json",
] as const;

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}

function parseObject(raw: string | undefined): Record<string, unknown> | null {
  if (raw === undefined) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** 旧版单文件 store：{ version: 1, data: { key: rawString } }。 */
export function parseLegacyStore(raw: string | null | undefined): StorageEntryMap | null {
  if (!raw) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const rec = parsed as Record<string, unknown>;
  const data = rec.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const out: StorageEntryMap = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

export function serializeStorageFiles(entries: StorageEntryMap): Record<string, string> {
  const consumed = new Set<string>();
  const extras: StorageEntryMap = {};
  const take = (key: string): string | undefined => {
    const value = entries[key];
    if (value !== undefined) consumed.add(key);
    return value;
  };
  const putParsed = (target: Record<string, unknown>, field: string, raw: string | undefined, sourceKey: string): void => {
    if (raw === undefined) return;
    try { target[field] = JSON.parse(raw); } catch { extras[sourceKey] = raw; }
  };

  /* settings/app.json */
  const settingsFile: Record<string, unknown> = {};
  putParsed(settingsFile, "settings", take(CIEL_SETTINGS_KEY), CIEL_SETTINGS_KEY);
  putParsed(settingsFile, "background", take(CIEL_LIBRARY_BACKGROUND_KEY), CIEL_LIBRARY_BACKGROUND_KEY);
  const language = take(STORAGE_KEYS.language);
  if (language !== undefined) settingsFile.language = language;
  const libraryRoot = take(STORAGE_KEYS.libraryRoot);
  if (libraryRoot !== undefined) settingsFile.libraryRoot = libraryRoot;

  /* library/collections.json */
  const collections: Record<string, unknown> = {};
  putParsed(collections, "favorites", take(STORAGE_KEYS.favs), STORAGE_KEYS.favs);
  putParsed(collections, "playlists", take("ciel.playlists"), "ciel.playlists");

  /* library/projects.json */
  const projects: Record<string, unknown> = {};
  putParsed(projects, "sets", take(STORAGE_KEYS.localProjects), STORAGE_KEYS.localProjects);

  /* library/charts.json */
  const charts: Record<string, unknown> = {};
  putParsed(charts, "documents", take(STORAGE_KEYS.localCharts), STORAGE_KEYS.localCharts);

  /* library/activity.json */
  const activity: Record<string, unknown> = {};
  putParsed(activity, "recentlyPlayed", take(STORAGE_KEYS.recentPlayed), STORAGE_KEYS.recentPlayed);
  putParsed(activity, "recentlyEdited", take(STORAGE_KEYS.recentEdits), STORAGE_KEYS.recentEdits);

  /* editor/preferences.json */
  const preferences: Record<string, unknown> = {};
  const rail = take(STORAGE_KEYS.setupRailOpen);
  if (rail === "1" || rail === "0") preferences.setupRailOpen = rail === "1";
  else if (rail !== undefined) extras[STORAGE_KEYS.setupRailOpen] = rail;
  const placement = take(STORAGE_KEYS.placementTool);
  if (placement !== undefined) preferences.placementTool = placement;
  const collapsed = take(STORAGE_KEYS.skillsetCollapsed);
  if (collapsed === "1" || collapsed === "0") preferences.skillsetCollapsed = collapsed === "1";
  else if (collapsed !== undefined) extras[STORAGE_KEYS.skillsetCollapsed] = collapsed;
  putParsed(preferences, "mapOverviewRect", take(STORAGE_KEYS.mapOverviewRect), STORAGE_KEYS.mapOverviewRect);
  putParsed(preferences, "presets", take(STORAGE_KEYS.presets), STORAGE_KEYS.presets);

  /* editor/recovery.json */
  const recovery: Record<string, unknown> = {};
  putParsed(recovery, "marker", take(STORAGE_KEYS.recovery), STORAGE_KEYS.recovery);

  /* 按前缀分文档的域：bookmarks / versions / rate-diffs */
  const bookmarks: Record<string, unknown> = {};
  const versions: Record<string, unknown> = {};
  const rateDiffs: Record<string, unknown> = {};
  for (const key of Object.keys(entries).sort()) {
    if (consumed.has(key)) continue;
    if (key.startsWith(STORAGE_PREFIXES.bookmarks)) {
      consumed.add(key);
      const suffix = key.slice(STORAGE_PREFIXES.bookmarks.length);
      const value = parseObject(entries[key]);
      if (value) { /* arrays are JSON values too; parse directly below */ }
      try { bookmarks[suffix] = JSON.parse(entries[key]); } catch { extras[key] = entries[key]; }
    } else if (key.startsWith(STORAGE_PREFIXES.versions)) {
      consumed.add(key);
      const suffix = key.slice(STORAGE_PREFIXES.versions.length);
      try { versions[suffix] = JSON.parse(entries[key]); } catch { extras[key] = entries[key]; }
    } else if (key.startsWith(STORAGE_PREFIXES.rateDiffs)) {
      consumed.add(key);
      const suffix = key.slice(STORAGE_PREFIXES.rateDiffs.length);
      try { rateDiffs[suffix] = JSON.parse(entries[key]); } catch { extras[key] = entries[key]; }
    }
  }

  /* 其余键原样进 extra/entries.json */
  for (const [key, value] of Object.entries(entries)) if (!consumed.has(key)) extras[key] = value;

  const files: Record<string, string> = {
    "meta.json": pretty({
      app: "Ciel",
      schemaVersion: STORE_SCHEMA_VERSION,
      layout: {
        settings: "settings/app.json",
        library: ["library/collections.json", "library/projects.json", "library/charts.json", "library/activity.json"],
        editor: ["editor/preferences.json", "editor/bookmarks.json", "editor/versions.json", "editor/rate-diffs.json", "editor/recovery.json"],
        extra: "extra/entries.json",
      },
    }),
    "settings/app.json": pretty(settingsFile),
    "library/collections.json": pretty(collections),
    "library/projects.json": pretty(projects),
    "library/charts.json": pretty(charts),
    "library/activity.json": pretty(activity),
    "editor/preferences.json": pretty(preferences),
    "editor/bookmarks.json": pretty({ documents: bookmarks }),
    "editor/versions.json": pretty({ documents: versions }),
    "editor/rate-diffs.json": pretty({ folders: rateDiffs }),
    "editor/recovery.json": pretty(recovery),
    "extra/entries.json": pretty({ entries: extras }),
  };
  return files;
}

export function parseStorageFiles(files: Record<string, string>): StorageEntryMap {
  const entries: StorageEntryMap = {};
  const setJson = (key: string, value: unknown): void => { entries[key] = JSON.stringify(value); };

  const app = parseObject(files["settings/app.json"]);
  if (app) {
    if (app.settings !== undefined) setJson(CIEL_SETTINGS_KEY, app.settings);
    if (app.background !== undefined) setJson(CIEL_LIBRARY_BACKGROUND_KEY, app.background);
    if (typeof app.language === "string") entries[STORAGE_KEYS.language] = app.language;
    if (typeof app.libraryRoot === "string") entries[STORAGE_KEYS.libraryRoot] = app.libraryRoot;
  }
  const collections = parseObject(files["library/collections.json"]);
  if (collections) {
    if (collections.favorites !== undefined) setJson(STORAGE_KEYS.favs, collections.favorites);
    if (collections.playlists !== undefined) setJson("ciel.playlists", collections.playlists);
  }
  const projects = parseObject(files["library/projects.json"]);
  if (projects && projects.sets !== undefined) setJson(STORAGE_KEYS.localProjects, projects.sets);
  const charts = parseObject(files["library/charts.json"]);
  if (charts && charts.documents !== undefined) setJson(STORAGE_KEYS.localCharts, charts.documents);
  const activity = parseObject(files["library/activity.json"]);
  if (activity) {
    if (activity.recentlyPlayed !== undefined) setJson(STORAGE_KEYS.recentPlayed, activity.recentlyPlayed);
    if (activity.recentlyEdited !== undefined) setJson(STORAGE_KEYS.recentEdits, activity.recentlyEdited);
  }
  const preferences = parseObject(files["editor/preferences.json"]);
  if (preferences) {
    if (typeof preferences.setupRailOpen === "boolean") entries[STORAGE_KEYS.setupRailOpen] = preferences.setupRailOpen ? "1" : "0";
    if (typeof preferences.placementTool === "string") entries[STORAGE_KEYS.placementTool] = preferences.placementTool;
    if (typeof preferences.skillsetCollapsed === "boolean") entries[STORAGE_KEYS.skillsetCollapsed] = preferences.skillsetCollapsed ? "1" : "0";
    if (preferences.mapOverviewRect !== undefined) setJson(STORAGE_KEYS.mapOverviewRect, preferences.mapOverviewRect);
    if (preferences.presets !== undefined) setJson(STORAGE_KEYS.presets, preferences.presets);
  }
  const recovery = parseObject(files["editor/recovery.json"]);
  if (recovery && recovery.marker !== undefined) setJson(STORAGE_KEYS.recovery, recovery.marker);

  const docsFrom = (path: string, field: string, prefix: string): void => {
    const root = parseObject(files[path]);
    const docs = root ? parseObject(root[field] === undefined ? undefined : JSON.stringify(root[field])) : null;
    if (!docs) return;
    for (const [suffix, value] of Object.entries(docs)) setJson(prefix + suffix, value);
  };
  docsFrom("editor/bookmarks.json", "documents", STORAGE_PREFIXES.bookmarks);
  docsFrom("editor/versions.json", "documents", STORAGE_PREFIXES.versions);
  docsFrom("editor/rate-diffs.json", "folders", STORAGE_PREFIXES.rateDiffs);

  const extras = parseObject(files["extra/entries.json"]);
  const rawExtras = extras ? parseObject(extras.entries === undefined ? undefined : JSON.stringify(extras.entries)) : null;
  if (rawExtras) {
    for (const [key, value] of Object.entries(rawExtras)) {
      if (typeof value === "string" && entries[key] === undefined) entries[key] = value;
      else if (value !== undefined && entries[key] === undefined) entries[key] = JSON.stringify(value);
    }
  }
  return entries;
}
