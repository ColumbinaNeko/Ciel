import type { PlayOptions } from "./MediaService";
import type { MediaOwner, MediaSnapshot, MediaTrack } from "./types";

/** 场景流转规则需要的最小媒体能力；MediaService 完整实现它，测试可注入轻量替身。 */
export type SceneMedia = {
  getSnapshot(): MediaSnapshot;
  pause(): void;
  play(track: MediaTrack, opts?: PlayOptions): void;
  /** 只改 owner，不暂停、不改音源/进度。 */
  handoff(owner: MediaOwner): void;
};

/**
 * 进入编辑器：总是先 pause()（作废未完成的 play() 启动并同步实时进度），再把 owner 设为 editor。
 * track、positionMs、error 保留；结果 playing=false、owner=editor、track 不变。重复调用幂等。
 */
export function enterEditor(media: SceneMedia): void {
  media.pause();
  media.handoff("editor");
}

/**
 * 退出编辑器回曲库：只把 owner 交回 library，播放状态、进度、音源原样继承 ——
 * 编辑器里在播就继续播，暂停就保持暂停在同一位置，不自动起播预览、不换源、不重新加载。
 */
export function exitEditor(media: SceneMedia): void {
  media.handoff("library");
}
