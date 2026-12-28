import { registerTool, type ToolPanelProps } from "../base";
import { RateChangerPanel } from "./RateChangerPanel";

/** Rate tool: panel is mounted inside the editor sidebar. */
export const rateTool = {
  id: "rates",
  title: "Rate",
  panel: ({ open, context }: ToolPanelProps) => (
    <RateChangerPanel open={open} difficultyName={context.difficultyName} bpm={context.bpm} rateScale={context.rateScale} existingNames={context.existingNames} onCreate={context.onCreateRate} onPreviewChange={context.onRatePreview} audioRateSupported />
  ),
};

export function registerRateTool(): void {
  registerTool(rateTool);
}

export { RateChangerPanel } from "./RateChangerPanel";
