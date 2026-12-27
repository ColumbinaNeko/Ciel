import { STORAGE_KEYS, readStorage, writeJSON } from "../../app/storage";
/** Locally saved note presets (my own patterns): one list in localStorage, same shape on web and desktop. */
import type { PatternNote } from "./patterns";

export type LocalPreset = {
  /** Hash of key count + pattern geometry; saving the same pattern again replaces the old entry. */
  id: string;
  name: string;
  keyCount: number;
  description: string;
  tags: string[];
  pattern: PatternNote[];
  createdAt: number;
};

export type LocalPresetInput = {
  name: string;
  keyCount: number;
  description?: string;
  tags?: string[];
  pattern: PatternNote[];
};

const LIMIT = 500;

function hashText(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Stable id of a pattern: geometry only, so hitsound edits do not split the entry. */
export function patternId(pattern: readonly PatternNote[], keyCount: number): string {
  return hashText(JSON.stringify([keyCount, pattern.map((n) => [n.column, Math.round(n.startTime), n.endTime === undefined ? null : Math.round(n.endTime)])]));
}

function cleanPreset(value: unknown): LocalPreset | null {
  if (!value || typeof value !== "object") return null;
  const p = value as Partial<LocalPreset>;
  if (typeof p.id !== "string" || typeof p.name !== "string" || !Array.isArray(p.pattern)) return null;
  return {
    id: p.id,
    name: p.name,
    keyCount: typeof p.keyCount === "number" && p.keyCount > 0 ? Math.round(p.keyCount) : 4,
    description: typeof p.description === "string" ? p.description : "",
    tags: Array.isArray(p.tags) ? p.tags.filter((x): x is string => typeof x === "string") : [],
    pattern: p.pattern as PatternNote[],
    createdAt: typeof p.createdAt === "number" ? p.createdAt : 0,
  };
}

export function listLocalPresets(): LocalPreset[] {
  const raw = readStorage(STORAGE_KEYS.presets);
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(cleanPreset).filter((x): x is LocalPreset => x !== null) : [];
  } catch {
    return [];
  }
}

function writeLocalPresets(presets: LocalPreset[]): void {
  writeJSON(STORAGE_KEYS.presets, presets.slice(0, LIMIT));
}

/** Save (or replace) a preset. Throws an Error with a user-readable message when invalid. */
export function saveLocalPreset(input: LocalPresetInput): LocalPreset {
  const name = input.name.trim();
  if (!name) throw new Error("presets.errorName");
  if (!input.pattern.length) throw new Error("presets.errorEmpty");
  const preset: LocalPreset = {
    id: patternId(input.pattern, input.keyCount),
    name,
    keyCount: input.keyCount,
    description: input.description?.trim() ?? "",
    tags: (input.tags ?? []).map((tag) => tag.trim()).filter(Boolean).slice(0, 8),
    pattern: input.pattern.map((n) => ({ ...n })),
    createdAt: Date.now(),
  };
  const rest = listLocalPresets().filter((entry) => entry.id !== preset.id);
  writeLocalPresets([preset, ...rest]);
  return preset;
}

export function deleteLocalPreset(id: string): void {
  writeLocalPresets(listLocalPresets().filter((entry) => entry.id !== id));
}
