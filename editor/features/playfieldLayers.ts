import { FONT_STACK as CANVAS_FONT_STACK } from "../lib/fontStack";
import { formatUiNumber } from "../lib/formatUiNumber";
import type { Translate } from "../state/index";
import {
  greenPoints,
  editorGridLineColor,
  redPoints,
  type GridLine,
} from "../lib/timing";
import type { SnapDivisor, TimingPoint } from "../types/index";

/*
 * 音符后面那几层底纹：拍分网格线、歌曲/裁剪边界、BPM/SV/预听/书签标记。
 * 组件每帧按当前轨道位置与时间换算关系调用它们一次。
 */

/** 这一帧轨道在画布上的位置与时间轴（CSS 像素）。 */
export type PlayfieldFrame = {
  width: number;
  height: number;
  originX: number;
  playfieldWidth: number;
  up: boolean;
  timeToY: (time: number) => number;
  yToTime: (y: number) => number;
};

const HATCH_SPACING = 15;
const HATCH_ALPHA = 0.14;
const BAND_ALPHA = 0.05;
const SONG_RGB = "239,68,68";
const TRIM_RGB = "245,158,11";

/**
 * 轨道底下那层暗色蒙版的不透明度。背景图亮度不可控，皮肤也可能不画列背景，
 * 所以轨道自带这层统一的压暗：盖 50% 既看得见图，又能让网格、轨道边和音符
 * 保持画面里最醒目的东西。
 */
export const LANE_MASK_OPACITY = 0.5;
/** 深色底 #07080b 压到背景上的 RGB 分量。 */
const MASK_RGB = "7,8,11";

/** 标记配色：BPM 红、SV 蓝、预听与提前量白。 */
const TEMPO_RED = "#e0505f";
const SPEED_BLUE = "#7c93e8";
const PREEMPT_WHITE = "#ffffff";
const MARK_AMBER = "#fbbf24";

/*
 * 时间标记都画在左边缘，不横穿音符区：左缘画短刻度（SV 与书签用三角楔形，
 * 一眼能和 BPM 区分），文字标签放在赛道外的左侧留白里。
 */
const TICK_WIDTH = 3;
const TICK_HEIGHT = 14;
const WEDGE_WIDTH = 8;
const LABEL_GAP = 6;

function paintTick(ctx: CanvasRenderingContext2D, y: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(0, y - TICK_HEIGHT / 2, TICK_WIDTH, TICK_HEIGHT);
}

function paintWedge(ctx: CanvasRenderingContext2D, y: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, y - 5);
  ctx.lineTo(WEDGE_WIDTH, y);
  ctx.lineTo(0, y + 5);
  ctx.closePath();
  ctx.fill();
}

/** 标签右对齐到轨道左边界；留白太窄时宁可被画布左边裁掉，也不压进轨道。 */
function paintGutterLabel(
  ctx: CanvasRenderingContext2D,
  originX: number,
  y: number,
  color: string,
  text: string,
  font: string,
) {
  ctx.fillStyle = color;
  ctx.font = font;
  ctx.fillText(text, Math.max(0, originX - LABEL_GAP), y + 4);
}

