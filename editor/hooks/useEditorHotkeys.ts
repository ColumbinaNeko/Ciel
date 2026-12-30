/** 编辑器全局快捷键（全部来自设置里的可重绑键位）：window keydown/keyup 监听，抽离 EditorShell 状态。 */
import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { composing, controlOwnsKey, isTextEntryTarget } from "../../shared/keyboardScope";
import { media } from "../../media";
import type { CielSettings } from "../../shared/settings";
import type { AppSettings, ViewState } from "../types";
import { MAX_SCROLL_SPEED, MIN_SCROLL_SPEED } from "../types";
import { bookmarkInDirection } from "../lib/bookmarks";
import { matchesBind, type EditorAction } from "../lib/editorKeybinds";
import { timelineKeyboardTarget } from "../lib/timelineKeys";
import { dialogIsOpen, shortcutOverlayIsOpen } from "./useDialog";
import { closestDivisor, nextSnapPreset, presetDivisors, snapDivisorForCode, stepDivisor } from "../lib/snapPresets";

export type EditorHotkeysDeps = {
  suspended: boolean;
  settings: CielSettings;
  updateSettings: (patch: Partial<CielSettings>) => void;
  handleDownload: () => void;
  handleUndo: () => void;
  handleRedo: () => void;
  togglePlayback: () => void;
  setActiveTab: (tab: "edit" | "design" | "timing") => void;
  railOpen: boolean;
  setRailOpen: (open: boolean) => void;
  setZenMode: Dispatch<SetStateAction<boolean>>;
  setView: Dispatch<SetStateAction<ViewState>>;
  patchSettings: (patch: Partial<AppSettings>) => void;
  getCurrentTime: () => number;
  durationMs: number;
  seekTo: (ms: number, transition?: "instant" | "smooth") => void;
  bookmarks: number[];
  addBookmark: (time: number) => void;
  slowPrevRateRef: { current: number | null };
  setJumpOpen: (open: boolean) => void;
};

/** 数值/只读输入框不接受空格，空格仍应映射播放/暂停；文字输入框保留空格输入。 */
function isNumericOrReadOnlyField(target: HTMLElement | null): boolean {
  if (!target || target.tagName !== "INPUT") return false;
  const input = target as HTMLInputElement;
  if (input.readOnly) return true;
  const mode = (input.getAttribute("inputmode") || "").toLowerCase();
  return input.type === "number" || mode === "numeric" || mode === "decimal";
}

