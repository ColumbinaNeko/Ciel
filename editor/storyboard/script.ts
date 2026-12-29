import { ease } from "./ease";
const origins = [
  "topleft",
  "centre",
  "centreleft",
  "topright",
  "bottomcentre",
  "topcentre",
  "",
  "centreright",
  "bottomleft",
  "bottomright",
];
const layers = ["background", "fail", "pass", "foreground", "overlay"];
const types: Record<string, string> = {
  F: "a",
  M: "xy",
  MX: "x",
  MY: "y",
  S: "s",
  V: "uv",
  R: "r",
  C: "RGB",
};
type Command = { keys: string; start: number; end: number; easing: number; from: number[]; to: number[] };
export type Sprite = {
  path: string;
  layer: number;
  ox: number;
  oy: number;
  x: number;
  y: number;
  count: number;
  delay: number;
  once: boolean;
  start: number;
  end: number;
  commands: Command[];
};

function sprite(line: string): Sprite | null {
  const m = /^(Sprite|Animation|4|6)\s*,([^,]+),([^,]+),\s*(?:"([^"]+)"|([^,]+)),(.*)$/i.exec(line);
  if (!m) return null;
  const l = m[2].trim().toLowerCase(),
    o = m[3].trim().toLowerCase().replace("center", "centre");
  const layer = /^\d$/.test(l) ? +l : layers.indexOf(l);
  const origin = origins[+o] ?? o;
  const path = (m[4] ?? m[5])
    .trim()
    .replace(/\\/g, "/")
    .replace(/^(?:\.\/)+/, "");
  if (
    layer < 0 ||
    layer > 4 ||
    !origin ||
    !origins.includes(origin) ||
    /[:\x00-\x1f]/.test(path) ||
    !/\.(png|jpe?g|webp|bmp)$/i.test(path) ||
    path.split("/").some((p) => !p || /[. ]$/.test(p))
  )
    return null;
  const [x, y, n, d, loop] = m[6].split(",").map((v) => v.trim());
  const count = /^(Animation|6)$/i.test(m[1]) ? +n : 0;
  if (
    ![+x, +y].every(Number.isFinite) ||
    !Number.isInteger(count) ||
    count < 0 ||
    count > 10000 ||
    (count && !(+d > 0))
  )
    return null;
  const ox = origin.endsWith("left") ? 0 : origin.endsWith("right") ? 1 : 0.5;
  const oy = origin.startsWith("top") ? 0 : origin.startsWith("bottom") ? 1 : 0.5;
  return {
    path,
    layer,
    ox,
    oy,
    x: +x,
    y: +y,
    count,
    delay: +d,
    once: loop === "LoopOnce" || loop === "1",
    start: Infinity,
    end: -Infinity,
    commands: [],
  };
}

