import { zh } from "./zh";
import { en } from "./en";
import { getAppLanguage } from "../../shared/language";
import { interpolate } from "../../shared/translate";

export type TranslateParams = Record<string, string | number>;
export type MessageKey = keyof typeof zh;

/** Current editor language, shared with the app shell through app/i18n. */
export function editorLanguage(): "zh-CN" | "en" {
  return getAppLanguage();
}

export function t(key: string, params?: TranslateParams): string {
  const dict: Record<string, string> = editorLanguage() === "en" ? en : zh;
  return interpolate(dict[key] ?? zh[key] ?? key, params);
}

export const translate = (_locale: string, key: string, params?: TranslateParams): string => t(key, params);
