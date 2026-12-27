import { snapTime, stepToSnap } from "../lib/timing";
import type { ManiaNote, SnapDivisor, TimingPoint } from "../types/index";
import type { MoveDragState } from "./editorTypes";

/*
 * 指针手势里的纯决策：取消时要清理什么、松手时要提交什么。
 * 组件负责持有可变引用、捕获指针并执行这些函数给出的结论。
 */

/** 指针被系统取消后应执行的动作。 */
export type PointerCancelAction =
  /** 鼠标丢了正在捕获的框选：只结束框选。 */
  | "end-box-select"
  /** 什么都不用做（鼠标并没有捕获框选）。 */
  | "ignore"
  /** 手指或笔：结束所有进行中的触摸手势。 */
  | "end-touch";

export function pointerCancelAction(
  pointerType: string,
  boxSelectCaptured: boolean,
): PointerCancelAction {
  if (pointerType !== "mouse") return "end-touch";
  return boxSelectCaptured ? "end-box-select" : "ignore";
}

/**
 * 按原始位移平移音符，不对齐网格：普通音符仍是普通音符，长条尾巴长度不变。
 * 返回新对象，传入的音符或选区快照不会被改。
 */
export function movedNoteRaw<T extends Pick<ManiaNote, "column" | "startTime" | "endTime">>(
  note: T,
  move: Pick<MoveDragState, "colDelta" | "timeDelta">,
): T & Pick<ManiaNote, "endTime"> {
  const shifted = {
    ...note,
    column: note.column + move.colDelta,
    startTime: note.startTime + move.timeDelta,
  };
  return {
    ...shifted,
    endTime: note.endTime === undefined ? undefined : note.endTime + move.timeDelta,
  };
}

/** 移动音符时要对齐的节拍信息。 */
export type MoveSnapTiming = {
  timingPoints: TimingPoint[];
  snapDivisor: SnapDivisor;
};

/**
 * 一次移动最终落到的位置：轨道与时间位移总是生效；只要在时间上动过，
 * 头尾都要吸附到网格。如果尾巴吸到了头或更前，就往后推一格吸附，保证还是长条。
 */
export function movedNoteSnapped(
  note: ManiaNote,
  move: Pick<MoveDragState, "colDelta" | "timeDelta" | "timeMoved">,
  timing: MoveSnapTiming,
): ManiaNote {
  const shifted = movedNoteRaw(note, move);
  if (!move.timeMoved) return shifted;
  const { timingPoints, snapDivisor } = timing;
  const startTime = snapTime(shifted.startTime, timingPoints, snapDivisor);
  const hasTail = shifted.endTime !== undefined;
  let endTime = hasTail
    ? snapTime(shifted.endTime as number, timingPoints, snapDivisor)
    : undefined;
  if (hasTail && (endTime as number) <= startTime) {
    endTime = stepToSnap(startTime, timingPoints, snapDivisor, 1);
  }
  return { ...shifted, startTime, endTime };
}

/** 移动手势松手后的去向。 */
export type MoveDragOutcome =
  /** 按下后没有移动：这是一个点击；原先已选中的被点音符要从选区移除。 */
  | { kind: "click"; toggleHitId: string | null }
  /** 移动过但最终位移为零：不提交。 */
  | { kind: "none" }
  /** 把全部选中音符按同一最终位移一次性提交。 */
  | { kind: "commit"; colDelta: number; timeDelta: number; timeMoved: boolean };

/**
 * 判定移动手势松手时该做什么。只有 commit 会进入 onMoveNotes，而且一次拖动只提交一回：
 * 组件先清掉拖动引用再按结论执行，因此整次拖动只占一步撤销。
 */
export function moveDragOutcome(
  move: Pick<
    MoveDragState,
    "moved" | "wasSelected" | "hitId" | "colDelta" | "timeDelta" | "timeMoved"
  >,
): MoveDragOutcome {
  if (!move.moved) {
    const toggleHitId = move.wasSelected && move.hitId ? move.hitId : null;
    return { kind: "click", toggleHitId };
  }
  const hasDelta = move.colDelta !== 0 || move.timeDelta !== 0 || move.timeMoved;
  if (!hasDelta) return { kind: "none" };
  return {
    kind: "commit",
    colDelta: move.colDelta,
    timeDelta: move.timeDelta,
    timeMoved: move.timeMoved,
  };
}
