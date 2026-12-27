/** Remembers which of the two in-workspace views (Design / Timing) is underneath,
 *  so opening the Song setup dialog keeps that view behind the modal instead
 *  of flashing the editor canvas. */
export type SecondaryView = "design" | "timing";
let last: SecondaryView | null = null;
export function noteSecondaryView(view: SecondaryView | null): void { last = view; }
export function peekSecondaryView(): SecondaryView | null { return last; }
