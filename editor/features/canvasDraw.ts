import { HITSOUND_WHISTLE, HITSOUND_FINISH, HITSOUND_CLAP, type ManiaNote } from "../types/index";
import { FONT_STACK as CANVAS_FONT_STACK } from "../lib/fontStack";

/** 编辑器画布与 worker 里的 OffscreenCanvas 2D 上下文都满足的公共接口。 */
export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** 浏览器与 worker 都能作为 2D 图片来源的对象。 */
export type DrawableImage = HTMLImageElement | ImageBitmap | OffscreenCanvas;

/*
 * 音符区的绘制原语：皮肤素材（音符、长条、判定键、舞台边框）、击打音字母
 * 以及选框用的矩形计算。这里不保存任何编辑器状态，全部由调用方传入。
 */

/** 未用皮肤时，一个音符的基准高度（编辑器像素，乘音符高度设置前）。 */
export const NOTE_HEIGHT = 16;

/** 击打音位 -> 画在音符上的字母。 */
const ADDITION_MARKS: readonly (readonly [number, string])[] = [
  [HITSOUND_WHISTLE, "W"],
  [HITSOUND_FINISH, "F"],
  [HITSOUND_CLAP, "C"],
];

/** 从任意对象里摘出与击打音相关的字段，复用到新音符上。 */
export function hitsoundOf(n: {
  hitSound?: number;
  sampleSet?: number;
  additionSet?: number;
  sampleIndex?: number;
  sampleVolume?: number;
  sampleFile?: string;
}): Partial<ManiaNote> {
  return {
    hitSound: n.hitSound,
    sampleSet: n.sampleSet,
    additionSet: n.additionSet,
    sampleIndex: n.sampleIndex,
    sampleVolume: n.sampleVolume,
    sampleFile: n.sampleFile,
  };
}

/** 把击打音位组合成字母串（W、F、C 的组合）。没有附加音时为空串。 */
export function hitsoundLabel(hitSound: number | undefined): string {
  if (!hitSound) return "";
  let text = "";
  for (const [flag, letter] of ADDITION_MARKS) {
    if ((hitSound & flag) !== 0) text += letter;
  }
  return text;
}

/** 在音符中心画击打音字母：白字、深色描边，保证任何底色上都可读。 */
export function drawHitsoundLetters(
  ctx: Ctx2D,
  hitSound: number | undefined,
  cx: number,
  cy: number,
) {
  const text = hitsoundLabel(hitSound);
  if (!text) return;
  ctx.save();
  ctx.font = "700 8px " + CANVAS_FONT_STACK;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(0,0,0,0.6)";
  ctx.strokeText(text, cx, cy);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, cx, cy);
  ctx.restore();
}

/** 矩形（左上角 + 宽高），用于选框和音符外框。 */
export type CanvasRect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

/** 一张可以画到舞台上的皮肤图块。 */
export type StagePieceRender = {
  img: HTMLImageElement;
  scale: number;
  frames?: HTMLImageElement[];
  fps?: number;
};

/**
 * 皮肤常用 1×1 的小图当作“关闭此元素”的开关；把这种图拉满轨道会画出一条
 * 作者本不想显示的色带，所以宽高都不超过 2px 的素材一律视为不可用。
 */
export function usableStagePiece(
  piece: StagePieceRender | null | undefined,
): StagePieceRender | null {
  if (!piece) return null;
  return piece.img.width > 2 && piece.img.height > 2 ? piece : null;
}

/** 选当前帧：动图按 fps 循环，帧还没加载好就退回首帧素材。 */
export function stageFrame(piece: StagePieceRender | null | undefined, timeMs: number) {
  const loop = piece?.frames;
  if (!piece || !loop || loop.length === 0) return usableStagePiece(piece);
  const fps = piece.fps ?? 60;
  const index = Math.floor((Math.max(0, timeMs) * fps) / 1000) % loop.length;
  const frame = loop[index];
  if (frame?.naturalWidth) return { img: frame, scale: piece.scale };
  return usableStagePiece(piece);
}

/** 皮肤舞台的四个图块：左右边栏、底部遮罩、判定线提示。 */
export type StageRender = {
  left: StagePieceRender | null;
  right: StagePieceRender | null;
  bottom: StagePieceRender | null;
  hint: StagePieceRender | null;
};

