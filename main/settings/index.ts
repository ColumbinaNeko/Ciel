/**
 * 设置模块的公开入口。
 * 主代理可以：
 *   import SettingsPage, { useCielSettings, updateCielSettings } from "./settings";
 * 或只引入 SettingsPage 替换内联设置区，然后从 "./settings/store" 读取 autoRandom / showDiffs 等。
 */
export { default, default as SettingsPage } from "./SettingsPage";
export type { SettingsPageProps } from "./SettingsPage";
export * from "./schema";
export * from "./store";
