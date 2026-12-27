import { t as translate, type TranslateParams } from "../i18n/core";
export type Translate = (key: string, params?: TranslateParams) => string;
export function useT(): Translate { return translate; }
export function useLocale(): string { return "zh-CN"; }
export function t(key: string, params?: TranslateParams): string { return translate(key, params); }
