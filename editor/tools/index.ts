import { registerRateTool, rateTool } from "./rates";
import { registerNoteToolsTool, noteToolsTool } from "./note_tools";
import { registerMapCheckTool, mapCheckTool } from "./map_check";

export * from "./base";
export { rateTool, noteToolsTool, mapCheckTool, registerRateTool, registerNoteToolsTool, registerMapCheckTool };

/** Register the built-in editor tools once. */
export function registerBuiltinTools(): void {
  registerRateTool();
  registerNoteToolsTool();
  registerMapCheckTool();
}