export function useEditorHotkeys(deps: EditorHotkeysDeps) {
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const { suspended, slowPrevRateRef, settings: cielSettings } = deps;
  // 慢放按住期间失焦/切页签/改键/进入设置 都归还倍率，避免卡在 0.25x。
  useEffect(() => {
    const release = () => {
      const previous = slowPrevRateRef.current;
      if (previous === null) return;
      slowPrevRateRef.current = null;
      media.setPlaybackRate(previous);
    };
    const hidden = () => { if (document.hidden) release(); };
    const up = (event: KeyboardEvent) => {
      if (matchesBind(event.code, cielSettings.editorKeybinds.slowMo, event.key)) release();
    };
    window.addEventListener("blur", release);
    window.addEventListener("keyup", up);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("blur", release);
      window.removeEventListener("keyup", up);
      document.removeEventListener("visibilitychange", hidden);
      release();
    };
  }, [suspended, slowPrevRateRef, cielSettings.editorKeybinds.slowMo]);

  useEffect(() => {
    const seekByArrow = (event: KeyboardEvent) => {
      if (!/^Arrow(Left|Right|Up|Down)$/.test(event.key) || event.defaultPrevented ||
          event.altKey || event.ctrlKey || event.metaKey || composing(event)) return;
      const d = depsRef.current;
      if (d.suspended || shortcutOverlayIsOpen() || isTextEntryTarget(event.target)) return;
      if (event.target instanceof Element && event.target.closest('[data-sv-curve], select, [role="combobox"], [role="spinbutton"], [role="slider"], input[type="range"]')) return;
      const target = timelineKeyboardTarget(event.key, d.getCurrentTime(), d.durationMs, event.shiftKey);
      if (target === null) return;
      event.preventDefault();
      event.stopPropagation();
      d.seekTo(target, "instant");
    };
    window.addEventListener("keydown", seekByArrow, true);
    return () => window.removeEventListener("keydown", seekByArrow, true);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const d = depsRef.current;
      if (d.suspended) return;
      if (event.defaultPrevented || dialogIsOpen()) return;
      const target = event.target as HTMLElement | null;
      const textEntry = isTextEntryTarget(target);
      const blocksSpace = textEntry && !isNumericOrReadOnlyField(target);
      const chord = event.ctrlKey || event.metaKey;
      const key = (event.key || "").toLowerCase();
      const binds = d.settings.editorKeybinds;
      const is = (action: EditorAction): boolean => matchesBind(event.code, binds[action], event.key);

      // 播放/暂停（含自定义绑定）优先于控件默认动作：不看焦点来源、按钮/开关/滑条，也不因 Shift 按住失效。
      // 只有真正会输入空格的文字框保留空格；Ctrl/Alt/Meta+Space 留给输入法和系统（避免 Ctrl+Space 误暂停）。
      if (is("playPause")) {
        if (chord || event.altKey || blocksSpace) return;
        event.preventDefault();
        if (!event.repeat) d.togglePlayback();
        return;
      }
      if (controlOwnsKey(event)) return;
      // 打开的菜单/下拉不抢非空格快捷键；以后仍可专门处理菜单导航。
      if (shortcutOverlayIsOpen()) return;

      // Ctrl+S/G 在文字输入框里也要拦住浏览器默认行为并执行编辑器动作。
      if (chord && !event.altKey && !event.shiftKey && key === "s") { event.preventDefault(); d.handleDownload(); return; }
      if (chord && !event.altKey && !event.shiftKey && key === "g") { event.preventDefault(); d.setJumpOpen(true); return; }
      if (textEntry) return;
      if (chord && !event.altKey && key === "z") { event.preventDefault(); if (event.shiftKey) d.handleRedo(); else d.handleUndo(); return; }
      if (chord && !event.altKey && key === "y") { event.preventDefault(); d.handleRedo(); return; }
      if (chord || event.altKey) return;
      if (event.shiftKey && !is("scrollSpeedDown") && !is("scrollSpeedUp")) return;
      if (event.repeat && !is("volumeUp") && !is("volumeDown") && !is("scrollSpeedDown") && !is("scrollSpeedUp") && !is("zoomIn") && !is("zoomOut")) return;
      const nonTextInput = !!target && target.tagName === "INPUT";
      // 原生滑条/单选框只保留自己的方向/翻页键；空格已在上方统一处理，数字吸附/Tab/音量等全局键照常工作。
      if (nonTextInput && /^(Arrow|Page|Home|End)/.test(event.key)) return;

      if (is("tabCompose")) { event.preventDefault(); d.setActiveTab("edit"); return; }
      if (is("tabDesign")) { event.preventDefault(); d.setActiveTab("design"); return; }
      if (is("tabTiming")) { event.preventDefault(); d.setActiveTab("timing"); return; }
      if (is("tabSetup")) { event.preventDefault(); d.setRailOpen(!d.railOpen); return; }
      if (is("zenMode")) { event.preventDefault(); if (!event.repeat) d.setZenMode((z) => !z); return; }
      if (is("volumeUp") || is("volumeDown")) {
        event.preventDefault();
        const cur = media.getSnapshot().volume;
        media.setVolume(Math.max(0, Math.min(1, cur + (is("volumeUp") ? 0.05 : -0.05))));
        return;
      }
      if (is("scrollSpeedDown") || is("scrollSpeedUp")) {
        event.preventDefault();
        const step = event.shiftKey ? 5 : 1;
        d.setView((v) => ({ ...v, scrollSpeed: Math.max(MIN_SCROLL_SPEED, Math.min(MAX_SCROLL_SPEED, v.scrollSpeed + (is("scrollSpeedUp") ? step : -step))) }));
        return;
      }
      if (is("zoomIn") || is("zoomOut")) {
        event.preventDefault();
        const delta = is("zoomIn") ? 0.1 : -0.1;
        d.patchSettings({ playfieldScale: Math.round(Math.max(0.5, Math.min(2.5, d.settings.playfieldScale + delta)) * 100) / 100 });
        return;
      }
      if (is("prevBookmark") || is("nextBookmark")) {
        event.preventDefault();
        const at = bookmarkInDirection(d.bookmarks, d.getCurrentTime(), is("prevBookmark") ? "previous" : "next");
        if (at !== null) d.seekTo(at, "smooth");
        return;
      }
      if (is("addBookmark")) { event.preventDefault(); d.addBookmark(d.getCurrentTime()); return; }
      if (is("snapFree")) {
        event.preventDefault();
        if (!event.repeat) d.setView((v) => ({ ...v, snapFree: !v.snapFree }));
        return;
      }
      const direct = snapDivisorForCode(event.code, binds);
      if (direct !== null) {
        event.preventDefault();
        d.setView((v) => ({ ...v, snapDivisor: direct, snapGrid: true }));
        return;
      }
      if (is("snapNext") || is("snapPrevious")) {
        event.preventDefault();
        const custom = d.settings.customSnapDivisors;
        const preset = presetDivisors(d.settings.snapPreset, custom).length ? d.settings.snapPreset : "common";
        const step: 1 | -1 = is("snapNext") ? 1 : -1;
        d.setView((v) => ({ ...v, snapDivisor: stepDivisor(presetDivisors(preset, custom), v.snapDivisor, step), snapGrid: true }));
        return;
      }
      if (is("snapPreset")) {
        event.preventDefault();
        if (event.repeat) return;
        const custom = d.settings.customSnapDivisors;
        const preset = nextSnapPreset(d.settings.snapPreset, custom);
        d.updateSettings({ snapPreset: preset });
        d.setView((v) => ({ ...v, snapDivisor: closestDivisor(presetDivisors(preset, custom), v.snapDivisor), snapGrid: true }));
        return;
      }
      if (is("slowMo")) {
        if (event.repeat) return;
        event.preventDefault();
        const live = media.getSnapshot();
        if (d.slowPrevRateRef.current === null) d.slowPrevRateRef.current = typeof live.playbackRate === "number" ? live.playbackRate : 1;
        media.setPlaybackRate(0.25);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
