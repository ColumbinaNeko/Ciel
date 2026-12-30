/** 编辑器视觉时钟的纯逻辑：两次媒体快照之间按倍率平滑外推；快照到达时不再硬切对齐，
 *  而是把“画面此刻时间 - 新快照位置”的偏差记成残差，用零初速临界阻尼在约 0.3s 内吸掉——
 *  既不让起播/卡顿偏差长期滞留（画面比音乐晚），也不会在第一次快照到达时回跳。
 *  时钟单位是谱面时间（Rate 难度已由调用方换算过）。 */

/** 快照偏差的收敛角频率（每秒）；残差按 (1+ωt)e^{-ωt} 衰减。 */
export const CLOCK_REALIGN_RATE = 24;

export type EditorClockState = {
  /** 最近一次采纳的媒体快照位置；暂停时就是当前位置。 */
  pos: number;
  /** 播放中外推的当前位置（不含残差）。 */
  virtual: number;
  /** 上一次对齐用的快照位置，用来识别“快照有没有更新”。 */
  snapPos: number;
  playing: boolean;
  rate: number;
  /** 上一次外推的 performance.now 读数。 */
  last: number;
  /** 对齐残差（毫秒）：快照到达瞬间“画面时间 - 新锚点”的差，按 CLOCK_REALIGN_RATE 衰减到 0。 */
  residual: number;
  residualAt: number;
  seekTarget?: number;
  /** 该次 seek 的兜底截止时刻（同上 performance.now 时间轴）；超时后放弃锁定并接受实际位置。 */
  seekDeadline?: number;
};

export function createEditorClock(pos: number, now: number): EditorClockState {
  return { pos, virtual: pos, snapPos: pos, playing: false, rate: 1, last: now, residual: 0, residualAt: now };
}

function residualValue(c: EditorClockState, now: number): number {
  if (c.residual === 0) return 0;
  const u = Math.max(0, (now - c.residualAt) / 1000);
  return c.residual * (1 + CLOCK_REALIGN_RATE * u) * Math.exp(-CLOCK_REALIGN_RATE * u);
}

/** 每次渲染（拿到新快照）时调用：切换播放/倍率时重新锚定；播放中快照位置变化时平滑吸收偏差。 */
export function syncEditorClock(
  c: EditorClockState,
  snapPos: number,
  playing: boolean,
  rate: number,
  now: number,
): void {
  if (!playing) { c.seekTarget = undefined; c.seekDeadline = undefined; }
  if (c.playing !== playing || c.rate !== rate) {
    c.playing = playing;
    c.rate = rate;
    c.pos = snapPos;
    c.virtual = snapPos;
    c.snapPos = snapPos;
    c.last = now;
    c.residual = 0;
    c.residualAt = now;
    return;
  }
  if (!playing) {
    if (c.pos !== snapPos) {
      c.pos = snapPos;
      c.virtual = snapPos;
      c.snapPos = snapPos;
      c.last = now;
    }
    c.residual = 0;
    c.residualAt = now;
    return;
  }
  if (c.seekTarget !== undefined) {
    // 解码落地前时钟被 seek 锁住：直接锚到新快照，不引入残差。
    c.pos = snapPos;
    if (snapPos !== c.snapPos) {
      c.virtual = snapPos;
      c.snapPos = snapPos;
      c.last = now;
    }
    c.residual = 0;
    c.residualAt = now;
    return;
  }
  c.pos = snapPos;
  if (snapPos !== c.snapPos) {
    // 新快照到达：先算出画面此刻（含尚未吸收的旧残差）显示到哪里，再以新快照为锚点，
    // 把两者之差作为新的残差平滑衰减——位置连续、初速为 0，不会回跳。
    const elapsed = Math.max(0, now - c.last);
    const shown = c.virtual + elapsed * c.rate + residualValue(c, now);
    c.residual = shown - snapPos;
    c.residualAt = now;
    c.virtual = snapPos;
    c.snapPos = snapPos;
    c.last = now;
  }
}

/** 读取当前时间：播放中从上一次锚点按倍率外推并叠上衰减中的对齐残差；暂停时停在快照位置。
 *  seekTarget 有效期间锁在目标位置（不采用 decoder 落地前的旧 liveMs）；等 seek 结束
 *  （seekInFlight=false）且实际位置接近目标（或兜底超时）后再恢复跟随实际播放。 */
export function readEditorClock(c: EditorClockState, now: number, liveMs?: number, seekInFlight = false): number {
  const dt = Math.max(0, now - c.last);
  c.last = now;
  if (!c.playing) return c.pos;
  if (c.seekTarget !== undefined) {
    c.virtual = c.seekTarget;
    if (liveMs !== undefined && Number.isFinite(liveMs) && !seekInFlight) {
      const near = Math.abs(liveMs - c.seekTarget) <= 250;
      const expired = now > (c.seekDeadline ?? 0);
      if (near || expired) {
        c.seekTarget = undefined;
        c.seekDeadline = undefined;
        c.virtual = liveMs;
        c.pos = liveMs;
        c.snapPos = liveMs;
        c.residual = 0;
        c.residualAt = now;
        return liveMs;
      }
    }
    return c.virtual;
  }
  c.virtual += dt * c.rate;
  return c.virtual + residualValue(c, now);
}
