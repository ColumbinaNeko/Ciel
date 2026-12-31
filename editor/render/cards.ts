import type { Ctx2D, DrawableImage } from "../features/canvasDraw";
import { FONT_STACK } from "../lib/fontStack";

export type CardInfo = {
  title: string; artist: string; difficulty: string; sub: string; credit: string;
};

const clamp = (x: number) => Math.max(0, Math.min(1, x));
function smooth(x: number) {
  const p = clamp(x);
  return p * p * (3 - 2 * p);
}

// Use a 1080p design grid. Measure just once, even for very long metadata.
export function fit(ctx: Ctx2D, text: string, weight: number, size: number, min: number, width: number) {
  const font = (px: number) => weight + " " + px + "px " + FONT_STACK;
  ctx.font = font(size);
  const scale = Math.min(1, width / Math.max(1, ctx.measureText(text).width));
  ctx.font = font(Math.max(min, size * scale));
  if (ctx.measureText(text).width > width) {
    const chars = Array.from(text);
    let lo = 0, hi = chars.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (ctx.measureText(chars.slice(0, mid).join("") + "…").width <= width) lo = mid;
      else hi = mid;
    }
    text = chars.slice(0, lo).join("").trimEnd() + "…";
  }
  return { text, font: ctx.font };
}

export function createCardRenderer(
  ctx: Ctx2D, width: number, height: number, backdrop: DrawableImage | null,
  info: CardInfo, accent: string, keys: number,
) {
  ctx.save();
  const title = info.title || info.difficulty;
  const artist = fit(ctx, info.artist, 600, 38, 26, 1150);
  const main = fit(ctx, title, 750, 98, 50, 1470);
  const diff = fit(ctx, info.title ? info.difficulty : "", 600, 47, 29, 1360);
  const stats = fit(ctx, info.sub, 500, 32, 24, 1300);
  const credit = fit(ctx, info.credit || info.artist, 500, 36, 24, 1420);
  const closing = fit(ctx, info.difficulty || title, 700, 65, 36, 1540);
  ctx.restore();
  const tint = "rgb(" + accent + ")";
  const lanes = Math.max(1, Math.min(18, keys));

  function line(row: ReturnType<typeof fit>, y: number, phase: number, color: string) {
    if (!row.text || phase <= 0) return;
    ctx.save();
    ctx.font = row.font;
    ctx.fillStyle = color;
    ctx.globalAlpha *= smooth(phase);
    ctx.shadowColor = "rgba(0,0,0,.48)";
    ctx.shadowBlur = height / 120;
    ctx.fillText(row.text, 0, y + 24 * (1 - clamp(phase)) ** 3);
    ctx.restore();
  }

  // One moving bar per lane. The mark settles before the text starts to leave.
  function mark(t: number, y: number, centered: boolean) {
    ctx.save();
    ctx.fillStyle = tint;
    const step = 14;
    for (let i = 0; i < lanes; i++) {
      const h = (i % 2 ? 35 : 21) * smooth((t - i * 0.16 / lanes) / 0.42);
      if (h > 0) ctx.fillRect((i - (centered ? lanes / 2 : 0)) * step, y - h, 8, h);
    }
    const start = lanes * step + 17;
    if (!centered) ctx.fillRect(start, y - 3, 166 * smooth((t - 0.12) / 0.55), 3);
    ctx.restore();
  }

  // Draw the playfield beneath the dissolve only. Negative chart times reveal
  // approaching notes without moving the audio or reusing frame zero.
  return (outro: boolean, ms: number, duration: number, drawField: () => void) => {
    const remaining = duration - ms;
    const runway = Math.min(380, duration * 0.15);
    const mix = outro ? smooth(ms / Math.min(450, duration * 0.28))
      : smooth((remaining - runway) / Math.min(500, duration * 0.23));
    if (mix < 1) drawField();
    if (mix <= 0) return;
    ctx.save();
    ctx.globalAlpha = mix;
    const zoom = 1 + 0.042 * (outro ? ms / duration : remaining / duration);
    if (backdrop) ctx.drawImage(backdrop, width * (1 - zoom) / 2, height * (1 - zoom) / 2, width * zoom, height * zoom);
    else {
      ctx.fillStyle = "#101421";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.scale(width / 1920, height / 1080);
    ctx.textBaseline = "alphabetic";
    if (outro) {
      ctx.fillStyle = "rgba(7,10,20,.38)";
      ctx.fillRect(0, 0, 1920, 1080);
      ctx.translate(960, 540);
      ctx.textAlign = "center";
      const t = ms / Math.min(740, duration * 0.47);
      mark(t, -72, true);
      line(closing, 20, (t - 0.13) / 0.65, "#fff");
      line(credit, 92, (t - 0.35) / 0.65, "#e2e8fa");
      ctx.globalAlpha = smooth(1 - remaining / Math.min(560, duration * 0.3));
      ctx.fillStyle = "#060810";
      ctx.fillRect(-960, -540, 1920, 1080);
    } else {
      const t = ms / Math.min(810, duration * 0.48);
      const leave = 1 - smooth((remaining - runway) / Math.min(600, duration * 0.26));
      ctx.translate(146, 540 - 24 * leave);
      ctx.textAlign = "left";
      ctx.globalAlpha *= 1 - leave;
      mark(t, -157, false);
      line(artist, -87, t / 0.55, "#dbe4ff");
      line(main, 27, (t - 0.06) / 0.6, "#ffffff");
      line(diff, 116, (t - 0.23) / 0.58, "#e6ebff");
      line(stats, 180, (t - 0.4) / 0.60, "#c4cce3");
    }
    ctx.restore();
  };
}
