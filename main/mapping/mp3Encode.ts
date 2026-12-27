/** 浏览器内把 Float32 声道编码成 MP3：按需加载同源 lamejs 脚本（public/vendor/lame.all.js）。 */
type LameEncoder = { encodeBuffer(left: Int16Array, right?: Int16Array): Uint8Array | Int8Array; flush(): Uint8Array | Int8Array };
type LameCtor = new (channels: number, sampleRate: number, kbps: number) => LameEncoder;
const globalScope = globalThis as unknown as { lamejs?: { Mp3Encoder?: LameCtor } };
let loading: Promise<LameCtor> | null = null;
function loadEncoder(): Promise<LameCtor> {
  const existing = globalScope.lamejs?.Mp3Encoder;
  if (existing) return Promise.resolve(existing);
  if (!loading) {
    loading = new Promise<LameCtor>((resolve, reject) => {
      const el = document.createElement("script");
      el.src = "/vendor/lame.all.js";
      el.async = true;
      el.onload = () => { const ctor = globalScope.lamejs?.Mp3Encoder; if (ctor) resolve(ctor); else reject(new Error("MP3 encoder missing")); };
      el.onerror = () => reject(new Error("MP3 encoder failed to load"));
      document.head.appendChild(el);
    }).catch((err: unknown) => { loading = null; throw err; });
  }
  return loading;
}
export async function encodeMp3(channels: Float32Array[], sampleRate: number, bitrate = 192): Promise<Blob> {
  const Ctor = await loadEncoder();
  const channelCount = Math.min(2, Math.max(1, channels.length));
  const encoder = new Ctor(channelCount, sampleRate, bitrate);
  const left = channels[0] ?? new Float32Array(0);
  const right = channels[1] ?? left;
  const length = left.length;
  const BLOCK = 1152;
  const li = new Int16Array(BLOCK);
  const ri = new Int16Array(BLOCK);
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < length; i += BLOCK) {
    const n = Math.min(BLOCK, length - i);
    for (let k = 0; k < n; k++) {
      const a = Math.max(-1, Math.min(1, left[i + k]));
      li[k] = a < 0 ? a * 0x8000 : a * 0x7fff;
      if (channelCount > 1) { const b = Math.max(-1, Math.min(1, right[i + k])); ri[k] = b < 0 ? b * 0x8000 : b * 0x7fff; }
    }
    const part = channelCount > 1 ? encoder.encodeBuffer(li.subarray(0, n), ri.subarray(0, n)) : encoder.encodeBuffer(li.subarray(0, n));
    if (part.length > 0) chunks.push(new Uint8Array(part));
  }
  const tail = encoder.flush();
  if (tail.length > 0) chunks.push(new Uint8Array(tail));
  return new Blob(chunks as BlobPart[], { type: "audio/mpeg" });
}
