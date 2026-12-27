/** 桌面端上次选择的曲库根目录：重启后继续用同一个目录，不再退回进程工作目录下的 debug/Songs。 */
import { STORAGE_KEYS, readStorage, removeStorage, writeStorage } from "./storage";

export function loadSavedLibraryRoot(): string | null {
  const value = readStorage(STORAGE_KEYS.libraryRoot)?.trim() ?? "";
  return value === "" ? null : value;
}

/** 记住用户选的曲库目录；写入失败返回 false，由调用方提示。 */
export function saveLibraryRoot(root: string): boolean {
  const value = root.trim();
  if (value === "") return false;
  return writeStorage(STORAGE_KEYS.libraryRoot, value);
}

export function clearSavedLibraryRoot(): void {
  removeStorage(STORAGE_KEYS.libraryRoot);
}