/** osu! 长条身体纹理铺过的固定高度（皮肤单位）：LegacyBodyPiece 用 32800 / DrawHeight 缩放。 */
const LEGACY_BODY_STRIP = 32800;
/** skin.ini 里默认的 ColumnSize=30，乘 480→768 的 1.6 换算后是 48 单位。 */
const DEFAULT_COLUMN_UNITS = 48;
/** 一列皮肤素材的渲染缓存：列背景、贴图开关与各类精灵图。 */
export type ColumnRender = {
  background: string;
  bodyStretch: boolean;
  columnWidth: number;
  noteHeightScale: number;
  note: HTMLImageElement | null;
  head: HTMLImageElement | null;
  body: HTMLImageElement | null;
  tail: HTMLImageElement | null;
  key: HTMLImageElement | null;
  keyDown: HTMLImageElement | null;
};

/** 单列宽度（osu! 皮肤单位）；声明为 0 或缺失时按默认 48 处理。 */
export function columnUnits(col: ColumnRender | undefined): number {
  const declared = col?.columnWidth ?? 0;
  return declared > 0 ? declared : DEFAULT_COLUMN_UNITS;
}

/**
 * 每 osu! 单位对应多少编辑器像素：一个轨道代表皮肤的一列，
 * 因此全舞台共用一个系数，边框和音符才保持同一比例。
 */
export function skinUnit(laneWidth: number, col: ColumnRender | undefined): number {
  return laneWidth / columnUnits(col);
}

/** 两点围出的归一化矩形（左上角、正宽高）。 */
export function normalizeRect(x1: number, y1: number, x2: number, y2: number): CanvasRect {
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  };
}

/** 两个矩形是否相交（边界相接也算）。 */
export function rectIntersects(a: CanvasRect, b: CanvasRect): boolean {
  const separatedX = a.x > b.x + b.w || a.x + a.w < b.x;
  const separatedY = a.y > b.y + b.h || a.y + a.h < b.y;
  return !separatedX && !separatedY;
}

/** 在路径里追加一个圆角矩形；半径自动限制在宽高一半以内。 */
export function roundRect(
  ctx: Ctx2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, Math.abs(h) / 2);
  const right = x + w;
  const bottom = y + h;
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(right, y, right, bottom, radius);
  ctx.arcTo(right, bottom, x, bottom, radius);
  ctx.arcTo(x, bottom, x, y, radius);
  ctx.arcTo(x, y, right, y, radius);
  ctx.closePath();
}

/**
 * 画长条身体，填充从尾端到头的区间（top..top+span）。
 *
 * 这里要服从 osu! LegacyBodyPiece 的奇特规则：身体纹理并不按长条实际长度拉伸，
 * 而是先按 max(1, 32800 / DrawHeight) 做纵向缩放，也就是整张纹理始终铺在一个
 * 32800 单位高的固定区间里，锚在尾端，只露出与长条重叠的那一段。
 * 所以 104×32767、148×20000 这类素材大约是一像素对一单位，逐像素展开。
 * 其纵向比例与列宽决定的横向比例互相独立：148 宽的身体放进 108 单位列会横向压到 73%，
 * 纵向却仍按 164% 放大——这才能保留高图两端收尖的造型。
 *
 * 换算到编辑器像素，固定区间高为 32800 * width / columnWidth。
 * bodyStretch（NoteBodyStyle: 0）表示不用这套规则，直接撑满整条。
 */
export function drawHoldBody(
  ctx: Ctx2D,
  img: DrawableImage,
  stretch: boolean,
  x: number,
  top: number,
  width: number,
  span: number,
  columnWidth: number,
) {
  if (img.width <= 0 || img.height <= 0 || span <= 0 || width <= 0) return;
  if (stretch) {
    ctx.drawImage(img, x, top, width, span);
    return;
  }
  const strip = (LEGACY_BODY_STRIP * width) / columnWidth;
  if (strip <= 0) return;

  if (strip >= span) {
    // 绝大多数情况：固定区间高达成百上千像素，只取纹理顶部的一小段。
    // 源矩形高度至少取一整行，避免极短长条露出亚像素行时各浏览器采样不一致。
    const rows = Math.min(img.height, Math.max(1, (span / strip) * img.height));
    ctx.drawImage(img, 0, 0, img.width, rows, x, top, width, span);
    return;
  }

  // 列宽大到固定区间比长条还短时，osu! 以 Repeat 方式平铺，这里同样裁剪后重复画。
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, top, width, span);
  ctx.clip();
  const end = top + span;
  for (let edge = top; edge < end; edge += strip) {
    const rowStart = Math.floor(edge);
    // 每一块都对齐到整像素并衔接上下边界，避免分数坐标间出现发丝缝。
    ctx.drawImage(img, x, rowStart, width, Math.ceil(edge + strip) - rowStart);
  }
  ctx.restore();
}

