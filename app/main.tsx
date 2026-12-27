import { invoke, isTauri as isDesktop } from "@tauri-apps/api/core";
import React from "react";
import ReactDOM from "react-dom/client";
import { initDesktopStorage, storageWarning } from "./storage";

// 屏蔽 WebView2 / 浏览器原生右键菜单（返回、刷新、另存为、打印…）；
// 应用内的自定义右键菜单仍由各自的 onContextMenu 处理，不受影响。
window.addEventListener("contextmenu", (event) => event.preventDefault(), { capture: true });

function StartupReady() {
  React.useEffect(() => {
    if (!isDesktop()) return;
    // Hidden WebViews can suspend animation frames until their first show.
    let cancelled = false;
    const frames = new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const timeout = new Promise<void>(resolve => setTimeout(resolve, 250));
    void Promise.race([frames, timeout]).then(() => {
      if (!cancelled) return invoke("ciel_startup_ready");
    }).catch(error => console.warn("[ciel] reveal", error));
    return () => { cancelled = true; };
  }, []);
  return null;
}

async function boot() {
  // 编译版：先把 AppData 里的持久化数据载入内存（首次会把旧的 localStorage 整份迁过来）；Web 版直接跳过。
  await initDesktopStorage();
  if (storageWarning()) window.alert(storageWarning());
  const { default: App } = await import("./App");
  ReactDOM.createRoot(document.getElementById("root")!).render(<React.StrictMode><App /><StartupReady /></React.StrictMode>);
}
void boot().catch(error => {
  console.error("[ciel] startup", error);
  document.getElementById("boot-retry")?.removeAttribute("hidden");
  if (isDesktop()) void invoke("ciel_startup_ready").catch(console.warn);
});
