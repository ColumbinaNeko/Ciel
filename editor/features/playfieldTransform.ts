import { PLAYHEAD_FROM_EDGE } from "../lib/playfieldGeometry";
import { svPositionAt, svTimeAt, type SvMap } from "../lib/sv";

/*
 * 音符区的纯数学部分：画布坐标 <-> 谱面时间、缓动逼近、轨道排布。
 * 这里不引用 React、画布上下文或任何可变状态；调用方每帧读取实时值再传进来。
 */

/** 流速为 1 时，整块可见高度对应的时间跨度（毫秒）。 */
export const MANIA_MAX_TIME_RANGE = 11485;
/** 判定线离滚动起点边缘的最大距离。 */
export const PLAYHEAD_FROM_BOTTOM = PLAYHEAD_FROM_EDGE;
/** 轨道缩放、SV 混合、流速缓动共享的收敛速率。 */
export const SCROLL_SPEED_EASE = 11;
/** 背景视差用的较慢收敛速率。 */
export const PARALLAX_EASE = 7;
/** 离目标小于这些值就直接吸附：缩放 / SV 混合 / 流速 / 视差。 */
export const SCALE_SNAP_EPSILON = 0.002;
export const SV_BLEND_SNAP_EPSILON = 0.005;
export const SCROLL_SPEED_SNAP_EPSILON = 0.01;
export const PARALLAX_SNAP_EPSILON = 0.05;

/** 判定线相对滚动起点边缘的像素距离：矮面板按高度的 16% 缩放，最高 96px。 */
export function hitLineInset(height: number): number {
  const proportional = height * 0.16;
  return proportional < PLAYHEAD_FROM_BOTTOM ? proportional : PLAYHEAD_FROM_BOTTOM;
}

/** 每毫秒多少 CSS 像素：判定线以外的高度（至少留 1px）铺满一个时间跨度，再乘缓动后的流速。 */
export function pixelsPerMs(height: number, scrollSpeed: number, inset: number): number {
  const span = height - inset > 1 ? height - inset : 1;
  return (span * scrollSpeed) / MANIA_MAX_TIME_RANGE;
}

/** 判定线的纵坐标。下滚从底边量起，上滚从顶边量起。 */
export function playheadY(
  height: number,
  hitPosition: number | undefined,
  upscroll: boolean | undefined,
  inset: number,
): number {
  const offset = inset + (hitPosition ?? 0);
  if (upscroll) return offset;
  return height - offset;
}

/** 时间轴方向：下滚为 +1（越晚越靠下），上滚为 -1。 */
export function scrollDirection(upscroll: boolean | undefined): 1 | -1 {
  return upscroll ? -1 : 1;
}

/** 某一瞬间纵向时间轴所需的全部参数。 */
export type ScrollAxis = {
  /** 线性时间轴所依据的当前时间（毫秒）。 */
  currentTime: number;
  playheadY: number;
  /** 上滚 -1，下滚 +1。 */
  direction: number;
  pixelsPerMs: number;
  /** 缓动后的 SV 混合强度；0 表示完全线性。 */
  svBlend: number;
  /** 上次缓动时记录的判定线滚动位置（SV 位置坐标）。 */
  svAnchorPos: number;
  /** svBlend > 0 时才需要；线性模式不看它。 */
  svMap?: SvMap | null;
};

/** 谱面时间 -> 画布纵坐标。 */
export function timeToScreenY(axis: ScrollAxis, time: number): number {
  const { currentTime, playheadY: line, direction, pixelsPerMs: ppm, svBlend, svAnchorPos, svMap } = axis;
  if (svBlend <= 0 || !svMap) {
    return line - direction * (time - currentTime) * ppm;
  }
  const travel = svPositionAt(svMap, time, svBlend) - svAnchorPos;
  return line - direction * travel * ppm;
}