export function parseStoryboard(...sources: string[]) {
  const objects: Sprite[] = [];
  let skipped = 0,
    budget = 200000;
  for (const text of sources) {
    if (!/^(Sprite|Animation|4|6)\s*,/im.test(text)) continue;
    let section = "",
      current: Sprite | null = null,
      trigger = false;
    let depth = 0;
    let loop: { at: number; count: number; items: Command[] } | null = null;
    const vars = new Map<string, string>();
    function add(c: Command) {
      if (!current || !budget) return;
      current.commands.push(c);
      current.start = Math.min(current.start, c.start);
      current.end = Math.max(current.end, c.end);
      budget--;
    }
    function finishLoop() {
      if (!loop) return;
      const length = loop.items.reduce((end, c) => Math.max(end, c.end), 0);
      for (let i = 0; loop.items.length && i < loop.count && budget; i++) {
        const base = loop.at + i * length;
        for (const c of loop.items) {
          if (!budget) break;
          add({ ...c, start: base + c.start, end: base + c.end });
        }
      }
      loop = null;
    }
    for (const raw of text.split(/\r?\n/)) {
      if (!budget) {
        skipped++;
        break;
      }
      let line = raw.trim();
      if (!line || line.startsWith("//")) continue;
      if (line.startsWith("[")) {
        finishLoop();
        current = null;
        section = line.toLowerCase();
        continue;
      }
      if (section === "[variables]") {
        const i = line.indexOf("=");
        if (i > 1 && line.startsWith("$") && line.length < 4096)
          vars.set(line.slice(0, i).trim(), line.slice(i + 1).trim());
        continue;
      }
      if (section !== "[events]") continue;
      if (line.length > 65536) {
        skipped++;
        continue;
      }
      let room = 65536;
      if (line.includes("$"))
        line = line.replace(/\$\w+/g, (k) => {
          const value = vars.get(k) ?? k;
          room -= value.length;
          return room >= 0 ? value : "";
        });
      const indent = raw.match(/^[\t _]*/)?.[0].length ?? 0;
      if (indent <= depth) {
        finishLoop();
        trigger = false;
      }
      if (!indent) {
        current = sprite(line);
        if (current) {
          if (objects.length >= 50000) {
            skipped++;
            break;
          }
          objects.push(current);
        } else if (/^(Sprite|Animation|4|6),/i.test(line)) skipped++;
        continue;
      }
      if (!current || trigger) continue;
      const [type, e, t, until, ...values] = line
        .replace(/^_+/, "")
        .split(",")
        .map((x) => x.trim());
      if (type === "T") {
        depth = indent;
        trigger = true;
        skipped++;
        continue;
      }
      if (type === "L" && Number.isFinite(+e) && Number.isInteger(+t) && +t > 0) {
        depth = indent;
        loop = { at: +e, count: +t, items: [] };
        continue;
      }
      const start = +t,
        end = until ? +until : start;
      const param = type === "P" && ["H", "V", "A"].includes(values[0]);
      const keys = param ? values[0] : types[type];
      const nums = param ? [1] : values.map(Number);
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        end < start ||
        typeof keys !== "string" ||
        !nums.length ||
        nums.length % keys.length ||
        !nums.every(Number.isFinite)
      ) {
        skipped++;
        continue;
      }
      const n = keys.length;
      for (let j = 0; j < Math.max(1, nums.length / n - 1) && budget; j++) {
        const by = j * (end - start),
          from = nums.slice(j * n, j * n + n);
        const c = {
          keys,
          start: start + by,
          end: end + by,
          easing: +e,
          from,
          to: nums.length === n ? from : nums.slice(j * n + n, j * n + 2 * n),
        };
        if (loop) {
          if (loop.items.length < budget) loop.items.push(c);
        } else add(c);
      }
    }
    finishLoop();
  }
  const active = objects.filter((o) => o.commands.length && o.layer !== 1);
  for (const o of active) o.commands.sort((a, b) => a.start - b.start);
  return { objects: active.sort((a, b) => a.layer - b.layer), skipped };
}

// Stateless sampling keeps reverse seeks and paused scrubbing deterministic.
export function sample(o: Sprite, time: number) {
  if (time < o.start || time > o.end) return null;
  const v: Record<string, number> = {};
  for (const c of o.commands) {
    if ("HVA".includes(c.keys)) {
      if (time >= c.start && (c.start === c.end || time <= c.end)) v[c.keys] = 1;
      continue;
    }
    const p = time < c.start ? 0 : time >= c.end ? 1 : ease(c.easing, (time - c.start) / (c.end - c.start));
    for (let i = 0; i < c.keys.length; i++) {
      const value = c.from[i] + (c.to[i] - c.from[i]) * p;
      for (const k of c.keys === "s" ? "uv" : c.keys[i]) {
        if (v[k] == null || time >= c.start) v[k] = value;
      }
    }
  }
  const f = o.count ? Math.floor((time - o.start) / o.delay) : 0;
  return {
    x: v.x ?? o.x,
    y: v.y ?? o.y,
    alpha: Math.min(1, Math.max(0, v.a ?? 1)),
    sx: (v.u ?? 1) * (v.H ? -1 : 1),
    sy: (v.v ?? 1) * (v.V ? -1 : 1),
    angle: v.r ?? 0,
    additive: !!v.A,
    color: [v.R ?? 255, v.G ?? 255, v.B ?? 255],
    path: o.count
      ? o.path.replace(/(\.[^.]+)$/, (o.once ? Math.min(f, o.count - 1) : f % o.count) + "$1")
      : o.path,
  };
}
