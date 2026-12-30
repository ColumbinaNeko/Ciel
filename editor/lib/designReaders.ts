type Asset = "audio" | "background" | "video";

/** One pending file per slot. Detach callbacks before aborting a superseded read. */
export class DesignReaders {
  private pending = new Map<Asset, FileReader>();

  cancel(slot: Asset) {
    const reader = this.pending.get(slot);
    if (!reader) return;
    this.pending.delete(slot);
    reader.onload = reader.onerror = null;
    reader.abort();
  }

  clear() {
    for (const slot of this.pending.keys()) this.cancel(slot);
  }

  read(slot: Asset, file: File, apply: (url: string) => void, failed: () => void) {
    this.cancel(slot);
    const reader = new FileReader();
    this.pending.set(slot, reader);
    const finish = (success: boolean) => {
      if (this.pending.get(slot) !== reader) return;
      this.pending.delete(slot);
      reader.onload = reader.onerror = null;
      if (success && typeof reader.result === "string") apply(reader.result);
      else failed();
    };
    reader.onload = () => finish(true);
    reader.onerror = () => finish(false);
    try { reader.readAsDataURL(file); }
    catch { finish(false); }
  }
}
