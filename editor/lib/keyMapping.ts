/** 改键数时的列映射：按列中心等比例映射到新键数（保留中间/对称关系，落点取最近列）。 */
import type { ManiaNote } from "../types";

export function remapColumn(column: number, fromKeys: number, toKeys: number): number {
  const from = Math.max(1, Math.round(fromKeys));
  const to = Math.max(1, Math.round(toKeys));
  if (from === to) return column;
  return Math.min(to - 1, Math.max(0, Math.round(((column + 0.5) * to) / from - 0.5)));
}

export function remapNoteColumns(notes: readonly ManiaNote[], fromKeys: number, toKeys: number): ManiaNote[] {
  if (fromKeys === toKeys) return [...notes];
  return notes.map((note) => {
    const column = remapColumn(note.column, fromKeys, toKeys);
    return column === note.column ? note : { ...note, column };
  });
}

/** .osu 的 x → 列号：与解析器同一个公式；写回后重新解析应得到同一列。 */
export function columnFromX(x: number, keys: number): number {
  const k = Math.max(1, Math.round(keys));
  return Math.min(k - 1, Math.max(0, Math.floor((x * k) / 512)));
}
