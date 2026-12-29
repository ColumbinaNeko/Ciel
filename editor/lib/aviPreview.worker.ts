import { presentationOrder } from "./avcOrder";
// Common osu! AVI files contain one Annex B H.264 access unit per video chunk.
// Repackage only that stream. Never alter the original or decode its audio.
import { Output, BufferTarget, Mp4OutputFormat, EncodedPacket, EncodedVideoPacketSource } from "mediabunny";

async function remux(url: string) {
  const response = await fetch(url);
  const limit = 128 * 1024 * 1024;
  if (!response.ok || Number(response.headers.get("Content-Length")) > limit) throw Error();
  const blob = await response.blob();
  if (blob.size > limit) throw Error();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const u32 = (at: number) => view.getUint32(at, true);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (tag(0) !== "RIFF" || tag(8) !== "AVI ") throw Error();

  let width = 0, height = 0, step = 0, stream = -1, index = -1;
  let extra = new Uint8Array(0);
  const frames: Uint8Array[] = [];
  function walk(start: number, end: number, depth: number) {
    if (depth > 6) throw Error();
    for (let pos = start; pos + 8 <= end;) {
      const id = tag(pos), size = u32(pos + 4), data = pos + 8;
      pos = data + size + (size % 2);
      if (data + size > end) throw Error();
      if (id === "LIST" && size >= 4) {
        const type = tag(data);
        if (["hdrl", "strl", "movi", "rec "].includes(type)) walk(data + 4, data + size, depth + 1);
      } else if (id === "strh" && size >= 32) {
        index++;
        if (tag(data) === "vids" && stream < 0) {
          stream = index;
          step = u32(data + 20) / u32(data + 24);
        }
      } else if (id === "strf" && size >= 40 && stream >= 0 && index === stream) {
        width = u32(data + 4);
        height = u32(data + 8);
        extra = bytes.slice(data + 40, data + size);
      } else if (size && /^\d\dd[bc]$/.test(id) && Number(id.slice(0, 2)) === stream) {
        if (frames.length >= 150000) throw Error();
        frames.push(bytes.subarray(data, data + size));
      }
    }
  }
  walk(12, Math.min(bytes.length, 8 + u32(4)), 0);
  if (!frames.length || !(step > 0 && step <= 1) || !width || !height) throw Error();
  const out = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const track = new EncodedVideoPacketSource("avc");
  out.addVideoTrack(track);
  await out.start();
  if (extra.length) {
    const first = new Uint8Array(extra.length + frames[0].length);
    first.set(extra);
    first.set(frames[0], extra.length);
    frames[0] = first;
  }
  const { order, keys } = presentationOrder(frames);
  if (!keys.has(0)) throw Error("Missing first keyframe");
  let codec = "";
  const first = frames[0];
  for (let p = 3; p + 3 < first.length; p++) {
    if (first[p-3] || first[p-2] || first[p-1] !== 1 || (first[p] & 31) !== 7) continue;
    codec = "avc1." + Array.from(first.subarray(p + 1, p + 4), n => n.toString(16).padStart(2, "0")).join("");
    break;
  }
  for (const [i, data] of frames.entries()) {
    await track.add(new EncodedPacket(data, keys.has(i) ? "key" : "delta", order[i] * step, step),
      i ? undefined : { decoderConfig: { codec, codedWidth: width, codedHeight: height } });
  }
  await out.finalize();
  return new Blob([out.target.buffer!], { type: "video/mp4" });
}

self.onmessage = ({ data }) => {
  void remux(data).then(blob => self.postMessage(blob), () => self.postMessage(null));
};
