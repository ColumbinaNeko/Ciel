import { useState, useSyncExternalStore } from "react";
import { hasStorageConflict, reloadDesktopStorage, subscribeStorageChange } from "./storage";
import { translateApp, useAppLanguage } from "./i18n";
import { exportBackup } from "../shared/backup";

/** B10：桌面数据被另一个 Ciel 实例更新后的逃生条：导出当前内存数据 / 重新载入磁盘数据 / 放弃（本次保持只读）。
 *  只在外部变更冲突时出现；不存在永久锁死，导出走只读的内存存储。 */
export function StorageEscapeBanner() {
  const lang = useAppLanguage();
  const conflict = useSyncExternalStore(subscribeStorageChange, hasStorageConflict);
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  if (!conflict || dismissed) return null;
  const reload = async () => {
    if (busy) return;
    if (!window.confirm(translateApp(lang, "storage.conflict.reloadConfirm"))) return;
    setBusy(true);
    try {
      const ok = await reloadDesktopStorage();
      if (ok) { window.location.reload(); return; }
      setMessage(translateApp(lang, "storage.conflict.reloadFailed"));
    } finally { setBusy(false); }
  };
  const exportMemory = async () => {
    if (busy) return;
    setBusy(true);
    try { await exportBackup(); setMessage(translateApp(lang, "storage.conflict.exported")); }
    catch { setMessage(translateApp(lang, "storage.conflict.exportFailed")); }
    finally { setBusy(false); }
  };
  return (
    <div role="alertdialog" aria-modal="false" aria-label={translateApp(lang, "storage.conflict.title")}
      style={{ position: "fixed", left: "50%", bottom: 18, transform: "translateX(-50%)", zIndex: 2147483000, maxWidth: "min(780px, calc(100vw - 32px))", background: "#161c2a", color: "#e7edf7", border: "1px solid rgba(255,255,255,0.18)", borderRadius: 12, padding: "12px 16px", boxShadow: "0 12px 32px rgba(0,0,0,0.45)", display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", fontSize: 13, lineHeight: 1.5 }}>
      <div style={{ flex: "1 1 280px" }}>
        <strong>{translateApp(lang, "storage.conflict.title")}</strong>
        <div>{translateApp(lang, "storage.conflict.body")}</div>
        {message ? <div role="status">{message}</div> : null}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" disabled={busy} onClick={() => void exportMemory()}>{translateApp(lang, "storage.conflict.export")}</button>
        <button type="button" disabled={busy} onClick={() => void reload()}>{translateApp(lang, "storage.conflict.reload")}</button>
        <button type="button" disabled={busy} onClick={() => setDismissed(true)}>{translateApp(lang, "storage.conflict.dismiss")}</button>
      </div>
    </div>
  );
}
