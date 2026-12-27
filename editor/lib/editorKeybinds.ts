import { canonicalEditorKey } from "../../shared/keyAliases";
export type EditorAction =
  | "tabCompose" | "tabDesign" | "tabTiming" | "tabSetup"
  | "playPause" | "slowMo" | "zenMode" | "volumeUp" | "volumeDown"
  | "scrollSpeedDown" | "scrollSpeedUp" | "prevBookmark" | "nextBookmark"
  | "zoomIn" | "zoomOut" | "addBookmark" | "toggleReceptors" | "hitsoundMode"
  | "waveformOverlay" | "snapPrevious" | "snapNext" | "snapPreset" | "snapFree"
  | "snap1" | "snap2" | "snap3" | "snap4" | "snap5" | "snap6" | "snap7" | "snap8"
  | "mirrorSelection" | "reverseSelection" | "shuffleSelection" | "scaleHalf" | "scaleDouble"
  | "whistleAdd" | "finishAdd" | "clapAdd";

export type EditorKeybinds = Record<EditorAction, string>;

export const DEFAULT_EDITOR_KEYBINDS: EditorKeybinds = {
  tabCompose: "F1",
  tabDesign: "F2",
  tabTiming: "F3",
  tabSetup: "F4",
  playPause: "Space",
  slowMo: "KeyS",
  zenMode: "Tab",
  volumeUp: "ArrowUp",
  volumeDown: "ArrowDown",
  scrollSpeedDown: "Minus",
  scrollSpeedUp: "Equal",
  prevBookmark: "PageUp",
  nextBookmark: "PageDown",
  zoomIn: "F8",
  zoomOut: "F7",
  addBookmark: "KeyB",
  toggleReceptors: "KeyR",
  hitsoundMode: "KeyH",
  waveformOverlay: "KeyW",
  snapPrevious: "Comma",
  snapNext: "Period",
  snapPreset: "Slash",
  snapFree: "Digit0",
  snap1: "Digit1",
  snap2: "Digit2",
  snap3: "Digit3",
  snap4: "Digit4",
  snap5: "Digit5",
  snap6: "Digit6",
  snap7: "Digit7",
  snap8: "Digit8",
  mirrorSelection: "KeyM",
  reverseSelection: "KeyT",
  shuffleSelection: "KeyS",
  scaleHalf: "BracketLeft",
  scaleDouble: "BracketRight",
  whistleAdd: "KeyW",
  finishAdd: "KeyE",
  clapAdd: "KeyR",
};

/** Does a KeyboardEvent.code activate the bound key? Numpad plus/minus/enter mirror their main keys.
 *  Space also accepts the legacy key names so browsers/IME edge cases still map 空格 → 播放/暂停。 */
export function matchesBind(code: string, bound: string, key?: string): boolean {
  if (!bound) return false;
  if (code === bound) return true;
  if (bound === "Space" && (code === "Space" || key === " " || key === "Spacebar")) return true;
  return canonicalEditorKey(code) === canonicalEditorKey(bound);
}
