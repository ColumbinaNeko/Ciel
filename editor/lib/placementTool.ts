import { STORAGE_KEYS, readStorage, writeStorage } from "../../app/storage";
export type PlacementTool = "note" | "hold";
export type EditorTool = PlacementTool | "select";

const NOTE = "note" as const;
const HOLD = "hold" as const;
const SELECT = "select" as const;

export function loadPlacementTool(): PlacementTool {
  return readStorage(STORAGE_KEYS.placementTool) === NOTE ? NOTE : HOLD;
}

export function savePlacementTool(tool: PlacementTool): void {
  writeStorage(STORAGE_KEYS.placementTool, tool);
}

export function toggleSelectTool(tool: EditorTool, lastPlacement: PlacementTool): EditorTool {
  return tool === SELECT ? lastPlacement : SELECT;
}

export function togglePlacementTool(tool: EditorTool, lastPlacement: PlacementTool): PlacementTool {
  const base = tool === SELECT ? lastPlacement : tool;
  return base === NOTE ? HOLD : NOTE;
}