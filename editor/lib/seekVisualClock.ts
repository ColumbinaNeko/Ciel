/** 编辑器画布的视觉 seek 缓动（纯逻辑）。
 *  - 暂停时：画面时间 = 实时时间 + D·f(t)，f(t) = (1+ωt)e^{-ωt}（零初速的临界阻尼缓动）。
 *  - 播放时：seek 发出后解码器定位需要时间，这段时间实时时钟被 seek 保护锁在目标 T；
 *    画面按“从 T 以当前倍率继续播放”外推再叠 D·f(t)，发出与落地两刻速度都连续，
 *    不会先回滑一小段、落地时又掉头弹回。
 *  - 解码落地（或播放被暂停）后，用零初速的临界阻尼项 lead·(1+ωa·s)e^{-ωa·s} 缓慢吸收
 *    “外推领先真实 live 的量”；ωa 自适应，小步长时保证画面速度不反向（最多减速再恢复）。 */
import type { AudioSeekTransition } from "./audioSeek";

/** 普通 smooth 跳转的角频率（每秒）。 */
export const SEEK_EASE_PER_SECOND = 18;
/** 拖动时间轴的角频率：更跟手。 */
export const SCRUB_EASE_PER_SECOND = 30;
/** 偏移小于这个值（毫秒）就直接吸附归零，避免无限逼近。 */
export const SEEK_SETTLE_MS = 0.4;
/** 吸收落地领先量时允许的最小角频率（每秒）。 */
const MIN_ABSORB_PER_SECOND = 0.8;
/** 判定“不反向”时容许的速度误差（占播放速度的比例）。 */
const ABSORB_TOLERANCE = 0.02;

function easeFor(transition: AudioSeekTransition): number {
  if (transition === "smooth") return SEEK_EASE_PER_SECOND;
  if (transition === "scrub") return SCRUB_EASE_PER_SECOND;
  return 0;
}

export type SeekVisualClock = ReturnType<typeof createSeekVisualClock>;

