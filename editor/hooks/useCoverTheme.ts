import { useEffect, useState, type CSSProperties } from "react";

// Ignore shadows, paper whites and transparent padding. Keep the sampled tint
// light enough for dark icons and mute it before applying it to controls.
function sampleAccent(image: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 24;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.drawImage(image, 0, 0, 24, 24);
  const { data } = ctx.getImageData(0, 0, 24, 24);
  const sum = [0, 0, 0];
  let weight = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const high = Math.max(r, g, b), low = Math.min(r, g, b);
    if (data[i + 3] < 160 || high < 48 || low > 220 || high - low < 22) continue;
    weight += high - low;
    for (let c = 0; c < 3; c++) sum[c] += data[i + c] - low;
  }
  const min = Math.min(...sum), range = Math.max(...sum) - min;
  if (weight < 1200 || range < weight * .18) return;
  return sum.map(v => Math.round(132 + 94 * (v - min) / range)).join(" ");
}

type Cover = { url: string; previous?: string; accent?: string };

export function useCoverTheme(url: string, automatic: boolean, performanceMode: boolean) {
  const [cover, setCover] = useState<Cover>({ url: "" });
  useEffect(() => {
    if (!url) { setCover({ url: "" }); return; }
    const image = new Image();
    image.onload = () => {
      let accent: string | undefined;
      // A cross-origin image may be displayed even if canvas reads are blocked.
      if (automatic) {
        try { accent = sampleAccent(image); } catch { /* use the configured fallback */ }
      }
      const animate = !performanceMode && !matchMedia("(prefers-reduced-motion: reduce)").matches;
      setCover(old => ({ url, accent, previous: animate && old.url !== url ? old.url : undefined }));
    };
    image.onerror = () => setCover({ url: "" });
    image.src = url;
    return () => { image.onload = image.onerror = null; image.removeAttribute("src"); };
  }, [url, automatic, performanceMode]);
  useEffect(() => {
    if (!cover.previous) return;
    const timeout = window.setTimeout(() => setCover(old => ({ ...old, previous: undefined })), 420);
    return () => window.clearTimeout(timeout);
  }, [cover]);
  const style = automatic && cover.accent ? {
    "--ce-accent-rgb": cover.accent,
    "--ce-accent": "rgb(" + cover.accent + ")",
  } as CSSProperties : undefined;
  return { cover, style };
}
