import type { ManiaNote } from "../types";
import { hasNoteCollisions } from "./noteCollision";
export type LaneSwap = { kind: "swap"; displaced: ManiaNote[] } | { kind: "blocked"; stuck: ManiaNote[] };
const endOf = (n: ManiaNote) => (n.endTime !== undefined && n.endTime > n.startTime ? n.endTime : n.startTime);
/** 拖到别列时，找出挡路音符：让它们换到被拖音符原来所在的列；会再次碰撞则返回 blocked。 */
export function laneSwapFor(notes: ManiaNote[], moved: ManiaNote[], colDelta: number): LaneSwap | null {
  if (colDelta === 0 || !moved.length) return null;
  const movedById = new Map(moved.map((n) => [n.id, n]));
  let matched = 0;
  for (const before of notes) {
    const after = movedById.get(before.id);
    if (!after) continue;
    matched++;
    if (after.column !== before.column + colDelta || after.startTime !== before.startTime || (after.endTime ?? undefined) !== (before.endTime ?? undefined)) return null;
  }
  if (matched !== moved.length) return null;
  const others = notes.filter((n) => !movedById.has(n.id));
  const inTheWay = others.filter((o) => moved.some((m) => m.column === o.column && (m.startTime === o.startTime || (m.startTime < endOf(o) && o.startTime < endOf(m)))));
  if (!inTheWay.length) return null;
  const displaced = inTheWay.map((n) => ({ ...n, column: n.column - colDelta }));
  const staying = others.filter((n) => !inTheWay.includes(n));
  if (!hasNoteCollisions([...staying, ...moved, ...displaced])) return { kind: "swap", displaced };
  const stuck = displaced.filter((d) => [...staying, ...moved].some((o) => o.column === d.column && (o.startTime === d.startTime || (o.startTime < endOf(o) && d.startTime < endOf(o)))));
  return { kind: "blocked", stuck: stuck.length ? inTheWay : inTheWay };
}
