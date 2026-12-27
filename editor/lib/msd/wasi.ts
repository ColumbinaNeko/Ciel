/** Minimal host imports required by the Etterna MinaCalc WASI module. */
export class WasiExitError extends Error {
  constructor(public readonly code: number) { super("wasi exit " + code); this.name = "WasiExitError"; }
}

const ENOSYS = 52; const EBADF = 8;
type HostFn = (...args: number[]) => number;

export function makeWasiStubs(memory: () => WebAssembly.Memory): Record<string, HostFn> {
  const data = () => new DataView(memory().buffer);
  const unsupported = () => ENOSYS;
  const ignored = () => 0;
  const noEnv = (countAt: number, sizeAt: number) => { const dv = data(); dv.setUint32(countAt, 0, true); dv.setUint32(sizeAt, 0, true); return 0; };
  return {
    proc_exit(code: number) { throw new WasiExitError(code); },
    fd_write(_fd, iovecs, count, outWritten) {
      const dv = data(); let total = 0;
      for (let i = 0; i < count; i++) total += dv.getUint32(iovecs + i * 8 + 4, true);
      dv.setUint32(outWritten, total, true); return 0;
    },
    fd_read: () => EBADF, fd_close: ignored, fd_seek: () => EBADF,
    fd_fdstat_get: unsupported, fd_fdstat_set_flags: unsupported,
    fd_prestat_get: unsupported, fd_prestat_dir_name: unsupported, path_open: unsupported,
    environ_sizes_get: noEnv, environ_get: ignored, args_sizes_get: noEnv, args_get: ignored,
    clock_time_get(_clock, _precision, out) { data().setBigUint64(out, BigInt(Date.now()) * 1000000n, true); return 0; },
    random_get(ptr, len) {
      const bytes = new Uint8Array(memory().buffer, ptr, len);
      if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") crypto.getRandomValues(bytes);
      else for (let i = 0; i < len; i++) bytes[i] = (Math.random() * 256) | 0;
      return 0;
    },
  };
}
