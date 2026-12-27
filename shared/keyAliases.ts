/** Matching and conflict detection must agree in both binding directions. */
export function canonicalLibraryKey(code: string): string {
  return code === "NumpadEnter" ? "Enter" : code === "NumpadDivide" ? "Slash" : code;
}

export function canonicalEditorKey(code: string): string {
  switch (code) {
    case "NumpadEnter": return "Enter";
    case "NumpadAdd": return "Equal";
    case "NumpadSubtract": return "Minus";
    default: return code;
  }
}
