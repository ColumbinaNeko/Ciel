import { sample, type Sprite } from "./script";

type Stage = { share: number; part: number };
export class Storyboard {
  private bucket = NaN;
  private visible: Sprite[] = [];
  private lastUse = new Map<string, number>();
  private pending = 0;
  private warned = false;
  private pixels = 0;
  private images = new Map<string, HTMLImageElement>();
  private failed = new Set<string>();
  private scratch = document.createElement("canvas");
  private listeners = new Set<() => void>();
  constructor(
    private objects: Sprite[],
    private url: (name: string) => string,
    private warn: () => void,
  ) {}
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  clear() {
    for (const img of this.images.values()) img.onload = img.onerror = null;
    this.images.clear();
    this.lastUse.clear();
    this.pending = 0;
    this.pixels = 0;
    this.scratch.width = 0;
  }
  private warning() {
    if (!this.warned) {
      this.warned = true;
      this.warn();
    }
  }
  private image(name: string) {
    if (this.failed.has(name)) return;
    const now = performance.now();
    let img = this.images.get(name);
    if (img) {
      this.lastUse.set(name, now);
      if (img.complete && img.naturalWidth) return img;
      return;
    }
    if (this.pending >= 8) return;
    if (this.images.size >= 256 || this.pixels > 32000000) {
      for (const [path, entry] of this.images) {
        if (!entry.complete || now - (this.lastUse.get(path) ?? 0) < 500) continue;
        this.pixels -= entry.naturalWidth * entry.naturalHeight;
        this.images.delete(path);
        this.lastUse.delete(path);
        if (this.images.size < 256 && this.pixels <= 32000000) break;
      }
      if (this.images.size >= 256 || this.pixels > 32000000) {
        this.warning();
        return;
      }
    }
    this.pending++;
    img = new Image();
    this.lastUse.set(name, now);
    const ready = () => {
      this.pending--;
      this.listeners.forEach((fn) => fn());
    };
    img.onload = () => {
      this.pixels += img!.naturalWidth * img!.naturalHeight;
      ready();
    };
    img.onerror = () => {
      this.images.delete(name);
      this.lastUse.delete(name);
      this.failed.add(name);
      this.warning();
      ready();
    };
    this.images.set(name, img);
    img.src = this.url(name);
  }
  private tinted(img: HTMLImageElement, color: number[]) {
    if (color.every((v) => v === 255)) return img;
    const canvas = this.scratch;
    if (canvas.width !== img.width) canvas.width = img.width;
    if (canvas.height !== img.height) canvas.height = img.height;
    const c = canvas.getContext("2d");
    if (!c) return img;
    c.globalCompositeOperation = "copy";
    c.drawImage(img, 0, 0);
    c.globalCompositeOperation = "multiply";
    c.fillStyle = "rgb(" + color.join(",") + ")";
    c.fillRect(0, 0, img.width, img.height);
    c.globalCompositeOperation = "destination-in";
    c.drawImage(img, 0, 0);
    return canvas;
  }
  draw(ctx: CanvasRenderingContext2D, time: number, w: number, h: number, stage?: Stage) {
    const width = stage ? w / (stage.part === 0 ? stage.share : 1 - stage.share) : w;
    const scale = h / 480;
    ctx.save();
    const offset = stage?.part ? width * stage.share : 0;
    ctx.translate(-offset, 0);
    // Keep layer order while avoiding a full scene scan on every frame.
    const bucket = Math.floor(time / 1000);
    if (this.bucket !== bucket) {
      this.bucket = bucket;
      this.visible = this.objects.filter(
        (o) => o.end >= bucket * 1000 && o.start < (bucket + 1) * 1000 + 300,
      );
    }
    // Both panes share one widescreen stage. Leave empty frames transparent.
    const gutter = Math.ceil((width - h * 16 / 9) / 2);
    let started = false;
    for (const o of this.visible) {
      if (time < o.start - 300 || time > o.end) continue;
      const state = sample(o, Math.max(o.start, time));
      if (!state) continue;
      const image = this.image(state.path);
      if (o.count && time + o.delay <= o.end) {
        const next = sample(o, time + o.delay);
        if (next && next.path !== state.path) this.image(next.path);
      }
      if (!image || time < o.start || !state.alpha) continue;
      if (!started) {
        if (gutter > 0) {
          ctx.fillStyle = "#000";
          ctx.fillRect(0, 0, gutter, h);
          ctx.fillRect(width - gutter, 0, gutter, h);
        }
        ctx.translate(width / 2, 0);
        ctx.scale(scale, scale);
        ctx.translate(-320, 0);
        started = true;
      }
      ctx.save();
      ctx.globalAlpha *= state.alpha;
      if (state.additive) ctx.globalCompositeOperation = "lighter";
      ctx.translate(state.x, state.y);
      ctx.rotate(state.angle);
      ctx.scale(state.sx, state.sy);
      ctx.drawImage(this.tinted(image, state.color), -o.ox * image.width, -o.oy * image.height);
      ctx.restore();
    }
    ctx.restore();
  }
}
