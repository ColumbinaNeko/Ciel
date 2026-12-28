/** Keyboard stepping for the timeline strip: arrows move the head, Home/End jump to either end. */
export function timelineKeyboardTarget(key: string, baseMs: number, durationMs: number, shift = false): number | null {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return null;
  const anchor = Number.isFinite(baseMs) ? Math.max(0, Math.min(durationMs, baseMs)) : 0;
  const stride = shift ? 5000 : 1000;
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
    case "Left":
      return anchor > stride ? anchor - stride : 0;
    case "ArrowRight":
    case "ArrowUp":
    case "Right":
      return anchor + stride < durationMs ? anchor + stride : durationMs;
    case "Home":
      return 0;
    case "End":
      return durationMs;
    default:
      return null;
  }
}
