/** 持久化位置信息与切换：桌面由 Rust 管理指针/迁移；Web 固定由浏览器 localStorage 托管。 */
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { flushDesktopStorage, isFileStorageEnabled, isWebStorageEnabled } from "./storage";

export type StorageLocationInfo = {
  root: string;
  defaultRoot: string;
  custom: boolean;
  locked: boolean;
};

const WEB_INFO: StorageLocationInfo = {
  root: "localStorage://ciel_data",
  defaultRoot: "localStorage://ciel_data",
  custom: false,
  locked: true,
};

export async function getStorageLocationInfo(): Promise<StorageLocationInfo> {
  if (isFileStorageEnabled()) return invoke<StorageLocationInfo>("ciel_store_location");
  if (isWebStorageEnabled()) return WEB_INFO;
  return { root: "localStorage", defaultRoot: "localStorage", custom: false, locked: true };
}

/** 选择放置 ciel_data 的上级文件夹（桌面原生对话框）。 */
export async function pickStorageBaseDir(title?: string): Promise<string | null> {
  try {
    const picked = await open({ directory: true, multiple: false, ...(title ? { title } : {}) });
    return typeof picked === "string" && picked.trim() !== "" ? picked : null;
  } catch {
    return null;
  }
}

/** 迁到 <baseDir>/ciel_data；baseDir=null 回到 exe 旁默认位置。先 flush 当前数据再迁移。 */
export async function relocateStorage(baseDir: string | null): Promise<{ ok: boolean; info?: StorageLocationInfo; error?: string }> {
  if (!isFileStorageEnabled()) return { ok: false, error: "desktop-only" };
  const flushed = await flushDesktopStorage();
  if (!flushed) return { ok: false, error: "flush-failed" };
  try {
    const info = await invoke<StorageLocationInfo>("ciel_store_relocate", { baseDir });
    return { ok: true, info };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: message.includes("target-exists") ? "target-exists" : message };
  }
}
