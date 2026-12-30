import { chartVideo } from "./chartVideo";
/** 编辑器文件菜单的导出逻辑（纯文件层，不依赖 React）：.osu 文本 → .osz / .sm / .qua / .mc 并触发下载。 */
import { parseOsuChart, chartToSmSet, chartToQua, chartToMalody } from "../../shared/convert";
import { writeAssetName } from "../osuEdit";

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
  /** 背景图的原始文件名（设计页/项目保存的名字）；缺省时按图片类型给默认名。 */
  bgName?: string | null;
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

/** 非 osu 来源项目导出 .osz 时给背景图的文件名：优先合法原名，否则按图片类型取默认名；没有背景资源时返回 ""。 */
export function oszBackgroundName(assets: ChartExportAssets): string {
  const explicit = (assets.bgName ?? "").trim().replace(/\\/g, "/");
  if (explicit && !explicit.includes(":") && !explicit.split("/").some((part) => !part || part === ".." || part === ".")) return explicit;
  const mime = /^data:image\/(png|jpe?g|gif|webp|bmp)/i.exec(assets.bgUrl ?? "")?.[1]?.toLowerCase() ?? "";
  if (!mime && !(assets.bgUrl ?? "").trim()) return "";
  const ext = mime === "jpeg" || mime === "jpg" ? "jpg" : mime || "png";
  return "background." + ext;
}

export async function exportChartText(kind: ChartExportKind, text: string, fallbackTitle: string, diffName: string, assets: ChartExportAssets = {}): Promise<string[]> {
  const chart = parseOsuChart(text);
  const stem = safeFileStem(chart.title || fallbackTitle);
  if (kind === "osz") {
    const { default: JSZip } = await import("jszip");
    const zip = new JSZip();
    // A18：非 osu 来源（SM/Quaver/Malody 转出的文本）没有 [Events] 背景；导出时补上引用，让 zip 内容与 .osu 自洽、缺失也能报出来。
    const hasBackground = /^\s*0\s*,\s*0\s*,\s*"[^"]*"/m.test(text) || /^\s*0\s*,\s*Background\s*,\s*0\s*,/im.test(text);
    const bgName = oszBackgroundName(assets);
    const osuText = !hasBackground && bgName ? writeAssetName(text, "Events", bgName) : text;
    zip.file(safeFileStem(diffName || "diff") + ".osu", osuText);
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
    await put(osuText.match(/^\s*0\s*,\s*0\s*,\s*"([^"]+)"/m)?.[1] ?? osuText.match(/^\s*0\s*,\s*Background\s*,\s*0\s*,\s*"([^"]+)"/im)?.[1] ?? "", assets.bgUrl);
    await put(chartVideo(text)?.name || assets.videoName || "", assets.videoUrl);
    for (const [name,url] of Object.entries(assets.sampleUrls ?? {})) await put(name, url);
    downloadBlobFile(stem + ".osz", await zip.generateAsync({ type: "blob" }));
    return missing;
  }
  const body = kind === "sm" ? chartToSmSet([chart]) : kind === "qua" ? chartToQua(chart) : chartToMalody(chart);
  downloadBlobFile(stem + "." + kind, new Blob([body], { type: "text/plain;charset=utf-8" }));
  return [];
}
