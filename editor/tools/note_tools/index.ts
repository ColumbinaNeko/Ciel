import { registerTool } from "../base";
import { NoteToolsPanel } from "./NoteToolsPanel";

export const noteToolsTool = { id: "note_tools", title: "Note Tools", panel: NoteToolsPanel };
export function registerNoteToolsTool(): void { registerTool(noteToolsTool); }
export { NoteToolsPanel } from "./NoteToolsPanel";
