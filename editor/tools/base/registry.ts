import type { EditorTool } from "./types";

const registry = new Map<string, EditorTool>();

export function registerTool(tool: EditorTool): void {
  registry.set(tool.id, tool);
}

export function getTool(id: string): EditorTool | undefined {
  return registry.get(id);
}

export function listTools(): EditorTool[] {
  return [...registry.values()];
}
