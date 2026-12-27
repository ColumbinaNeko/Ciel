/** Shared, UI-agnostic library model contract. */
export type SongDiff = {
  rate?: number;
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

export type SongSet = {
  folder: string; title: string; artist: string; creator: string;
  cover: string | null; audio: string | null; updated: number; bpm?: number | null; diffs: SongDiff[];
  design?: SongSetDesign | null;
};
export type Diff = SongDiff;
