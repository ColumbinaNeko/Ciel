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
  if (import.meta.env.DEV) (await import("./devDiagnostics")).installDiagnostics();
  // 编译版：先把 AppData 里的持久化数据载入内存（首次会把旧的 localStorage 整份迁过来）；Web 版直接跳过。
  await initDesktopStorage();
  if (storageWarning()) window.alert(storageWarning());
  const { default: App } = await import("./App");
  ReactDOM.createRoot(document.getElementById("root")!).render(<React.StrictMode><App /><StartupReady /></React.StrictMode>);
}
void boot().catch(error => {
  console.error("[ciel] startup", error);
  const retry = document.getElementById("boot-retry");
  const issue = error instanceof Error && /^store-(pointer|unavailable|migration|format|backup):(.+)$/.exec(error.message);
  if (retry && issue) {
    const zh = navigator.language.startsWith("zh");
    const tip = issue[1] === "format"
      ? (zh ? "数据格式不兼容，请使用支持该格式的 Ciel 版本。" : "Open this data with a compatible version of Ciel.")
      : issue[1] === "backup"
      ? (zh ? "升级前备份失败，请检查磁盘空间和写入权限。" : "Backup failed. Check free space and write permissions.")
      : issue[1] === "pointer"
      ? (zh ? "无法读取存储位置配置，请检查文件或恢复备份。" : "Check the storage location file or restore its backup.")
      : issue[1] === "migration"
        ? (zh ? "旧版数据迁移失败，请检查权限和剩余空间。" : "Migration failed. Check permissions and disk space.")
        : (zh ? "数据目录不可用，请检查盘符、连接和权限。" : "Check the data drive, connection and permissions.");
    retry.textContent = [tip, issue[2], zh ? "点击重试" : "Click to retry"].join("\n");
    retry.style.whiteSpace = "pre-line";
    retry.style.overflowWrap = "anywhere";
  }
  retry?.removeAttribute("hidden");
  if (isDesktop()) void invoke("ciel_startup_ready").catch(console.warn);
});
