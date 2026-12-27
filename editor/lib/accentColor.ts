type Rgb = readonly [number, number, number];

const FALLBACK_ACCENT: Rgb = [124, 147, 232];
const FALLBACK_SOFT: Rgb = [157, 176, 240];

function clampChannel(value: number): number {
  if (value < 0) return 0;
  if (value > 255) return 255;
  return value;
}

/** Canvas drawing cannot resolve CSS variables, so read the inline custom property instead. */
function readChannels(property: string, fallback: Rgb): Rgb {
  if (typeof document === "undefined") return fallback;
  const inline = document.documentElement.style.getPropertyValue(property).trim();
  if (!inline) return fallback;
  const channels: number[] = [];
  for (const token of inline.split(/[\s,]+/)) {
    if (!token) continue;
    const value = Number(token);
    if (!Number.isFinite(value)) return fallback;
    channels.push(value);
    if (channels.length === 3) break;
  }
  if (channels.length !== 3) return fallback;
  return [clampChannel(channels[0]), clampChannel(channels[1]), clampChannel(channels[2])];
}

function rgba(rgb: Rgb, alpha: number): string {
  return "rgba(" + rgb[0] + "," + rgb[1] + "," + rgb[2] + "," + alpha + ")";
}

export function accentRgbCss(alpha = 1): string {
  return rgba(readChannels("--ce-accent-rgb", FALLBACK_ACCENT), alpha);
}

export function accentSoftRgbCss(alpha = 1): string {
  return rgba(readChannels("--ce-accent-soft-rgb", FALLBACK_SOFT), alpha);
}
