import type { DifficultyClip, NoteClip } from "../../state/clipboardStore";
import { useT } from "../../state/index";
/** 剪贴板条目的标题行（难度 / 选区）。 */
export function DifficultyClipLabel({ clip, detailed = false }: { clip: NoteClip | DifficultyClip; detailed?: boolean }) {
  const t = useT();
  if (clip.kind === "difficulty") return <span className="truncate text-xs font-medium text-slate-200">{clip.difficulty.name}</span>;
  return <span className="truncate text-xs text-slate-300">{detailed ? t("editor.selected", { count: clip.notes.length }) : clip.notes.length + " notes"}</span>;
}
