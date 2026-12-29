// Do not interpret storyboard commands or hit objects as video events.
export function chartVideo(text: string | null) {
  if (!text) return null;
  let events = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("[")) { events = line.toLowerCase() === "[events]"; continue; }
    if (!events) continue;
    const match = /^(?:Video|1)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(?:"([^"]+)"|([^,"]+))\s*(?:,|$)/i.exec(line);
    if (!match) continue;
    const name = (match[2] || match[3]).trim().replace(/\\/g, "/").replace(/^(?:\.\/)+/, "");
    const offsetMs = Number(match[1]);
    if (!Number.isFinite(offsetMs) || /[:\x00-\x1f]/.test(name) ||
        name.split("/").some(p => !p || p === "." || p === ".." || /[. ]$/.test(p))) continue;
    return { name, offsetMs };
  }
  return null;
}
