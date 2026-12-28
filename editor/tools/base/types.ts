import type { ComponentType } from "react";

/** 变速工具的试听状态：只在面板打开时接管播放，关闭后归还给底部速度控件。 */
export type RatePreview = { rate: number; keepPitch: boolean };

/** Context handed to each editor tool by the tool host. */
export type ToolContext = {
  difficultyName: string;
  bpm: number;
  /** Rate 面板：当前难度的累计倍率（名称预览用：输入倍率 × 已有倍率）。 */
  rateScale?: number;
  existingNames?: readonly string[];
  /** Rate tool: create an in-memory rated difficulty. */
  onCreateRate?: (rate: number) => string | null;
  /** Rate tool: hand its preview rate/pitch to the editor instead of writing media directly. */
  onRatePreview?: (preview: RatePreview | null) => void;
};

export type ToolPanelProps = {
  open: boolean;
  context: ToolContext;
};

export type EditorTool = {
  id: string;
  title: string;
  panel: ComponentType<ToolPanelProps>;
};
