/** 标准备份：把本机 Ciel 数据（设置、项目、预设、版本、歌单……）打成 ZIP，或从 ZIP 恢复。 */
import { collectBackupEntries, restoreStorageEntries } from "../app/projectRepository";
const MANIFEST = "ciel-backup.json";
import { isCielStorageKey } from "../app/storageKeys";

type BackupManifest = { app: string; version: 1; exportedAt: number; data: Record<string, string> };

function collectLocalData(): Record<string, string> {
  const data: Record<string, string> = {};
  for (const { key, value } of collectBackupEntries()) data[key] = value;
  return data;
}

/** 生成备份 ZIP 的 Blob。 */
export async function buildBackupBlob(): Promise<Blob> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const manifest: BackupManifest = { app: "Ciel", version: 1, exportedAt: Date.now(), data: collectLocalData() };
  zip.file(MANIFEST, JSON.stringify(manifest));
  return zip.generateAsync({ type: "blob" });
}

/** 下载备份文件。 */
export async function exportBackup(): Promise<void> {
  const blob = await buildBackupBlob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  const d = new Date();
  const stamp = d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
  link.href = url;
  link.download = "ciel-backup-" + stamp + ".zip";
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
}

/** 读取备份 ZIP，把其中所有 ciel.* 数据写回本机；调用方负责之后刷新页面。返回恢复的条目数。 */
export async function restoreBackup(file: File): Promise<number> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const entry = zip.file(MANIFEST);
  if (!entry) throw new Error("missing " + MANIFEST);
  const manifest = JSON.parse(await entry.async("string")) as Partial<BackupManifest>;
  if (!manifest || manifest.app !== "Ciel" || manifest.version !== 1 || !manifest.data || typeof manifest.data !== "object") throw new Error("unsupported backup");
  const entries = Object.entries(manifest.data).filter(([key, value]) => isCielStorageKey(key) && typeof value === "string") as [string, string][];
  // 完整还原：本机不在备份里的 Ciel 键也要清掉，否则旧项目/旧设置会残留（A14）。
  const incoming = new Set(entries.map(([key]) => key));
  const stale = collectBackupEntries().map(({ key }) => key).filter((key) => !incoming.has(key));
  // 仓储统一负责写入/删除的原子提交、失败回滚与回读校验：任何一项不一致都恢复旧值。
  return await restoreStorageEntries(entries, stale);
}
