// Progressive AVC (picture order count type 0). AVI has decode order only.
// Recover presentation order within each IDR group without decoding pixels.
class Bits {
  private pos = 0;
  private bytes: number[] = [];
  constructor(data: Uint8Array, start: number) {
    for (let i = start; i < Math.min(data.length, start + 256); i++) {
      if (data[i] === 3 && data[i-1] === 0 && data[i-2] === 0) continue;
      this.bytes.push(data[i]);
    }
  }
  read(n: number) {
    if (n > 30 || this.pos + n > this.bytes.length * 8) throw Error("AVC header");
    let value = 0;
    while (n-- > 0) {
      const bit = this.pos++;
      value = value * 2 + ((this.bytes[bit >> 3] >> (7 - (bit & 7))) & 1);
    }
    return value;
  }
  ue() {
    let n = 0;
    while (!this.read(1)) if (++n > 24) throw Error("AVC code");
    return 2 ** n - 1 + this.read(n);
  }
}

function sequence(b: Bits) {
  const profile = b.read(8);
  b.read(16);
  b.ue();
  if ([100,110,122,244,44,83,86,118,128,138,139,134,135].includes(profile)) {
    if (b.ue() > 2) return null;
    b.ue(); b.ue(); b.read(1);
    if (b.read(1)) return null; // custom scaling lists
  }
  const frameBits = b.ue() + 4;
  if (b.ue() !== 0) return null;
  const orderBits = b.ue() + 4;
  b.ue(); b.read(1); b.ue(); b.ue();
  if (!b.read(1) || frameBits > 16 || orderBits > 16) return null;
  return { frameBits, orderBits };
}

export function presentationOrder(frames: Uint8Array[]) {
  const order = frames.map((_, i) => i);
  const keys = new Set<number>();
  let header: ReturnType<typeof sequence> = null;
  let previous = 0, groupStart = 0, valid = true;
  const group: { index: number; poc: number }[] = [];
  const flush = () => {
    if (valid) {
      group.sort((a,b) => a.poc - b.poc);
      group.forEach(({index}, i) => order[index] = groupStart + i);
    }
    group.length = 0;
    valid = true;
    previous = 0;
  };
  for (const [index, data] of frames.entries()) {
    for (let p = 3; p < data.length; p++) {
      if (data[p-3] || data[p-2] || data[p-1] !== 1) continue;
      const type = data[p] & 31;
      if (type === 7) {
        try { header = sequence(new Bits(data, p + 1)); } catch { header = null; }
        continue;
      }
      if (type !== 1 && type !== 5) continue;
      if (type === 5) {
        flush();
        groupStart = index;
        keys.add(index);
      }
      if (!header) { valid = false; break; }
      try {
        const bits = new Bits(data, p + 1);
        bits.ue(); bits.ue(); bits.ue();
        bits.read(header.frameBits);
        if (type === 5) bits.ue();
        const range = 2 ** header.orderBits;
        const lsb = bits.read(header.orderBits);
        let poc = Math.floor(previous / range) * range + lsb;
        if (previous - poc >= range / 2) poc += range;
        else if (poc - previous > range / 2) poc -= range;
        if (data[p] & 0x60) previous = poc;
        group.push({index,poc});
      } catch { valid = false; }
      break;
    }
    if (group.length !== index - groupStart + 1) valid = false;
  }
  flush();
  return {order, keys};
}
