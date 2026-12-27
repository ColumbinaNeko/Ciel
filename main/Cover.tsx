import type { SongSet } from "./types";

export function Cover({ set, size, src }: { set: SongSet; size: number; src?: string | null }) {
  const image = src === undefined ? set.cover : src;
  return (
    <span className="cm-cover" style={{ width: size, height: size }}>
      {image ? <img src={image} alt="" loading="lazy" decoding="async" draggable={false} /> : <span>♪</span>}
    </span>
  );
}