/** 把一张精灵图按轨道宽等比缩放后绘制；flip 时上下镜像。 */
export function drawSprite(
  ctx: Ctx2D,
  img: DrawableImage,
  x: number,
  bottomY: number,
  laneWidth: number,
  flip = false,
  heightScale = 1,
) {
  const height =
    img.width > 0 ? img.height * (laneWidth / img.width) * heightScale : NOTE_HEIGHT;
  if (!flip) {
    ctx.drawImage(img, x, bottomY - height, laneWidth, height);
    return;
  }
  ctx.save();
  ctx.translate(0, bottomY + height);
  ctx.scale(1, -1);
  ctx.drawImage(img, x, 0, laneWidth, height);
  ctx.restore();
}

/**
 * 长条结尾的编辑器把手：横跨轨道的一条圆角短杠，带黑色外描边，
 * 再深的皮肤或看不见的尾巴上也能认出来。只在编辑器里画。
 */
export function drawTailHandle(
  ctx: Ctx2D,
  x: number,
  yEnd: number,
  laneWidth: number,
  active: boolean,
) {
  const width = Math.max(10, laneWidth - 14);
  const height = 4;
  const left = x + (laneWidth - width) / 2;
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.65)";
  roundRect(ctx, left - 1.5, yEnd - height / 2 - 1.5, width + 3, height + 3, 3.5);
  ctx.fill();
  ctx.fillStyle = active ? "rgba(255,214,102,1)" : "rgba(255,255,255,0.92)";
  roundRect(ctx, left, yEnd - height / 2, width, height, 2);
  ctx.fill();
  ctx.restore();
}

/** 正在拉伸长条时，在其末端旁边显示的结束时间。 */
export function drawTailTimeLabel(
  ctx: Ctx2D,
  x: number,
  yEnd: number,
  text: string,
) {
  ctx.save();
  ctx.font = "600 11px " + CANVAS_FONT_STACK;
  ctx.textBaseline = "middle";
  const width = ctx.measureText(text).width + 12;
  ctx.fillStyle = "rgba(10,12,18,0.88)";
  roundRect(ctx, x, yEnd - 9, width, 18, 5);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,214,102,0.55)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "rgba(255,231,163,1)";
  ctx.fillText(text, x + 6, yEnd + 0.5);
  ctx.restore();
}

type OpaqueBounds = { left: number; top: number; right: number; bottom: number };
const boundsCache = new WeakMap<object, OpaqueBounds>();

/**
 * 图片中非透明内容的最小包围盒。判定键素材经常带大量透明留白（尤其是箭头、环形），
 * 用可见像素而不是整图边界来缩放和对齐。
 */
