import type { MediaListener, MediaOwner, MediaSnapshot, MediaTrack } from "./types";
import { createPlayQueue, pushQueueFront, stepQueueItem, updateQueueItem, withQueueCurrent } from "./queue";
import type { PlayQueue, QueueDirection } from "./queue";
import * as scenes from "./scenes";

/**
 * MediaService 实际用到的最小音频元素接口。
 * HTMLAudioElement 天然满足该结构；测试可以注入更轻的替身。
 */
export type MediaAudioElement = {
  src: string;
  currentTime: number;
  readonly duration: number;
  volume: number;
  playbackRate?: number;
  preservesPitch?: boolean;
  readonly paused: boolean;
  readonly ended?: boolean;
  readonly seeking?: boolean;
  readonly error?: { readonly code?: number; readonly message?: string } | null;
  play(): Promise<void> | void;
  pause(): void;
  load?(): void;
  removeAttribute?(name: string): void;
  addEventListener(type: string, listener: EventListener, options?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: string, listener: EventListener, options?: boolean | AddEventListenerOptions): void;
};

export type MediaAudioFactory = () => MediaAudioElement;

export type PlayOptions = {
  /** 本次播放归属哪个区域；省略时沿用快照中已有的 owner。 */
  owner?: MediaOwner;
  /** "preview" 从 previewTimeMs 起播，"start"（默认）从头起播。 */
  start?: "start" | "preview";
};

/** 队列变化监听器：成员、顺序或 currentKey 变化时收到新的不可变队列对象。 */
export type MediaQueueListener = (queue: PlayQueue<MediaTrack>) => void;

const DEFAULT_VOLUME = 1;

function toDurationMs(audio: MediaAudioElement): number {
  const seconds = audio.duration;
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0;
}

function toPositionMs(audio: MediaAudioElement): number {
  const seconds = audio.currentTime;
  return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0;
}

function clampMs(ms: number, durationMs: number): number {
  const lowerBounded = Math.max(0, ms);
  return durationMs > 0 ? Math.min(lowerBounded, durationMs) : lowerBounded;
}

