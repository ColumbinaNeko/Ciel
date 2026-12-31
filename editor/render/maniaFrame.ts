/** 离线谱面展示，所有动效均由谱面时钟驱动，不模拟玩家成绩。 */
import { fit, type CardInfo } from "./cards";
import { NOTE_HEIGHT, roundRect, type Ctx2D, type DrawableImage } from "../features/canvasDraw";
import { LANE_MASK_OPACITY, laneMaskRect } from "../features/playfieldLayers";
import {
  hitLineInset,
  laneGeometryFor,
  pixelsPerMs,
  playheadY,
  scrollDirection,
  screenYToTime,
  timeToScreenY,
  type ScrollAxis,
} from "../features/playfieldTransform";
import { buildSvMap, svPositionAt, type SvMap } from "../lib/sv";
import { defaultLaneColour, type LaneColourScheme } from "../lib/laneColours";
import { firstNoteFrom, notesByTime } from "../lib/notesMemo";
import { noteSnapColour, noteSnapDivisor } from "../lib/timing";
import type { ManiaNote, TimingPoint } from "../types/index";

export type PlayfieldRenderSpec = {
  /** 输出像素尺寸（dpr = 1，逻辑坐标即像素）。 */
  width: number;
  height: number;
  notes: readonly ManiaNote[];
  keyCount: number;
  timingPoints: TimingPoint[];
  /** 脚本结束时间，SV 预览的采样终点（正片时长即可）。 */
  endMs: number;
  startMs: number;
  accent: string;
  fast?: boolean;
  info: CardInfo;
  upscroll: boolean;
  hitPosition: number;
  /** osu! 皮肤列宽单位（480 高基准，对应 skin.ini [Mania] ColumnWidth）；缺省 64。 */
  columnWidth?: number;
  noteHeightScale: number;
  longNoteBodyScale: number;
  scrollSpeed: number;
  svPreview: boolean;
  snapColours: boolean;
  laneColourScheme: LaneColourScheme;
  /** 0–100，与编辑器 dimBackground 设置同义。 */
  dimBackground: number;
  /** 是否显示判定线以上（上滚则以下）滚向判定线的音符；也为 true 时音符在判定线处消失。 */
  showKeys: boolean;
  /** 已经按输出尺寸 cover 好的背景图（可含模糊）；null 表示无背景（纯底色）。 */
  background: DrawableImage | null;
};

/** osu! 谱面画布的基准高度与默认列宽单位（skin.ini ColumnWidth: 64）。 */
const OSU_BASE_HEIGHT = 480;
const DEFAULT_COLUMN_WIDTH = 64;

export type PlayfieldRenderer = {
  /** 画一帧谱面时间 timeMs 的画面到 ctx（覆盖整块画布）。 */
  draw(ctx: Ctx2D, timeMs: number): void;
};

