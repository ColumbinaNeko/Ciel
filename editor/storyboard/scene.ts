import { sample, type Sprite } from "./script";
import { resourceStats as stats } from "../../shared/resourceStats";

const MAX_PIXELS = 32_000_000;

type Stage = { share: number; part: number };
export class Storyboard {
  private bucket = NaN;
  private visible: Sprite[] = [];
  private lastUse = new Map<string, number>();
  private pending = 0;
  private warned = false;
  private pixels = 0;
  private images = new Map<string, HTMLImageElement>();
  private retryAt = new Map<string, number>();
  private failed = new Set<string>();
  private scratch = document.createElement("canvas");
  private listeners = new Set<() => void>();
  /** 下一秒内要登场的精灵首帧：在桶切换时排好，提前把图解码好，避免登场/换帧时闪出下层背景。 */
  private prefetch: string[] = [];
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
    for (const img of this.images.values()) {
      img.onload = img.onerror = null;
      img.removeAttribute("src");
    }
    this.images.clear();
    this.lastUse.clear();
    this.prefetch = [];
    this.pending = 0;
    this.pixels = 0;
    this.scratch.width = 0;
    this.bucket = NaN;
    this.failed.clear();
    this.retryAt.clear();
    this.warned = false;
    this.updateStats();
  }
  private updateStats() {
    stats.storyboardImages = this.images.size - this.pending;
    stats.storyboardPending = this.pending;
    stats.storyboardBytes = this.pixels * 4;
  }
  private warning() {
    if (!this.warned) {
      this.warned = true;
      this.warn();
    }
  }
  private reserve(pixels: number, slot: number) {
    const fits = () => this.images.size + slot <= 256 && this.pixels + pixels <= MAX_PIXELS;
    if (fits()) return true;
    if (pixels > MAX_PIXELS) return false;
    const now = performance.now();
    for (const [path, entry] of this.images) {
      // A completed download may still be awaiting its onload callback.
      if (entry.onload || now - (this.lastUse.get(path) ?? 0) < 2000) continue;
      this.pixels -= entry.naturalWidth * entry.naturalHeight;
      this.images.delete(path);
      this.lastUse.delete(path);
      this.updateStats();
      if (fits()) return true;
    }
    return false;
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
    if (now < (this.retryAt.get(name) ?? 0)) return;
    this.retryAt.delete(name);
    if (!this.reserve(1, 1)) { this.warning(); return; }
    this.pending++;
    img = new Image();
    this.lastUse.set(name, now);
    const ready = () => {
      this.pending--;
      this.updateStats();
      this.listeners.forEach((fn) => fn());
    };
    img.onload = () => {
      const size = img!.naturalWidth * img!.naturalHeight;
      const fits = this.reserve(size, 0);
      img!.onload = img!.onerror = null;
      if (!fits) {
        this.images.delete(name);
        this.lastUse.delete(name);
        if (size > MAX_PIXELS) this.failed.add(name);
        else this.retryAt.set(name, performance.now() + 2000);
        img!.removeAttribute("src");
        this.warning();
      } else this.pixels += size;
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
    this.updateStats();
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
      this.prefetch = [];
      for (const o of this.objects) {
        if (o.start > bucket * 1000 && o.start <= bucket * 1000 + 1500) {
          const first = sample(o, o.start);
          if (first) this.prefetch.push(first.path);
        }
      }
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
        // 单画布的专注/设计视图里，16:9 舞台以外的区域留给下面的谱面背景（和 osu! 一样）；
        // 只有参考模式两块画布共享一张舞台时才铺黑边。否则专注模式拉宽后会凭空多出两条黑边。
        if (gutter > 0 && stage) {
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
    // 先画完当前帧，再补下一段时间要用的图；并发加载上限会优先留给眼前这帧。
    for (const name of this.prefetch) this.image(name);
    ctx.restore();
  }
}