function toVolume(value: number, fallback: number): number {
  if (Number.isNaN(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

function describeFailure(reason: unknown): string {
  if (typeof reason === "string" && reason.length > 0) return reason;
  if (typeof reason === "object" && reason !== null) {
    const name = (reason as { name?: unknown }).name;
    if (typeof name === "string" && name.length > 0) return name;
  }
  return "play-failed";
}

/**
 * 唯一的音频引擎封装：一个实例只持有一个底层音频元素。
 * 不使用 React，可在任何支持 HTMLAudioElement 的 Web 环境直接运行。
 */
export class MediaService {
  private readonly listeners = new Set<MediaListener>();
  private readonly queueListeners = new Set<MediaQueueListener>();
  private readonly createAudio: MediaAudioFactory | null;
  private audio: MediaAudioElement | null = null;
  /** 每次播放/暂停/停止都会递增，异步播放回调只在 token 仍匹配时生效。 */
  private token = 0;
  private volume = DEFAULT_VOLUME;
  private playbackRateValue = 1;
  /** 编辑器 Rate 难度的整体时间倍率：音频实际倍率 = playbackRateValue × timeScaleValue；先不改快照里的 PP 倍率。 */
  private timeScaleValue = 1;
  private preservesPitchValue = true;
  private playModeValue: import("./types").PlayMode = "repeatAll";
  private fadeLevelValue = 1;
  /** 新音源的起播位置（毫秒）；元数据就绪前先记下，loadedmetadata 时再落到元素上。 */
  private pendingSeekMs: number | null = null;
  /** 显式 seek 生效等待 decoder 完成的截止时刻（performance.now 时间轴）；0 表示没有待完成的 seek。 */
  private seekInFlightUntil = 0;
  private snapshot: MediaSnapshot;
  /** 播放队列（不进 MediaSnapshot，由 subscribeQueue 单独通知）；key 固定为 track.id。 */
  private queue: PlayQueue<MediaTrack> = createPlayQueue<MediaTrack>();

  constructor(createAudio?: MediaAudioFactory) {
    this.createAudio = createAudio ?? null;
    this.snapshot = Object.freeze({
      owner: null,
      track: null,
      playing: false,
      positionMs: 0,
      durationMs: 0,
      volume: DEFAULT_VOLUME,
      playbackRate: 1,
      preservesPitch: true,
      error: null,
    });
  }

  subscribe(listener: MediaListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): MediaSnapshot {
    return this.snapshot;
  }

  /**
   * 同一音源内切换来源（例如编辑器里同音频的兄弟/Rate 难度）：只更新 track 元数据（id/名称/rate），
   * 不重载音源、不打断播放与进度；调用方负责用 setTimeScale 同步 Rate 倍率。
   */
  adoptTrack(track: MediaTrack): void {
    const current = this.snapshot.track;
    if (!current) return;
    if (current.id === track.id) {
      this.commit({ ...this.snapshot, track });
      return;
    }
    if ((current.audioUrl ?? "").trim() !== (track.audioUrl ?? "").trim()) return;
    this.syncQueueToTrack(track.id);
    this.commit({ ...this.snapshot, track });
  }

  /**
   * 切换音源并开始播放。每次调用都分配新的 token，旧的 play() 结果会被丢弃。
   * audioUrl 为空时释放当前音源，快照保留该曲目并标记 error = "no-audio"。
   */
  play(track: MediaTrack, opts: PlayOptions = {}): void {
    const token = ++this.token;
    this.syncQueueToTrack(track.id);
    if (token !== this.token) return; // 队列订阅回调里又发起了新操作
    const owner = opts.owner ?? this.snapshot.owner;
    if (owner !== "editor") this.setTimeScale(track.rate ?? 1);
    const preview = track.previewTimeMs;
    const startMs =
      opts.start === "preview" && typeof preview === "number" && Number.isFinite(preview)
        ? Math.max(0, preview) * this.timeScaleValue
        : 0;
    const url = track.audioUrl?.trim() ?? "";

    if (url.length === 0) {
      this.pendingSeekMs = null;
      const previous = this.audio;
      if (previous) {
        try {
          previous.pause();
        } catch {
          /* 元素可能已不可用 */
        }
        this.releaseSource(previous);
      }
      this.commit({ ...this.snapshot, owner, track, playing: false, positionMs: 0, durationMs: 0, error: "no-audio" });
      return;
    }

    const audio = this.ensureAudio();
    this.pendingSeekMs = startMs > 0 ? startMs : null;
    try {
      audio.pause();
    } catch {
      /* 旧音源可能已失效 */
    }
    audio.src = url;
    if (typeof audio.load === "function") audio.load();
    try {
      audio.currentTime = startMs / 1000;
    } catch {
      /* 个别浏览器要等 loadedmetadata 才能定位 */
    }
    this.applyRate(audio);
    this.commit({ owner, track, playing: false, positionMs: startMs, durationMs: 0, volume: this.volume, playbackRate: this.playbackRateValue, preservesPitch: this.preservesPitchValue, error: null });
    if (token !== this.token) return; // 订阅回调里又发起了新操作
    this.startPlayback(audio, token);
  }

  pause(): void {
    this.token++;
    const audio = this.audio;
    if (audio) {
      try {
        audio.pause();
      } catch {
        /* 忽略失效元素 */
      }
      this.commit({ ...this.snapshot, playing: false, positionMs: toPositionMs(audio) });
    } else {
      this.commit({ ...this.snapshot, playing: false });
    }
  }

  /** 正在播放则暂停；否则从当前位置续播（已播完则从头开始）。 */
  toggle(): void {
    if (this.snapshot.playing) {
      this.pause();
      return;
    }
    const audio = this.audio;
    const track = this.snapshot.track;
    const url = track?.audioUrl?.trim() ?? "";
    if (!audio || !track || url.length === 0) return;

    const restartAtEnd = this.snapshot.durationMs > 0 && this.snapshot.positionMs >= this.snapshot.durationMs;
    if (restartAtEnd) {
      this.pendingSeekMs = null;
      try {
        audio.currentTime = 0;
      } catch {
        /* 忽略失效元素 */
      }
    }
    const token = ++this.token;
    this.commit({ ...this.snapshot, positionMs: restartAtEnd ? 0 : this.snapshot.positionMs, error: null });
    if (token !== this.token) return;
    this.startPlayback(audio, token);
  }

  /** 停止播放并清空曲目、进度、错误与 owner；音量保留。 */
  stop(): void {
    this.token++;
    this.pendingSeekMs = null;
    const audio = this.audio;
    if (audio) {
      try {
        audio.pause();
      } catch {
        /* 忽略失效元素 */
      }
      this.releaseSource(audio);
    }
    this.commit({ owner: null, track: null, playing: false, positionMs: 0, durationMs: 0, volume: this.volume, playbackRate: this.playbackRateValue, preservesPitch: this.preservesPitchValue, error: null });
  }

  /** 定位到毫秒位置；已知时长时把目标夹在 [0, duration] 内。 */
  seek(ms: number): void {
    const audio = this.audio;
    if (!audio || this.snapshot.track === null || !Number.isFinite(ms)) return;
    const target = Math.round(clampMs(ms, toDurationMs(audio)));
    const fromMs = toPositionMs(audio);
    try {
      audio.currentTime = target / 1000;
    } catch {
      return;
    }
    this.pendingSeekMs = null; // 显式定位成功后优先于尚未应用的预览起点
    this.seekInFlightUntil = Math.abs(target - fromMs) > 1 ? performance.now() + 1500 : 0;
    this.commit({ ...this.snapshot, positionMs: target });
    if (import.meta.env?.DEV && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("ciel:dev-seek", { detail: target }));
    }
  }

  /** 播放倍率（0.25..4），仅改变试听速度，不改谱面数据。 */
  setPlaybackRate(v: number): void {
    if (!Number.isFinite(v)) return;
    const rate = Math.min(4, Math.max(0.25, v));
    this.playbackRateValue = rate;
    if (this.audio) this.applyRate(this.audio);
    this.commit({ ...this.snapshot, playbackRate: rate });
  }

  /** 编辑器 Rate 难度的时间倍率（0.5..2）：只影响音频元素实际速度（乘在 PP 倍率上），不改快照的 PP 倍率。 */
  setTimeScale(value: number): void {
    if (!Number.isFinite(value)) return;
    const scale = Math.min(2, Math.max(0.5, value));
    if (this.timeScaleValue === scale) return;
    this.timeScaleValue = scale;
    if (this.audio) this.applyRate(this.audio);
  }

  getTimeScale(): number {
    return this.timeScaleValue;
  }

  /** 变速试听时是否保持音高（true = 不变调）。 */
  setPreservesPitch(value: boolean): void {
    this.preservesPitchValue = value;
    if (this.audio) this.applyRate(this.audio);
    this.commit({ ...this.snapshot, preservesPitch: value });
  }

  private applyRate(audio: MediaAudioElement): void {
    try {
      audio.playbackRate = this.playbackRateValue * this.timeScaleValue;
      audio.preservesPitch = this.preservesPitchValue;
      const legacy = audio as MediaAudioElement & { webkitPreservesPitch?: boolean; mozPreservesPitch?: boolean };
      legacy.webkitPreservesPitch = this.preservesPitchValue;
      legacy.mozPreservesPitch = this.preservesPitchValue;
    } catch { /* ignore */ }
  }

  /** 保存 0..1 的音量（越界夹紧，NaN 保持原值），并同步到当前音频元素。 */
  setVolume(v: number): void {
    const volume = toVolume(v, this.volume);
    this.volume = volume;
    const audio = this.audio;
    if (audio) {
      try {
        audio.volume = toVolume(volume * this.fadeLevelValue, volume);
      } catch {
        /* 忽略失效元素 */
      }
    }
    this.commit({ ...this.snapshot, volume });
  }

  /** 主界面淡入淡出用的音量系数（0..1），不改变持久/显示音量。 */
  setFadeLevel(level: number): void {
    const l = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 1;
    this.fadeLevelValue = l;
    const audio = this.audio;
    if (audio) {
      try { audio.volume = toVolume(this.volume * l, this.volume); } catch { /* 忽略失效元素 */ }
    }
  }

  /**
   * 宣告某个区域接管媒体：当前 owner 不同且正在播放时先暂停，再更新 owner。
   * 暂停保留当前曲目供界面展示。
   */
  requestFocus(owner: MediaOwner): void {
    if (this.snapshot.owner === owner) return;
    if (this.snapshot.playing) this.pause();
    this.commit({ ...this.snapshot, owner });
  }

  /** 当前 owner 主动交还控制权：只在匹配时暂停并清空 owner，曲目仍保留展示。 */
  releaseFocus(owner: MediaOwner): void {
    if (this.snapshot.owner !== owner) return;
    if (this.snapshot.playing) this.pause();
    this.commit({ ...this.snapshot, owner: null });
  }

  // ---- 控制权与场景流转 ----

  /**
   * 只更新 owner：不暂停、不播放、不改曲目/进度/音量/错误，也不递增 token（挂起的 play() 仍会照常确认）。
   * 快照其他字段完全不变；owner 与当前相同则不通知。传 null 表示暂时无人持有。
   */
  setOwner(owner: MediaOwner | null): void {
    this.commit({ ...this.snapshot, owner });
  }

  /** setOwner 的语义化别名：把控制权交接给 owner，不中断音频（用于 owner 变了但音源、进度都不应变的交接）。 */
  handoff(owner: MediaOwner): void {
    this.setOwner(owner);
  }

  /** 进入编辑器：先暂停当前播放，再把 owner 设为 "editor"；保留 track/positionMs/error。规则见 media/scenes.ts。 */
  enterEditor(): void {
    scenes.enterEditor(this);
  }

  /** 退出编辑器回曲库：播放中则只交接 owner；暂停且有音源则从预览点起播；无音源则不播放。规则见 media/scenes.ts。 */
  exitEditor(): void {
    scenes.exitEditor(this);
  }

  // ---- 播放队列（与主快照相互独立；队列变化不写进 MediaSnapshot） ----

  /** 当前播放队列（不可变只读对象，items + indexByKey + currentKey）。key 固定为 track.id。 */
  getQueue(): PlayQueue<MediaTrack> {
    return this.queue;
  }

  /** 订阅队列变化（成员、顺序或 currentKey 变化时以新队列对象回调）；返回退订函数。 */
  subscribeQueue(listener: MediaQueueListener): () => void {
    this.queueListeners.add(listener);
    return () => {
      this.queueListeners.delete(listener);
    };
  }

  /**
   * 用新列表/队列替换播放队列（不播放，不改当前曲目、owner 与音频）。
   * - 传 readonly MediaTrack[]：单次遍历去重（同 id 保留首次出现）并建 Map。
   *   currentId 给出时以它为准（不在队列 → currentKey = null）；省略时自动取快照里当前 track?.id（不在新队列 → null）。
   * - 传 PlayQueue<MediaTrack>（通常来自 media/queue.ts 纯函数）：直接使用；仅当提供 currentId 时重设 currentKey。
   * - 队列条目的 key 必须是 track.id（MediaService 内部固定按 id 同步当前项）。
   */
  setQueue(input: readonly MediaTrack[] | PlayQueue<MediaTrack>, currentId?: string | null): void {
    if (Array.isArray(input)) {
      const next = createPlayQueue(input as readonly MediaTrack[]);
      this.commitQueue(withQueueCurrent(next, currentId !== undefined ? currentId : this.snapshot.track?.id ?? null));
      return;
    }
    const queue = input as PlayQueue<MediaTrack>;
    this.commitQueue(currentId !== undefined ? withQueueCurrent(queue, currentId) : queue);
  }

  /**
   * 去重加队首：把 track 放到队首，同 id 旧条目移除；不播放、不改快照，也不改 currentKey（若移动的是当前曲目，它仍是当前项）。
   * O(n)：顺序改变必须重建 items 与下标表。
   */
  enqueueFront(track: MediaTrack): void {
    this.commitQueue(pushQueueFront(this.queue, track));
  }

  /**
   * 从队列播放指定曲目：已在队列 → 用传入 track 刷新该条目（替换同 id 对象）；不在 → 去重放到队首。
   * 把 currentKey 定位到 track.id，再 play(track, { owner: opts.owner ?? "library", start: opts.start ?? "start" })。
   * 无音源同样交给 play()：快照为 playing=false、error="no-audio"，不会另找替代音源。
   */
  playFromQueue(track: MediaTrack, opts: PlayOptions = {}): void {
    const next = this.queue.indexByKey.has(track.id)
      ? updateQueueItem(this.queue, track)
      : pushQueueFront(this.queue, track);
    this.commitQueue(withQueueCurrent(next, track.id));
    this.play(track, { owner: opts.owner ?? "library", start: opts.start ?? "start" });
  }

  /**
   * 在内部队列上环形步进并播放：next = 当前项的后一项（队尾→队首）；previous = 前一项（队首→队尾）。
   * 当前项缺失或不在队列时：next 从队首、previous 从队尾；空队列直接返回（不播放、不改快照）。
   * 步进本身 O(1)（Map 下标 + 取模）；owner 默认 "library"、start 默认 "start"，可用 opts 覆盖。
   */
  stepQueue(direction: QueueDirection, opts: PlayOptions = {}): void {
    const items = this.queue.items;
    if (!items.length) return;
    const dir = direction === "next" ? 1 : -1;
    const currentIndex = this.queue.currentKey !== null ? this.queue.indexByKey.get(this.queue.currentKey) ?? -1 : -1;
    const from = currentIndex >= 0 ? currentIndex : (direction === "next" ? -1 : items.length);
    const index = this.findDistinctStep(from, dir, this.playModeValue !== "sequential");
    if (index < 0) return;
    const item = items[index];
    this.commitQueue(withQueueCurrent(this.queue, this.queue.keyOf(item)));
    this.play(item, { owner: opts.owner ?? "library", start: opts.start ?? "start" });
  }

  /** 播放模式：顺序 / 单曲循环 / 列表循环。 */
  getPlayMode(): import("./types").PlayMode { return this.playModeValue; }
  setPlayMode(mode: import("./types").PlayMode): void { this.playModeValue = mode; }

  /** 音频身份：同一个 MP3 文件（同一 audioUrl）视为同一首，顺序/循环切歌时不再选它。 */
  private audioKeyOf(track: MediaTrack | null): string | null {
    if (!track) return null;
    const url = (track.audioUrl ?? "").trim();
    return url !== "" ? url : "id:" + track.id;
  }
  /** 从 from 按方向找下一首与当前音频不同的曲目；wrap=false 到边界即停。 */
  private findDistinctStep(from: number, direction: 1 | -1, wrap: boolean): number {
    const items = this.queue.items; const count = items.length; if (!count) return -1;
    const currentKey = this.audioKeyOf(this.snapshot.track);
    for (let step = 1; step <= count; step++) {
      const raw = from + direction * step;
      const index = wrap ? ((raw % count) + count) % count : raw;
      if (index < 0 || index >= count) break;
      const candidate = items[index];
      const key = this.audioKeyOf(candidate);
      if (currentKey !== null && key === currentKey) continue;
      return index;
    }
    return -1;
  }
  /** 当前实时播放位置（毫秒）：播放中直接读音频元素的 currentTime，变速时不会被外推与事件回包来回拉扯。 */
  getLivePositionMs(): number {
    const audio = this.audio;
    if (audio?.seeking) return this.snapshot.positionMs;
    if (audio && !audio.paused) {
      const ms = toPositionMs(audio);
      if (Number.isFinite(ms)) return ms;
    }
    return this.snapshot.positionMs;
  }

  /** 是否有一次显式 seek 仍在等待 decoder 落地（带 1.5s 兜底，避免 seeked 丢失时永远卡住）。 */
  isSeekInFlight(): boolean {
    if (this.seekInFlightUntil > 0 && performance.now() >= this.seekInFlightUntil) this.seekInFlightUntil = 0;
    return this.seekInFlightUntil > 0;
  }

  /** 下一首：stepQueue("next") 的快捷方式。 */
  next(opts: PlayOptions = {}): void {
    this.stepQueue("next", opts);
  }

  /** 上一首：stepQueue("previous") 的快捷方式。 */
  previous(opts: PlayOptions = {}): void {
    this.stepQueue("previous", opts);
  }

  /** 解绑当前音频元素并清空状态；之后仍可再次 play（会重新创建元素）。 */
  dispose(): void {
    this.token++;
    this.pendingSeekMs = null;
    const audio = this.audio;
    if (audio) {
      this.unbind(audio);
      try {
        audio.pause();
      } catch {
        /* 忽略失效元素 */
      }
      this.releaseSource(audio);
      this.audio = null;
    }
    this.commit({ owner: null, track: null, playing: false, positionMs: 0, durationMs: 0, volume: this.volume, playbackRate: this.playbackRateValue, preservesPitch: this.preservesPitchValue, error: null });
    this.commitQueue(createPlayQueue<MediaTrack>());
  }

  // ---- 音频事件 ----

  private readonly onTimeUpdate = (): void => {
    const audio = this.audio;
    if (!audio || this.snapshot.track === null) return;
    this.commit({ ...this.snapshot, positionMs: toPositionMs(audio), durationMs: toDurationMs(audio) });
  };

  private readonly onLoadedMetadata = (): void => {
    const audio = this.audio;
    if (!audio) return;
    const durationMs = toDurationMs(audio);
    let positionMs = this.snapshot.positionMs;
    if (this.pendingSeekMs !== null) {
      const target = clampMs(this.pendingSeekMs, durationMs);
      this.pendingSeekMs = null;
      try {
        audio.currentTime = target / 1000;
      } catch {
        /* 元数据刚就绪，保持快照进度即可 */
      }
      positionMs = Math.round(target);
    }
    this.commit({ ...this.snapshot, positionMs, durationMs });
  };

  private readonly onDurationChange = (): void => {
    const audio = this.audio;
    if (!audio || this.snapshot.track === null) return;
    this.commit({ ...this.snapshot, durationMs: toDurationMs(audio) });
  };

  private readonly onPlay = (): void => {
    const audio = this.audio;
    if (!audio || audio.paused) return; // 迟到的旧 play 事件
    this.commit({ ...this.snapshot, playing: true, error: null });
  };

  private readonly onPause = (): void => {
    const audio = this.audio;
    if (!audio) return;
    // 始终读取元素的实时状态，迟到的旧 pause/play 事件就不会写反快照。
    this.commit({ ...this.snapshot, playing: !audio.paused, positionMs: toPositionMs(audio) });
  };

  private readonly onEnded = (): void => {
    const audio = this.audio;
    if (!audio || audio.ended === false || !this.snapshot.track) return; // 切歌后旧 ended 可能迟到
    const current = this.snapshot.track;
    const owner = this.snapshot.owner ?? "library";
    // 编辑器内只播当前谱面：播完停在曲末，绝不自动下一首或重播（否则队列/页面会跟着串台）。
    if (owner === "editor") {
      const durationMs = toDurationMs(audio);
      this.commit({
        ...this.snapshot,
        playing: false,
        positionMs: durationMs > 0 ? durationMs : this.snapshot.durationMs,
        durationMs,
      });
      return;
    }
    if (this.playModeValue === "repeatOne" && current) {
      this.play(current, { owner, start: "start" });
      return;
    }
    const from = this.queue.currentKey !== null ? this.queue.indexByKey.get(this.queue.currentKey) ?? -1 : -1;
    const nextIndex = this.findDistinctStep(from, 1, this.playModeValue === "repeatAll");
    // 队列里只有当前音源时，保留当前难度并从头重播。
    if (nextIndex < 0 && this.playModeValue === "repeatAll" && current && this.queue.items.length > 0) {
      this.play(current, { owner, start: "start" });
      return;
    }
    if (nextIndex >= 0) {
      const nextTrack = this.queue.items[nextIndex];
      if (nextTrack) {
        this.commitQueue(withQueueCurrent(this.queue, this.queue.keyOf(nextTrack)));
        this.play(nextTrack, { owner, start: "start" });
        return;
      }
    }
    const durationMs = toDurationMs(audio);
    this.commit({
      ...this.snapshot,
      playing: false,
      positionMs: durationMs > 0 ? durationMs : this.snapshot.durationMs,
      durationMs,
    });
  };

  private readonly onError = (): void => {
    const audio = this.audio;
    if (!audio) return;
    const mediaError = audio.error;
    if (!mediaError) return; // 切换音源后迟到的旧 error 事件
    const message = mediaError.message || (typeof mediaError.code === "number" ? `media-error-${mediaError.code}` : "media-error");
    this.commit({ ...this.snapshot, playing: false, error: message });
  };

  private readonly onSeeked = (): void => {
    this.seekInFlightUntil = 0;
    const audio = this.audio;
    if (!audio || this.snapshot.track === null) return;
    this.commit({ ...this.snapshot, positionMs: toPositionMs(audio) });
  };

  // ---- 内部辅助 ----

  private ensureAudio(): MediaAudioElement {
    const existing = this.audio;
    if (existing) return existing;
    const audio: MediaAudioElement = this.createAudio ? this.createAudio() : new Audio();
    audio.volume = toVolume(this.volume * this.fadeLevelValue, this.volume);
    audio.addEventListener("timeupdate", this.onTimeUpdate);
    audio.addEventListener("loadedmetadata", this.onLoadedMetadata);
    audio.addEventListener("durationchange", this.onDurationChange);
    audio.addEventListener("play", this.onPlay);
    audio.addEventListener("pause", this.onPause);
    audio.addEventListener("ended", this.onEnded);
    audio.addEventListener("error", this.onError);
    audio.addEventListener("seeked", this.onSeeked);
    this.audio = audio;
    return audio;
  }

  private unbind(audio: MediaAudioElement): void {
    audio.removeEventListener("timeupdate", this.onTimeUpdate);
    audio.removeEventListener("loadedmetadata", this.onLoadedMetadata);
    audio.removeEventListener("durationchange", this.onDurationChange);
    audio.removeEventListener("play", this.onPlay);
    audio.removeEventListener("pause", this.onPause);
    audio.removeEventListener("ended", this.onEnded);
    audio.removeEventListener("error", this.onError);
    audio.removeEventListener("seeked", this.onSeeked);
  }

  /** 让元素脱离旧资源，避免继续缓冲或从内存里残留音轨。 */
  private releaseSource(audio: MediaAudioElement): void {
    try {
      if (typeof audio.removeAttribute === "function") audio.removeAttribute("src");
      else audio.src = "";
      if (typeof audio.load === "function") audio.load();
    } catch {
      /* 元素可能已被浏览器销毁 */
    }
  }

  /** 发起底层播放：同步抛错与异步拒绝都收敛为快照里的 error，不向外泄漏未处理的 rejection。 */
  private startPlayback(audio: MediaAudioElement, token: number): void {
    this.applyRate(audio);
    let request: Promise<void> | void;
    try {
      request = audio.play();
    } catch (error) {
      this.failPlayback(token, error);
      return;
    }
    if (request && typeof request.then === "function") {
      request.then(
        () => this.confirmPlayback(token),
        (error: unknown) => this.failPlayback(token, error),
      );
    }
  }

  private confirmPlayback(token: number): void {
    if (token !== this.token) return;
    this.commit({ ...this.snapshot, playing: true, error: null });
  }

  private failPlayback(token: number, reason: unknown): void {
    if (token !== this.token) return; // 被新一轮 play/pause/stop 取代的旧请求
    this.commit({ ...this.snapshot, playing: false, error: describeFailure(reason) });
  }

  /** 只有字段真的变了才换快照对象并通知；监听器之间互相隔离。 */
  private commit(next: MediaSnapshot): void {
    const previous = this.snapshot;
    if (
      previous.owner === next.owner &&
      previous.track === next.track &&
      previous.playing === next.playing &&
      previous.positionMs === next.positionMs &&
      previous.durationMs === next.durationMs &&
      previous.volume === next.volume &&
      previous.playbackRate === next.playbackRate &&
      previous.preservesPitch === next.preservesPitch &&
      previous.error === next.error
    ) {
      return;
    }
    this.snapshot = Object.freeze(next);
    const listeners = Array.from(this.listeners);
    for (const listener of listeners) {
      try {
        listener(this.snapshot);
      } catch (error) {
        console.error("[media] listener failed", error);
      }
    }
  }

  /**
   * 把队列 currentKey 对齐到正在播放（或将展示）的曲目：在队列里就指向它，不在就清空。
   * 直接 play(track) 未经队列时也能让 prev/next 从正确的位置出发；currentKey 已一致时 O(1) 返回。
   */
  private syncQueueToTrack(trackId: string): void {
    const queue = this.queue;
    if (queue.currentKey === trackId) return;
    const nextKey = queue.indexByKey.has(trackId) ? trackId : null;
    if (queue.currentKey === nextKey) return;
    this.commitQueue({ ...queue, currentKey: nextKey });
  }

  /** 换个队列对象才通知；单个监听器抛错不影响其它监听器与媒体状态。 */
  private commitQueue(next: PlayQueue<MediaTrack>): void {
    if (next === this.queue) return;
    this.queue = next;
    const listeners = Array.from(this.queueListeners);
    for (const listener of listeners) {
      try {
        listener(this.queue);
      } catch (error) {
        console.error("[media] queue listener failed", error);
      }
    }
  }
}
