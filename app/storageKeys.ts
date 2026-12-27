/** 统一逻辑存储键名（业务层只管这些键；桌面/Mozilla 文件布局由 storageLayout 决定）。 */
export const STORAGE_KEYS = {
  favs: "ciel.favs",
  localCharts: "ciel.localCharts.v1",
  presets: "ciel.presets.v1",
  setupRailOpen: "ciel.editor.setupRailOpen",
  mapOverviewRect: "ciel.editor.mapOverview.v1",
  placementTool: "ciel-editor:placement-tool",
  skillsetCollapsed: "ciel.editor.skillsetCollapsed.v1",
  language: "ciel.language.v1",
  localProjects: "ciel.newProjects.v1",
  libraryRoot: "ciel.libraryRoot.v1",
  recentPlayed: "ciel.recentPlayed.v1",
  recentEdits: "ciel.recentEdits.v1",
  recovery: "ciel.editorRecovery",
} as const;

export const STORAGE_PREFIXES = {
  rateDiffs: "ciel.rateDiffs.v1.",
  bookmarks: "ciel.editor.bookmarks.v2.",
  versions: "ciel.editor.versions.v1.",
} as const;

export const CIEL_SETTINGS_KEY = "ciel.settings.v1";
export const CIEL_LIBRARY_BACKGROUND_KEY = "ciel.settings.background.v1";

/** 旧版 localStorage / 迁移时只接管的 Ciel 键（不碰同源其它应用的键）。 */
export function isCielStorageKey(key: string): boolean {
  return key.startsWith("ciel.") || key.startsWith("ciel-editor:");
}
