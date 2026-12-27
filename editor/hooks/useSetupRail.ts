/** 右侧 setup rail 的展开状态：模块级状态配 useSyncExternalStore 订阅，localStorage 键为 ciel.editor.setupRailOpen（默认收起，"1" 表示展开）。 */
import { useSyncExternalStore } from "react";
import { STORAGE_KEYS, readStorage, writeStorage } from "../../app/storage";

const listeners = new Set<() => void>();

function readInitial(): boolean {
  try {
    // 没有保存过选择时默认收起；用户展开后记住 "1"。
    return readStorage(STORAGE_KEYS.setupRailOpen) === "1";
  } catch { /* ignore */ }
  return false;
}

let railOpen = readInitial();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function getSnapshot(): boolean {
  return railOpen;
}

export function useSetupRailOpen() {
  const open = useSyncExternalStore(subscribe, getSnapshot, () => false);
  const setOpen = (next: boolean): void => {
    if (railOpen === next) return;
    railOpen = next;
    writeStorage(STORAGE_KEYS.setupRailOpen, next ? "1" : "0");
    for (const listener of [...listeners]) listener();
  };
  return [open, setOpen] as const;
}