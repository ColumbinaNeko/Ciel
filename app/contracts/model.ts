/** Shared, UI-agnostic library model contract. */
export type SongDiff = {
  peakBpm?: number | null; spanMs?: number | null;
  rate?: number;
  /** 由「创建 Rate」生成的草稿身份：改名后仍用它判断草稿是否已并入项目（C8）。 */
  draftId?: string;
  file: string; name: string; keys: number; od: number; hp: number;
  audio?: string | null; bg?: string | null; bpm?: number | null; previewTimeMs?: number | null;
};
export type SongSetDesign = {
  /** 设计页替换资源时的原始文件名（set 级）；URL/字节都放 set.cover / set.audio / design.video data URL。 */
  audioName?: string | null;
  bgName?: string | null;
  video?: string | null;
  videoName?: string | null;
  videoOffsetMs?: number;
};

/** 谱面集来源：library 绑定一个曲库根指纹（可原地写回）；local 是浏览器本地项目（只进本地存储）。 */
export type SetSource = { kind: "library"; libraryId: string } | { kind: "local" };

export type SongSet = {
  folder: string; title: string; artist: string; creator: string;
  cover: string | null; audio: string | null; updated: number; bpm?: number | null; diffs: SongDiff[];
  design?: SongSetDesign | null;
  /** 运行时来源（不来自 Rust 扫描 / 不落入曲库）；缺省按 local 处理，避免来源不明时误写回原曲库。 */
  source?: SetSource;
};
export type Diff = SongDiff;