/** 画布纵坐标 -> 谱面时间，是 timeToScreenY 的严格逆（含 SV 变形）。 */
export function screenYToTime(axis: ScrollAxis, y: number): number {
  const { currentTime, playheadY: line, direction, pixelsPerMs: ppm, svBlend, svAnchorPos, svMap } = axis;
  const delta = (direction * (line - y)) / ppm;
  if (svBlend <= 0 || !svMap) {
    return currentTime + delta;
  }
  return svTimeAt(svMap, svAnchorPos + delta, svBlend);
}

/** 单值缓动的一步结果：新值，以及这一帧是否真的在动。 */
export type SmoothStep = { value: number; moved: boolean };

/**
 * 指数逼近目标；差距落到 epsilon 以内就直接命中，且只有“原来不在目标上”才算动过——
 * 已经稳定的帧不该让动画循环空转。
 */
export function easeToward(
  current: number,
  target: number,
  rate: number,
  dt: number,
  epsilon: number,
): SmoothStep {
  const gap = target - current;
  if (Math.abs(gap) < epsilon) {
    return { value: target, moved: current !== target };
  }
  const progress = 1 - Math.exp(-(rate * dt));
  return { value: current + gap * progress, moved: true };
}

/** 二维视差的一步结果。 */
export type ParallaxStep = { x: number; y: number; moved: boolean };

/** 两个方向一起判断吸附：只有都进了阈值才归类，否则两轴用同一进度逼近。 */
export function easeParallax(
  x: number,
  y: number,
  targetX: number,
  targetY: number,
  rate: number,
  dt: number,
  epsilon: number = PARALLAX_SNAP_EPSILON,
): ParallaxStep {
  const dx = targetX - x;
  const dy = targetY - y;
  if (Math.abs(dx) < epsilon && Math.abs(dy) < epsilon) {
    return { x: targetX, y: targetY, moved: x !== targetX || y !== targetY };
  }
  const progress = 1 - Math.exp(-(rate * dt));
  return { x: x + dx * progress, y: y + dy * progress, moved: true };
}

/** 当前帧的轨道排布（CSS 像素）。 */
export type LaneGeometry = {
  laneWidth: number;
  playfieldWidth: number;
  originX: number;
};

/**
 * 根据画布宽度与键数求轨道位置。默认单轨宽是 clamp(floor((宽 - 40) / 键数), 18, 64)，
 * 再乘播放区缩放（0 当 1）；移动端或皮肤指定了宽度时，还要求所有轨道能塞进宽 - 16。
 */
export function laneGeometryFor(
  width: number,
  keyCount: number,
  scale: number,
  mobile: boolean,
  skinLaneWidth?: number,
): LaneGeometry {
  const fitUnit = Math.max(18, Math.min(64, Math.floor((width - 40) / keyCount)));
  const requested = skinLaneWidth ?? fitUnit * (scale || 1);
  const fitLane = Math.max(1, width - 16) / keyCount;
  const laneWidth = mobile || skinLaneWidth != null ? Math.min(requested, fitLane) : requested;
  const playfieldWidth = laneWidth * keyCount;
  return {
    laneWidth,
    playfieldWidth,
    originX: Math.floor((width - playfieldWidth) / 2),
  };
}

/** x 所在的轨道序号；在轨道范围外返回 -1。 */
export function columnAtXFor(x: number, geometry: LaneGeometry, keyCount: number): number {
  const index = Math.floor((x - geometry.originX) / geometry.laneWidth);
  return index < 0 || index >= keyCount ? -1 : index;
}

/** 画布内部逻辑坐标中的一个点（CSS 像素）。 */
export type CanvasPoint = { x: number; y: number };

/** 把浏览器视口坐标换算成画布逻辑坐标，抵消 CSS 对画布的缩放。盒子尺寸按至少 1px 处理，避免未布局时除零。 */
export function canvasPointFromClient(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  size: { width: number; height: number },
): CanvasPoint {
  return {
    x: (size.width * (clientX - rect.left)) / Math.max(1, rect.width),
    y: (size.height * (clientY - rect.top)) / Math.max(1, rect.height),
  };
}