/** 升序时间点列表里，第一个时间 >= time 的位置。 */
export function firstPointFrom(list: TimingPoint[], time: number): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (list[mid].time < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** 轨道蒙版的矩形区域。 */
export type LaneMaskRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * 蒙版要盖住的矩形：轨道左右边界之间、整高。
 * 矩形外（左侧时间标记留白、轨道右侧）保持背景原亮度。
 */
export function laneMaskRect(
  originX: number,
  playfieldWidth: number,
  height: number,
): LaneMaskRect {
  const x = Math.max(0, originX);
  return {
    x,
    y: 0,
    width: Math.max(0, playfieldWidth - (x - originX)),
    height: Math.max(0, height),
  };
}

/**
 * 画轨道蒙版。必须在背景图和它的压暗层之后、网格与音符之前调用；
 * 放在背景之前会被背景直接盖掉，等于没画。
 */
export function drawLaneMask(
  ctx: CanvasRenderingContext2D,
  rect: LaneMaskRect,
  opacity: number = LANE_MASK_OPACITY,
) {
  const alpha = Math.max(0, Math.min(1, opacity));
  if (alpha <= 0 || rect.width <= 0 || rect.height <= 0) return;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "rgba(" + MASK_RGB + "," + alpha + ")";
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.restore();
}

/** 网格线：按设备像素对齐，避免非整数缩放屏上发虚。 */
export function drawSnapGrid(
  ctx: CanvasRenderingContext2D,
  frame: PlayfieldFrame,
  lines: GridLine[],
  snapDivisor: SnapDivisor,
) {
  const { height, originX, playfieldWidth, timeToY } = frame;
  const right = originX + playfieldWidth;
  const deviceScale =
    (typeof ctx.getTransform === "function" ? ctx.getTransform()?.a : 1) || 1;
  for (const line of lines) {
    const strength = line.barline ? 2.5 : line.idxInBeat === 0 ? 1.5 : 1;
    const deviceWidth = Math.max(1, Math.round(strength * deviceScale));
    ctx.lineWidth = deviceWidth / deviceScale;
    const rawY = Math.round(timeToY(line.time) * deviceScale) / deviceScale;
    const y = rawY + (deviceWidth % 2 === 1 ? 0.5 / deviceScale : 0);
    if (y < -4 || y > height + 4) continue;
    ctx.strokeStyle = editorGridLineColor(line.idxInBeat, snapDivisor, line.barline);
    ctx.beginPath();
    ctx.moveTo(originX, y);
    ctx.lineTo(right, y);
    ctx.stroke();
  }
}

/** 歌曲范围以外（红）与裁剪范围以外（琥珀）画斜纹遮罩，并给每条边标文字。 */
export function drawPlayfieldBounds(
  ctx: CanvasRenderingContext2D,
  frame: PlayfieldFrame,
  t: Translate,
  {
    songEndMs,
    trimStartMs,
    trimEndMs,
  }: { songEndMs?: number; trimStartMs?: number; trimEndMs?: number },
) {
  const { height, originX, playfieldWidth, up, timeToY } = frame;
  const drawBoundary = (
    time: number,
    outsideLater: boolean,
    rgb: string,
    label: string,
    limit?: number,
  ) => {
    const y = timeToY(time);
    const down = up ? -1 : 1;
    const sign = outsideLater ? -down : down;
    const far = limit === undefined ? (sign > 0 ? height : 0) : timeToY(limit);
    const bandTop = Math.max(0, Math.min(y, far));
    const bandBottom = Math.min(height, Math.max(y, far));
    const bandHeight = bandBottom - bandTop;
    if (bandHeight > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(originX, bandTop, playfieldWidth, bandHeight);
      ctx.clip();
      ctx.fillStyle = "rgba(" + rgb + "," + BAND_ALPHA + ")";
      ctx.fillRect(originX, bandTop, playfieldWidth, bandHeight);
      ctx.strokeStyle = "rgba(" + rgb + "," + HATCH_ALPHA + ")";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let offset = 0; offset <= playfieldWidth + bandHeight; offset += HATCH_SPACING) {
        ctx.moveTo(originX - bandHeight + offset, bandBottom);
        ctx.lineTo(originX + offset, bandTop);
      }
      ctx.stroke();
      ctx.restore();
    }
    if (y < -4 || y > height + 4) return;
    const xLeft = originX;
    const xRight = originX + playfieldWidth;
    ctx.strokeStyle = "rgba(" + rgb + ",0.26)";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(xLeft, y);
    ctx.lineTo(xRight, y);
    ctx.stroke();
    ctx.strokeStyle = "rgb(" + rgb + ")";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(xLeft, y);
    ctx.lineTo(xRight, y);
    ctx.stroke();
    ctx.fillStyle = "rgb(" + rgb + ")";
    ctx.font = "11px " + CANVAS_FONT_STACK;
    ctx.fillText(label, 6, sign > 0 ? y + 14 : y - 6);
  };

  const songEnd = songEndMs ?? 0;
  drawBoundary(0, false, SONG_RGB, t("editor.songStart"));
  if (songEnd > 0) {
    drawBoundary(songEnd, true, SONG_RGB, t("editor.songEnd"));
  }
  if (trimStartMs !== undefined && trimStartMs > 0) {
    drawBoundary(trimStartMs, false, TRIM_RGB, t("editor.trimStart"), 0);
  }
  if (trimEndMs !== undefined && (!(songEnd > 0) || trimEndMs < songEnd - 0.5)) {
    drawBoundary(
      trimEndMs,
      true,
      TRIM_RGB,
      t("editor.trimEnd"),
      songEnd > 0 ? songEnd : undefined,
    );
  }
}

