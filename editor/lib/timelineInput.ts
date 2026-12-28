import type { AudioSeekTransition } from "./audioSeek";

/** Pointer travel (px) after which a press on the timeline strip counts as a scrub. */
export const TIMELINE_DRAG_SLOP_PX = 4;

export type TimelineSeekPhase = "press" | "drag" | "release";

export function timelineDragStarted(startX: number, currentX: number): boolean {
  return Math.abs(currentX - startX) >= TIMELINE_DRAG_SLOP_PX;
}

const PHASE_TRANSITION: Record<TimelineSeekPhase, AudioSeekTransition> = {
  press: "smooth",
  drag: "scrub",
  release: "scrub",
};

/** A click eases to its target; as soon as the pointer is dragged, follow it directly. */
export function timelineSeekTransition(phase: TimelineSeekPhase): AudioSeekTransition {
  return PHASE_TRANSITION[phase];
}
