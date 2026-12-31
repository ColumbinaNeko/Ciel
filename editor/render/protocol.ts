/** 主线程 ↔ 视频编码 worker 的消息协议。 */
import type { CardInfo } from "./cards";
import type { PlayfieldRenderSpec } from "./maniaFrame";

export type PlayfieldSpecPayload = Omit<PlayfieldRenderSpec, "width" | "height" | "background" | "info" | "accent" | "startMs">;

export const profiles = {
  avc: { extension: "mp4", audio: "aac", label: "MP4 · H.264 / AAC" },
  hevc: { extension: "mp4", audio: "aac", label: "MP4 · H.265 / AAC" },
  vp9: { extension: "webm", audio: "opus", label: "WebM · VP9 / Opus" },
} as const;

export type EncodingOptions = { codec: keyof typeof profiles; fast: boolean };

export type EncodeRequest = EncodingOptions & {
  width: number;
  height: number;
  fps: number;
  startMs: number;
  bodyMs: number;
  introMs: number;
  outroMs: number;
  spec: PlayfieldSpecPayload;
  /** 已按输出尺寸 cover 好的正片背景（可含模糊）；null 表示纯底色。 */
  bodyBackground: ImageBitmap | null;
  /** 片头/片尾的模糊压暗曲绘底。 */
  cardBackground: ImageBitmap | null;
  info: CardInfo;
  /** "r,g,b" */
  accent: string;
  audio: { channels: Float32Array[]; sampleRate: number } | null;
  software: boolean;
  videoBitrate: number;
  audioBitrate: number;
};

export type EncodeErrorCode =
  | "webcodecs-unavailable"
  | "video-codec-unavailable"
  | "audio-codec-unavailable"
  | "canvas-unavailable"
  | "encode-failed";

export type EncodeMessage =
  | { type: "progress"; frame: number; total: number; hardware: boolean; preview?: ImageBitmap }
  | { type: "chunk"; data: Uint8Array; position: number }
  | { type: "done"; bytes: number }
  | { type: "error"; code: EncodeErrorCode; detail?: string; retry?: boolean };

export type ProbeRequest = Pick<EncodeRequest, "width" | "height" | "fps" | "codec" | "videoBitrate" | "audioBitrate"> & { probe: true };
export type EncodeStart = { type: "start"; request: EncodeRequest | ProbeRequest };
