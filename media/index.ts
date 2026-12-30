import { MediaService } from "./MediaService";

export type { MediaListener, MediaOwner, MediaSnapshot, MediaTrack } from "./types";
export type { MediaAudioElement, MediaAudioFactory, MediaQueueListener, PlayOptions } from "./MediaService";
export { MediaService };

/** 场景流转规则（进入/退出编辑器）；MediaService 上也有同名实例方法。 */
export { enterEditor, exitEditor } from "./scenes";
export type { SceneMedia } from "./scenes";

/** 不可变播放队列纯函数：步进 O(1)（Map 下标 + 取模），去重加队首 O(n)。 */
export {
  createPlayQueue,
  getQueueCurrent,
  pushQueueFront,
  stepQueueItem,
  updateQueueItem,
  withQueueCurrent,
} from "./queue";
export type { PlayQueue, QueueDirection, QueueStep } from "./queue";

/** 全站共享的默认播放器；底层音频元素在首次播放时才创建，import 本身没有 DOM 副作用。 */
export const media = new MediaService();

export { decodeWaveform, releaseWaveform, waveformBucketAt } from "./waveform";
export type { WaveformData, WaveformConsumer } from "./waveform";
