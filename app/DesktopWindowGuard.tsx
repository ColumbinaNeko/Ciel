/** 桌面壳窗口守卫：标题栏/三键已交给 tauri-plugin-frame 注入；这里只保留
 *  关窗拦截（编辑器有未保存修改时弹确认）与全屏状态（全屏隐藏注入栏、让出顶部 32px）。 */
import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isDesktop } from "./capabilities";
import { isEditorDirty } from "../editor/lib/dirtyGuard";
import { flushStorage } from "./storage";

export function DesktopWindowGuard() {
  const desktop = isDesktop();
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    if (!desktop) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const win = getCurrentWindow();
    const sync = () => { void win.isFullscreen().then((value) => { if (!disposed) setFullscreen(value); }).catch(() => {}); };
    sync();
    void win.onResized(sync).then((un) => { unlisten = un; }).catch(() => {});
    let unclose: (() => void) | undefined;
    void win.onCloseRequested((event) => {
      // Always hold the close until pending desktop storage writes have been flushed.
      event.preventDefault();
      if (isEditorDirty()) {
        window.dispatchEvent(new CustomEvent("ciel:editor-exit-request", { detail: { closeWindow: true } }));
        return;
      }
      void (async () => {
        const flushed = await flushStorage().catch(() => false);
        if (!flushed) {
          const message = navigator.language.startsWith("zh")
            ? "存储还没有写入成功。仍要关闭吗？最近的更改可能会丢失。"
            : "Storage could not be saved yet. Close anyway? Recent changes may be lost.";
          if (!window.confirm(message)) return;
        }
        await win.destroy().catch(() => {});
      })();
    }).then((un) => { unclose = un; }).catch(() => {});
    return () => { disposed = true; unlisten?.(); unclose?.(); };
  }, [desktop]);
  // 窗口化/最大化时框架注入的 32px 标题栏占顶部；全屏（F11 或设置里切全屏）隐藏注入栏并把顶部让回来。
  useEffect(() => {
    const active = desktop && !fullscreen;
    document.documentElement.classList.toggle("desktop-titlebar", active);
    return () => document.documentElement.classList.remove("desktop-titlebar");
  }, [desktop, fullscreen]);
  if (!desktop || fullscreen) return null;
  // 只是玻璃底 + CIEL 字样的视觉条（不接收鼠标：拖拽和三个按钮都由 tauri-plugin-frame 注入的 [data-tauri-frame-tb] 负责）。
  return (
    <div className="ciel-titlebar">
      <img className="ciel-titlebar-icon" src="/ciel.png" alt="" draggable={false} />
      <span className="ciel-titlebar-title">CIEL</span>
      <span className="ciel-titlebar-space" />
    </div>
  );
}
