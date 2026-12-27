/** 应用语言状态（App/editor/settings 共用）：读本地偏好/系统语言，变更时广播 ciel:language 事件。 */
import { useEffect, useState } from "react";
import { STORAGE_KEYS, readStorage, writeStorage } from "../app/storage";

export type AppLanguage = "zh-CN" | "en";
export const APP_LANGUAGES: AppLanguage[] = ["zh-CN", "en"];
const KEY = STORAGE_KEYS.language;

function detectSystemLanguage(): AppLanguage {
  const list = typeof navigator !== "undefined" && navigator.languages?.length ? navigator.languages : [typeof navigator !== "undefined" ? navigator.language : "en"];
  for (const raw of list) {
    const lang = String(raw).toLowerCase();
    if (lang.startsWith("zh")) return "zh-CN";
    if (lang.startsWith("en")) return "en";
  }
  return "en";
}

let cachedLang: AppLanguage | null = null;

function current(): AppLanguage {
  if (cachedLang) return cachedLang;
  const saved = readStorage(KEY);
  if (saved === "en" || saved === "zh-CN") return (cachedLang = saved);
  return (cachedLang = detectSystemLanguage());
}

export function getAppLanguage(): AppLanguage { return current(); }
export function setAppLanguage(lang: AppLanguage): void {
  cachedLang = lang;
  writeStorage(KEY, lang);
  if (typeof document !== "undefined") document.documentElement.lang = lang;
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("ciel:language"));
}
export function useAppLanguage(): AppLanguage {
  const [lang, setLang] = useState<AppLanguage>(current);
  useEffect(() => { const onChange = () => setLang(current()); window.addEventListener("ciel:language", onChange); return () => window.removeEventListener("ciel:language", onChange); }, []);
  return lang;
}
