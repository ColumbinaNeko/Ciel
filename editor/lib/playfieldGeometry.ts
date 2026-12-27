import type { AppSettings, ViewState } from "../types";

export const PLAYHEAD_FROM_EDGE = 96;
export const MIN_HIT_POSITION = -100;
export const MAX_HIT_POSITION = 250;

export type PlayfieldBounds = { left: number; width: number; hitY: number; height: number };

export type PlayfieldLayout = {
  scale: number;
  hitPosition: number;
  scrollSpeed: number;
  noteHeightScale: number;
  longNoteBodyScale: number;
  backgroundDim: number;
};

/** Collect the handful of settings and view values that decide how the playfield is drawn. */
export function resolvePlayfieldLayout(input: { settings: AppSettings; view: ViewState }): PlayfieldLayout {
  const { settings, view } = input;
  return {
    scale: settings.playfieldScale,
    hitPosition: settings.playfieldHitPosition,
    scrollSpeed: view.scrollSpeed,
    noteHeightScale: settings.noteHeightScale,
    longNoteBodyScale: settings.longNoteBodyScale,
    backgroundDim: settings.dimBackground,
  };
}