export function createSeekVisualClock() {
  let running = false;
  let ease = 0;
  let startAt = Number.NaN;
  /** 跳转瞬间的偏移 D = previousVisual - target（毫秒）。 */
  let startOffset = 0;
  /** 跳转目标（谱面时间毫秒）。 */
  let target = 0;
  /** 播放速度（毫秒/秒）；0 表示暂停中的跳转。 */
  let rate = 0;
  /** 播放中发出、解码器尚未落地：画面按外推基准走。 */
  let flying = false;
  let landed = false;
  let landAt = Number.NaN;
  /** 落地瞬间外推比真实 live 领先的量（毫秒）。 */
  let lead = 0;
  let absorb = 0;
  let cachedAt = Number.NaN;
  let cachedVisual = Number.NaN;

  const clearCache = () => {
    cachedAt = Number.NaN;
    cachedVisual = Number.NaN;
  };

  const reset = () => {
    running = false;
    ease = 0;
    startAt = Number.NaN;
    startOffset = 0;
    target = 0;
    rate = 0;
    flying = false;
    landed = false;
    landAt = Number.NaN;
    lead = 0;
    absorb = 0;
    clearCache();
  };

  const glideAt = (t: number): number => startOffset * (1 + ease * t) * Math.exp(-ease * t);

  /** 选一个吸收角频率：落地后画面速度不低于 -2% 播放速度（不反向）；大退步本身可后滑时不做限制。 */
  const chooseAbsorb = (rateMs: number, omega: number, offset: number, leadMs: number, tLand: number): number => {
    if (!(leadMs > 0)) return omega;
    if (Math.abs(offset) * omega / Math.E > rateMs) return omega;
    const tolerance = -ABSORB_TOLERANCE * rateMs;
    const minVelocity = (wa: number): number => {
      let min = Infinity;
      for (let s = 0; s <= 1.5; s += 0.005) {
        const t = tLand + s;
        const fdot = -offset * omega * omega * t * Math.exp(-omega * t);
        const gdot = -leadMs * wa * wa * s * Math.exp(-wa * s);
        const v = rateMs + fdot + gdot;
        if (v < min) min = v;
      }
      return min;
    };
    if (minVelocity(omega) >= tolerance) return omega;
    let lo = MIN_ABSORB_PER_SECOND;
    let hi = omega;
    if (minVelocity(lo) < tolerance) return lo;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (minVelocity(mid) >= tolerance) lo = mid;
      else hi = mid;
    }
    return lo;
  };

  /** 一次跳转：画面先停在 previousVisualTime，再滑向 nextLiveTime。
   *  playbackRatePerSecond > 0 表示播放中发出的 seek：先按外推基准走，直到 land()。 */
  const begin = (
    previousVisualTime: number,
    nextLiveTime: number,
    transition: AudioSeekTransition,
    now: number,
    playbackRatePerSecond = 0,
  ): void => {
    const w = easeFor(transition);
    const d = previousVisualTime - nextLiveTime;
    if (w <= 0 || !Number.isFinite(d) || Math.abs(d) < SEEK_SETTLE_MS) {
      reset();
      return;
    }
    ease = w;
    startAt = now;
    startOffset = d;
    target = nextLiveTime;
    rate = Number.isFinite(playbackRatePerSecond) && playbackRatePerSecond > 0 ? playbackRatePerSecond : 0;
    flying = rate > 0;
    landed = false;
    landAt = Number.NaN;
    lead = 0;
    absorb = 0;
    running = true;
    clearCache();
  };

  /** 解码落地（或播放被暂停/切走）时调用：基准改回真实 live，并开始吸收外推领先量。幂等。 */
  const land = (now: number): void => {
    if (!running || !flying || landed) return;
    landed = true;
    landAt = now;
    flying = false;
    const t = Math.max(0, (now - startAt) / 1000);
    lead = rate * t;
    absorb = chooseAbsorb(rate, ease, startOffset, lead, t);
    clearCache();
  };

  const valueAt = (now: number, liveTime: number) => {
    const t = Math.max(0, (now - startAt) / 1000);
    const glide = glideAt(t);
    let base: number;
    let leadTerm = 0;
    if (flying) {
      // 外推：假定落地后立即从目标以正常倍率续播；此时传入的 live 是 seek 锁住的冻结值，不采用。
      base = target + rate * t;
    } else {
      base = liveTime;
      if (landed && rate > 0) {
        const s = Math.max(0, (now - landAt) / 1000);
        leadTerm = lead * (1 + absorb * s) * Math.exp(-absorb * s);
      }
    }
    return { visual: base + glide + leadTerm, glide, leadTerm };
  };

  /** 实时时间 → 画面时间（同一时刻重复读取返回同一结果）。 */
  const read = (liveTime: number, now: number): number => {
    if (!Number.isFinite(liveTime)) return liveTime;
    if (!running) return liveTime;
    if (now === cachedAt) return cachedVisual;
    const v = valueAt(now, liveTime);
    let visual = v.visual;
    if (!flying && Math.abs(v.glide) < SEEK_SETTLE_MS && Math.abs(v.leadTerm) < SEEK_SETTLE_MS) {
      reset();
      visual = liveTime;
    }
    cachedAt = now;
    cachedVisual = visual;
    return visual;
  };

  /** 是否仍在滑动/外推；带动画循环继续请求帧。 */
  const active = (now: number): boolean => {
    if (!running) return false;
    if (flying) return true;
    if (now === cachedAt) return true;
    const v = valueAt(now, 0);
    if (Math.abs(v.glide) < SEEK_SETTLE_MS && Math.abs(v.leadTerm) < SEEK_SETTLE_MS) {
      reset();
      return false;
    }
    return true;
  };

  const cancel = (): void => reset();

  return { read, begin, land, cancel, active };
}
