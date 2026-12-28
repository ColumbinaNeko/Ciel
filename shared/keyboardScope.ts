/** Native controls only keep keys they genuinely need. Global shortcuts must not
 *  depend on whether focus arrived by mouse or Tab (that made Space intermittent). */
export function controlOwnsKey(event: KeyboardEvent): boolean {
  const target = event.target;
  if (!(target instanceof Element)) return false;
  const slider = target.closest('[role="slider"]');
  if (slider && /^(Arrow|Page|Home|End)/.test(event.key)) {
    // 时间轴保留方向键、翻页和首尾导航。
    if (slider.matches("canvas[data-editor-keys]")) {
      return /^(ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Home|End|PageUp|PageDown)$/.test(event.key);
    }
    return true;
  }
  if (event.key !== "Enter") return false;
  return !!target.closest("button, a[href], [role=button], input[type=submit], input[type=button], input[type=reset]");
}

export function composing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229 || event.key === "Process";
}

const NON_TEXT_INPUT_TYPES = new Set([
  "range",
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "color",
  "file",
  "image",
]);

/** True only for controls that actually accept typed text. Selects, sliders and
 *  buttons must not hold editor/library shortcuts hostage after being clicked. */
export function isTextEntryTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element || typeof element.tagName !== "string") return false;
  if (element.isContentEditable) return true;
  if (element.tagName === "TEXTAREA") return true;
  if (element.tagName !== "INPUT") return false;
  return !NON_TEXT_INPUT_TYPES.has((element as HTMLInputElement).type);
}