export function opaqueBounds(img: DrawableImage): OpaqueBounds {
  const hit = boundsCache.get(img);
  if (hit) return hit;
  const whole: OpaqueBounds = { left: 0, top: 0, right: img.width, bottom: img.height };
  let measured: OpaqueBounds | null = null;
  try {
    // 编辑器用 DOM 画布，worker 里没有 document，改用 OffscreenCanvas 作探针。
    let brush: Ctx2D | null = null;
    if (typeof document !== "undefined") {
      const probe = document.createElement("canvas");
      probe.width = img.width;
      probe.height = img.height;
      brush = probe.getContext("2d", { willReadFrequently: true });
    } else if (typeof OffscreenCanvas !== "undefined") {
      const probe = new OffscreenCanvas(img.width, img.height);
      brush = probe.getContext("2d", { willReadFrequently: true });
    }
    if (brush) {
      brush.drawImage(img, 0, 0);
      const pixels = brush.getImageData(0, 0, img.width, img.height).data;
      let minX = img.width;
      let maxX = -1;
      let minY = img.height;
      let maxY = -1;
      for (let y = 0; y < img.height; y++) {
        const rowStart = y * img.width * 4;
        for (let x = 0; x < img.width; x++) {
          if (pixels[rowStart + x * 4 + 3] > 8) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX >= 0) {
        measured = { left: minX, top: minY, right: maxX + 1, bottom: maxY + 1 };
      }
    }
  } catch {
    // 画布被污染或不可用时退回整张图的边界
  }
  const result = measured ?? whole;
  boundsCache.set(img, result);
  return result;
}

/**
 * 画一个判定键。
 * - 普通/扁平按键：保持原图宽高比，以不透明内容的底边贴住判定线。
 * - 如果传入 noteBox，且不透明内容明显比音符盒高（箭头、环形等音符形判定键），
 *   就把不透明区域缩放进音符盒并居中，等价于 osu! 里高椭圆环被压成音符大小的圆环。
 * - up 时整体沿判定线上下翻转。
 */
export function drawReceptor(
  ctx: Ctx2D,
  img: DrawableImage,
  x: number,
  lineY: number,
  laneWidth: number,
  up = false,
  noteBox?: { w: number; h: number } | null,
) {
  if (img.width <= 0 || img.height <= 0) return;
  const pixelsPerSource = laneWidth / img.width;
  const box = opaqueBounds(img);
  const sourceW = box.right - box.left;
  const sourceH = box.bottom - box.top;
  const shownHeight = sourceH * pixelsPerSource;

  if (noteBox && noteBox.h > 0 && shownHeight > noteBox.h * 1.15) {
    const centerX = x + laneWidth / 2;
    const centerY = up ? lineY + noteBox.h / 2 : lineY - noteBox.h / 2;
    const destX = centerX - noteBox.w / 2;
    if (!up) {
      ctx.drawImage(img, box.left, box.top, sourceW, sourceH, destX, centerY - noteBox.h / 2, noteBox.w, noteBox.h);
      return;
    }
    ctx.save();
    ctx.translate(0, lineY * 2);
    ctx.scale(1, -1);
    ctx.drawImage(img, box.left, box.top, sourceW, sourceH, destX, lineY * 2 - (centerY + noteBox.h / 2), noteBox.w, noteBox.h);
    ctx.restore();
    return;
  }

  const drewHeight = img.height * pixelsPerSource;
  const drewTop = lineY - box.bottom * pixelsPerSource;
  if (!up) {
    ctx.drawImage(img, x, drewTop, laneWidth, drewHeight);
    return;
  }
  ctx.save();
  ctx.translate(0, lineY * 2);
  ctx.scale(1, -1);
  ctx.drawImage(img, x, drewTop, laneWidth, drewHeight);
  ctx.restore();
}

/** 轨道闪光的持续时间。 */
export const LANE_FLASH_MS = 800;

/** 轨道闪光的亮度（0..1）：瞬间亮、暗下、再亮得柔一点、熄灭；减少动态时只淡出。 */
export function laneFlashStrength(elapsed: number, reduced: boolean): number {
  if (elapsed < 0 || elapsed >= LANE_FLASH_MS) return 0;
  const progress = elapsed / LANE_FLASH_MS;
  if (reduced) return 1 - progress;
  const wave = Math.cos(1.5 * Math.PI * progress);
  return wave * wave * (1 - 0.4 * progress);
}

/** 判定键命中时的光晕：从判定线向轨道外侧渐隐的一条渐变（叠加混合）。 */
export function drawReceptorGlow(
  ctx: Ctx2D,
  x: number,
  lineY: number,
  laneWidth: number,
  canvasHeight: number,
  color: string,
  intensity = 1,
  up = false,
) {
  const reach = up ? lineY : canvasHeight - lineY;
  if (reach <= 0 || intensity <= 0) return;
  const farY = up ? lineY - reach : lineY + reach;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = 0.55 * intensity;
  const gradient = ctx.createLinearGradient(0, lineY, 0, farY);
  gradient.addColorStop(0, color);
  gradient.addColorStop(1, "transparent");
  ctx.fillStyle = gradient;
  ctx.fillRect(x, Math.min(lineY, farY), laneWidth, reach);
  ctx.restore();
}

/** 将图片或视频帧按 cover 方式（保持比例、裁去多余部分）画进目标矩形。 */
export function drawCover(
  ctx: Ctx2D,
  img: DrawableImage | HTMLVideoElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) {
  let sourceW: number;
  let sourceH: number;
  if (typeof HTMLVideoElement !== "undefined" && img instanceof HTMLVideoElement) {
    sourceW = img.videoWidth;
    sourceH = img.videoHeight;
  } else {
    const still = img as DrawableImage;
    sourceW = still.width;
    sourceH = still.height;
  }
  const sourceRatio = sourceW / sourceH;
  const destRatio = dw / dh;
  let cropW = sourceW;
  let cropH = sourceH;
  if (sourceRatio > destRatio) cropW = sourceH * destRatio;
  else cropH = sourceW / destRatio;
  const sx = (sourceW - cropW) / 2;
  const sy = (sourceH - cropH) / 2;
  ctx.drawImage(img, sx, sy, cropW, cropH, dx, dy, dw, dh);
}
