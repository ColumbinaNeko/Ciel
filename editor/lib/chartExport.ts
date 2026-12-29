import { chartVideo } from "./chartVideo";
/** 编辑器文件菜单的导出逻辑（纯文件层，不依赖 React）：.osu 文本 → .osz / .sm / .qua / .mc 并触发下载。 */
import { parseOsuChart, chartToSmSet, chartToQua, chartToMalody } from "../../shared/convert";

export type ChartExportKind = "osz" | "sm" | "qua" | "mc";

export function downloadBlobFile(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = filename;
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export function safeFileStem(s: string): string {
  return (s || "chart").replace(/[\\/:*?"<>|]+/g, "_");
}

/** 抛错交给调用方决定怎么提示；不做 UI。 */
export type ChartExportAssets = {
  audioUrl?: string | null;
  bgUrl?: string | null;
  videoUrl?: string | null;
  videoName?: string | null;
  /** 音符 sampleFile 引用的自定义音效样本：文件名 → 可取到的 URL。 */
  sampleUrls?: Record<string, string> | null;
};

/** 取引用的媒体文件原始字节；失败返回 null（仅跳过该资源，不阻断导出）。 */
async function fetchBlob(url: string | null | undefined): Promise<Blob | null> {
  if (!url || !url.trim()) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.blob();
  } catch { return null; }
}

export async function exportChartText(kind: ChartExportKind, text: string, fallbackTitle: string, diffName: string, assets: ChartExportAssets = {}): Promise<string[]> {
  const chart = parseOsuChart(text);
  const stem = safeFileStem(chart.title || fallbackTitle);
  if (kind === "osz") {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    zip.file(safeFileStem(diffName || "diff") + ".osu", text);
    // 把谱面引用到且可取的音频、背景图一起打包，使 .osz 解压后能直接播放。
    const missing: string[] = [];
    const put = async (raw: string, url?: string | null) => {
      if (!raw) return;
      const path = raw.replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");
      if (path.includes(":") || path.split("/").some(p => !p || p === ".." || p === ".") || zip.file(path)) {
        missing.push(raw);
        return;
      }
      const blob = await fetchBlob(url);
      if (blob) zip.file(path, blob);
      else missing.push(raw);
    };
    await put(text.match(/^AudioFilename[ \t]*:([^\r\n]*)/mi)?.[1].trim() ?? "", assets.audioUrl);
    await put(text.match(/^\s*0\s*,\s*0\s*,\s*"([^"]+)"/m)?.[1] ?? "", assets.bgUrl);
    await put(chartVideo(text)?.name || assets.videoName || "", assets.videoUrl);
    for (const [name,url] of Object.entries(assets.sampleUrls ?? {})) await put(name, url);
    downloadBlobFile(stem + ".osz", await zip.generateAsync({ type: "blob" }));
    return missing;
  }
  const body = kind === "sm" ? chartToSmSet([chart]) : kind === "qua" ? chartToQua(chart) : chartToMalody(chart);
  downloadBlobFile(stem + "." + kind, new Blob([body], { type: "text/plain;charset=utf-8" }));
  return [];
}
