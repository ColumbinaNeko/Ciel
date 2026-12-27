/** 桌面端窗口操作；纯 Web 下为空操作。 */
import { isDesktop } from "./capabilities";

/**
 * 真正销毁当前窗口（不再触发 close-requested；调用方负责先完成保存确认）。
 * 返回是否成功发起销毁：失败时由调用方退回编辑器/曲库，不让窗口悄悄卡住。
 */
export async function destroyDesktopWindow(): Promise<boolean> {
  if (!isDesktop()) return false;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().destroy();
    return true;
  } catch (error) {
    console.warn("[ciel] window destroy", error);
    return false;
  }
}