/**
 * 画视野上下各 20px 内的 BPM、SV、预听与书签标记。
 * 每个都是左边缘的刻度或楔形加留白里的文字，不横穿音符区。
 */
export function drawTimingMarkers(
  ctx: CanvasRenderingContext2D,
  frame: PlayfieldFrame,
  t: Translate,
  {
    timingPoints,
    previewTime,
    bookmarks,
  }: { timingPoints: TimingPoint[]; previewTime: number; bookmarks?: number[] },
) {
  const { height, originX, timeToY, yToTime } = frame;
  const edgeA = yToTime(-20);
  const edgeB = yToTime(height + 20);
  const visibleLo = Math.min(edgeA, edgeB);
  const visibleHi = Math.max(edgeA, edgeB);

  ctx.save();
  ctx.textAlign = "right";

  const tempoPoints = redPoints(timingPoints);
  for (let i = firstPointFrom(tempoPoints, visibleLo); i < tempoPoints.length; i++) {
    const point = tempoPoints[i];
    if (point.time > visibleHi) break;
    const y = timeToY(point.time);
    paintTick(ctx, y, TEMPO_RED);
    paintGutterLabel(ctx, originX, y, TEMPO_RED, formatUiNumber(point.bpm) + " BPM", "11px " + CANVAS_FONT_STACK);
  }

  /* 只切 KIAI 而 SV 没变的继承点不算流速变化，不画蓝标。 */
  const hiddenSpeedMarks = new Set<number>();
  {
    let kiai = false;
    let speed = 1;
    for (const point of [...timingPoints].sort((a, b) => a.time - b.time)) {
      const nextSpeed = point.uninherited ? 1 : point.sv ?? 1;
      if (point.kiai !== kiai) {
        kiai = point.kiai;
        if (!point.uninherited && Math.abs(nextSpeed - speed) < 0.001) {
          hiddenSpeedMarks.add(point.time);
        }
      }
      speed = nextSpeed;
    }
  }
  const speedPoints = greenPoints(timingPoints);
  for (let i = firstPointFrom(speedPoints, visibleLo); i < speedPoints.length; i++) {
    const point = speedPoints[i];
    if (point.time > visibleHi) break;
    if (hiddenSpeedMarks.has(point.time)) continue;
    const y = timeToY(point.time);
    paintWedge(ctx, y, SPEED_BLUE);
    paintGutterLabel(ctx, originX, y, SPEED_BLUE, formatUiNumber(point.sv) + "× SV", "600 12px " + CANVAS_FONT_STACK);
  }

  if (previewTime >= 0) {
    const y = timeToY(previewTime);
    if (y >= -20 && y <= height + 20) {
      paintTick(ctx, y, PREEMPT_WHITE);
      paintGutterLabel(ctx, originX, y, PREEMPT_WHITE, t("editor.previewPoint"), "11px " + CANVAS_FONT_STACK);
    }
  }

  if (bookmarks && bookmarks.length) {
    for (const bookmark of bookmarks) {
      const y = timeToY(bookmark);
      if (y < -20 || y > height + 20) continue;
      paintWedge(ctx, y, MARK_AMBER);
      paintGutterLabel(ctx, originX, y, MARK_AMBER, t("editor.bookmark"), "11px " + CANVAS_FONT_STACK);
    }
  }

  ctx.restore();
}
