/** 编辑器视觉时钟的纯逻辑：两次媒体快照之间按倍率平滑外推，快照到达时对齐到真实位置。
 *  媒体 timeupdate 约每 250ms 才给一次位置；若只在偏差超过 300ms 时才纠正，0~300ms 的
 *  小偏差会一直滞留（画面看起来比音乐晚），所以每次位置更新都要重新对位。
 *  时钟单位是谱面时间（Rate 难度已由调用方换算过）。 */
export type EditorClockState = {
  /** 最近一次采纳的媒体快照位置；暂停时就是当前位置。 */
  pos: number;
  /** 播放中外推的当前位置。 */
  virtual: number;
  /** 上一次对齐用的快照位置，用来识别“快照有没有更新”。 */
  snapPos: number;
  playing: boolean;
  rate: number;
  /** 上一次外推的 performance.now 读数。 */
  last: number;
};

export function createEditorClock(pos: number, now: number): EditorClockState {
  return { pos, virtual: pos, snapPos: pos, playing: false, rate: 1, last: now };
}

/** 每次渲染（拿到新快照）时调用：切换播放/倍率或快照位置变化时重新对位。 */
export function syncEditorClock(
  c: EditorClockState,
  snapPos: number,
  playing: boolean,
  rate: number,
  now: number,
): void {
  if (c.playing !== playing || c.rate !== rate) {
    c.playing = playing;
    c.rate = rate;
    c.pos = snapPos;
    c.virtual = snapPos;
    c.snapPos = snapPos;
    c.last = now;
  } else if (!playing) {
    if (c.pos !== snapPos) {
      c.pos = snapPos;
      c.virtual = snapPos;
      c.snapPos = snapPos;
      c.last = now;
    }
  } else {
    c.pos = snapPos;
    // 新的媒体位置一到就对位：此前累积的卡顿/起播偏差不能拖到 300ms 以上才纠正。
    if (snapPos !== c.snapPos) {
      c.virtual = snapPos;
      c.snapPos = snapPos;
      c.last = now;
    }
  }
}

/** 读取当前时间：播放中从上一次对齐点按倍率外推，暂停时停在快照位置。 */
export function readEditorClock(c: EditorClockState, now: number): number {
  const dt = Math.max(0, now - c.last);
  c.last = now;
  if (!c.playing) return c.pos;
  c.virtual += dt * c.rate;
  return c.virtual;
}