export function createPlayfieldRenderer(spec: PlayfieldRenderSpec): PlayfieldRenderer {
  const { width, height, keyCount } = spec;
  const ordered = notesByTime([...spec.notes]);
  const list = ordered.list;
  const maxDur = ordered.maxDur;
  // 按 osu! 的 480 高基准换算像素：ColumnWidth=64 在 1080p 下每列 144px；
  // 音符高度/间隙/圆角同步乘同一个单位，保持与 osu! 一致的比例（不再沿用编辑器的 playfieldScale）。
  const unit = height / OSU_BASE_HEIGHT;
  const columnUnits = spec.columnWidth !== undefined && Number.isFinite(spec.columnWidth) && spec.columnWidth > 0
    ? spec.columnWidth
    : DEFAULT_COLUMN_WIDTH;
  const lane = laneGeometryFor(width, keyCount, 1, false, columnUnits * unit);
  const { laneWidth, playfieldWidth, originX } = lane;
  const inset = hitLineInset(height);
  const lineY = playheadY(height, spec.hitPosition, spec.upscroll, inset);
  const ppm = pixelsPerMs(height, spec.scrollSpeed, inset);
  const direction = scrollDirection(spec.upscroll);
  const up = spec.upscroll === true;
  const svMap: SvMap | null = spec.svPreview
    ? buildSvMap(spec.timingPoints, { endMs: spec.endMs })
    : null;
  const svBlend = svMap ? 1 : 0;
  const ordinaryHeight = NOTE_HEIGHT * unit * (spec.noteHeightScale || 1);
  const bodyWidth = (laneWidth - 8 * unit) * (spec.longNoteBodyScale || 1);
  // 长条两端的圆头半径：取身体宽度的一半（圆角矩形自动夹到半宽/半高内），尾端看起来像圆头胶囊。
  const bodyCapRadius = bodyWidth / 2;
  const noteInset = 3 * unit;
  const noteRadius = 4 * unit;
  const judgeLineWidth = Math.max(1, unit);
  const dim = Math.max(0, Math.min(1, (spec.dimBackground ?? 100) / 100));
  const bySnap = spec.snapColours === true;
  const laneColourAt = (column: number) => defaultLaneColour(column, keyCount, spec.laneColourScheme);
  // 音符颜色只由 startTime/列决定，初始化时一次算好，避免每帧对每个音符重查 timingPoints。
  const tintOf = new Map<ManiaNote, string>();
  for (const note of list) {
    tintOf.set(note, bySnap ? noteSnapColour(noteSnapDivisor(note.startTime, spec.timingPoints)) : laneColourAt(note.column));
  }

  const accent = "rgb(" + spec.accent + ")";
  const glow = new Float32Array(keyCount);
  const reach = unit * 42;
  const gutter = originX - 34 * unit;
  const scale = height / 1080;
  function labels(ctx: Ctx2D) {
    const w = gutter / scale;
    return [
      fit(ctx, spec.info.title, 700, 26, 19, w),
      fit(ctx, spec.info.difficulty, 600, 20, 16, w),
      fit(ctx, spec.info.credit, 500, 17, 14, w),
    ];
  }
  function makeCaption() {
    if (gutter <= scale * 130 || typeof OffscreenCanvas === "undefined") return null;
    const canvas = new OffscreenCanvas(Math.ceil(originX), Math.ceil(152 * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.scale(scale, scale);
    const text = labels(ctx);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = accent;
    ctx.fillRect(36, 34, 36, 3);
    ctx.shadowColor = "rgba(0,0,0,.85)";
    ctx.shadowBlur = 4 * scale;
    ctx.fillStyle = "#fff";
    for (let i = 0; i < text.length; i++) {
      ctx.globalAlpha = 1 - i*.14;
      ctx.font = text[i].font;
      ctx.fillText(text[i].text, 36, 73 + i*29);
    }
    return canvas;
  }
  const caption = makeCaption();
  let bloom: CanvasGradient | undefined;
  function paintStage(target: Ctx2D, elapsed: number) {
    target.save();
    if (spec.background && dim < 1) {
      const z = spec.fast ? 1 : 1 + .012 * (1 - Math.cos(elapsed * Math.PI / 18000));
      target.drawImage(spec.background, width*(1-z)/2, height*(1-z)/2, width*z, height*z);
    } else {
      target.fillStyle = "#07080b";
      target.fillRect(0, 0, width, height);
    }
    // 轨道压暗（与 playfieldLayers.drawLaneMask 同一画法；直接内联以便传 Offscreen 上下文）。
    const mask = laneMaskRect(originX, playfieldWidth, height);
    target.fillStyle = "rgba(7,8,11," + LANE_MASK_OPACITY + ")";
    target.fillRect(mask.x, mask.y, mask.width, mask.height);
    // 轨道外沿发丝线与列分隔线。
    target.strokeStyle = "rgba(" + spec.accent + ",.4)";
    target.lineWidth = 1;
    target.strokeRect(originX + 0.5, 0.5, playfieldWidth - 1, height - 1);
    target.strokeStyle = "rgba(255,255,255,0.08)";
    target.lineWidth = 1;
    for (let c = 0; c <= keyCount; c++) {
      const x = originX + c * laneWidth + 0.5;
      target.beginPath();
      target.moveTo(x, 0);
      target.lineTo(x, height);
      target.stroke();
    }
    target.restore();
  }

  function paintDetails(ctx: Ctx2D, elapsed: number) {
    ctx.save();
    if (!bloom) {
      bloom = ctx.createLinearGradient(0, lineY, 0, lineY + (up ? reach : -reach));
      bloom.addColorStop(0, "rgba(" + spec.accent + ",.64)");
      bloom.addColorStop(.35, "rgba(" + spec.accent + ",.19)");
      bloom.addColorStop(1, "rgba(" + spec.accent + ",0)");
    }
    for (let c = 0; c < keyCount; c++) {
      if (!glow[c]) continue;
      const x = originX + laneWidth*c + 1;
      ctx.globalAlpha = glow[c];
      ctx.fillStyle = bloom;
      ctx.fillRect(x, lineY, laneWidth-2, up ? reach : -reach);
      ctx.fillStyle = accent;
      ctx.fillRect(x, lineY-2*unit, laneWidth-2, 4*unit);
    }
    ctx.globalAlpha = 1;
    ctx.scale(scale, scale);
    const progress = Math.min(1, Math.max(0, elapsed / Math.max(1, spec.endMs-spec.startMs)));
    ctx.fillStyle = accent;
    ctx.fillRect(0, 1077, width / scale * progress, 3);
    if (caption) ctx.drawImage(caption, 0, 0, caption.width / scale, caption.height / scale);
    ctx.restore();
  }

  return {
    draw(ctx: Ctx2D, timeMs: number) {
      const axis: ScrollAxis = {
        currentTime: timeMs,
        playheadY: lineY,
        direction,
        pixelsPerMs: ppm,
        svBlend,
        // 每帧把 SV 锚点放在当前时间对应的位置上，判定线不随 SV 漂移。
        svAnchorPos: svMap ? svPositionAt(svMap, timeMs, svBlend) : 0,
        svMap,
      };
      const yForTime = (time: number) => timeToScreenY(axis, time);
      const timeForY = (y: number) => screenYToTime(axis, y);

      ctx.save();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      const elapsed = Math.max(0, timeMs - spec.startMs);
      paintStage(ctx, elapsed);
      glow.fill(0);

      const clipNotes = spec.showKeys;
      // 裁剪余量与 ManiaEditor 相同：上下各留 256px 再由时间反推范围。
      const cullA = timeForY(-256);
      const cullB = timeForY(height + 256);
      const cullLo = Math.min(cullA, cullB);
      const cullHi = Math.max(cullA, cullB);
      const vanishTime = timeMs;

      const paintNote = (note: ManiaNote) => {
        if (note.column < 0 || note.column >= keyCount) return;
        const a = note.startTime;
        const b = note.endTime ?? note.startTime;
        const nMin = a < b ? a : b;
        const nMax = a < b ? b : a;
        if (nMax < cullLo || nMin > cullHi) return;
        const isHold = note.endTime !== undefined && note.endTime > note.startTime;
        if (clipNotes) {
          const endAt = isHold ? note.endTime! : note.startTime;
          if (vanishTime > endAt) return;
        }
        const x = originX + note.column * laneWidth;
        const tint = tintOf.get(note) ?? laneColourAt(note.column);
        ctx.globalAlpha = 1;
        if (isHold) {
          const yStart = yForTime(note.startTime);
          const yEnd = yForTime(note.endTime!);
          // 有判定键裁剪时，头不让越过判定线。
          const pinned = clipNotes;
          const headY = pinned
            ? up
              ? Math.max(yStart, lineY)
              : Math.min(yStart, lineY)
            : yStart;
          const top = up ? headY + ordinaryHeight / 2 : Math.min(yEnd, headY);
          const bottom = up ? Math.max(yEnd, headY) : headY - ordinaryHeight / 2;
          if (bottom > top) {
            // 长条尾端不再叠一个 note 形状的尾帽：身体以半圆头收尾（头端被 note 块盖住）。
            ctx.fillStyle = "rgba(154,160,173,0.68)";
            roundRect(ctx, x + laneWidth / 2 - bodyWidth / 2, top, bodyWidth, bottom - top, bodyCapRadius);
            ctx.fill();
          }
          ctx.fillStyle = tint;
          roundRect(ctx, x + noteInset, up ? headY : headY - ordinaryHeight, laneWidth - noteInset * 2, ordinaryHeight, noteRadius);
          ctx.fill();
        } else {
          const y = yForTime(note.startTime);
          ctx.fillStyle = tint;
          roundRect(ctx, x + noteInset, up ? y : y - ordinaryHeight, laneWidth - noteInset * 2, ordinaryHeight, noteRadius);
          ctx.fill();
        }
      };

      if (clipNotes) {
        ctx.save();
        ctx.beginPath();
        if (up) ctx.rect(originX, lineY, playfieldWidth, height - lineY);
        else ctx.rect(originX, 0, playfieldWidth, lineY);
        ctx.clip();
      }
      let i = firstNoteFrom(list, Math.min(cullLo, timeMs - 180) - maxDur);
      for (; i < list.length; i++) {
        const note = list[i];
        if (note.startTime > cullHi) break;
        if (note.startTime <= timeMs && note.column >= 0 && note.column < keyCount) {
          const age = timeMs - (note.endTime ?? note.startTime);
          const strength = age < 0 ? .55 + .45*Math.max(0, 1-(timeMs-note.startTime)/100)
            : Math.max(0, 1-age/180) ** 2;
          glow[note.column] = Math.max(glow[note.column], strength);
        }
        paintNote(note);
      }
      if (clipNotes) ctx.restore();

      paintDetails(ctx, elapsed);
      // 判定线：整块音符区唯一的纯白实线。
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = judgeLineWidth;
      ctx.beginPath();
      ctx.moveTo(originX, lineY);
      ctx.lineTo(originX + playfieldWidth, lineY);
      ctx.stroke();
      ctx.restore();
    },
  };
}
