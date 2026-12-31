import { chartSortMetrics } from "./shared/chartSortMetrics";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";

/** Dev library: reads Ciel/debug/Songs and exposes metadata + assets. */
function devSongs(): Plugin {
  const root = path.resolve(__dirname, "debug/Songs");
  const readSet = (folder: string) => {
    const dir = path.join(root, folder);
    const files = fs.readdirSync(dir);
    const osus = files.filter((f: string) => f.toLowerCase().endsWith(".osu"));
    const image = files.find((f: string) => /\.(jpe?g|png)$/i.test(f));
    const audio = files.find((f: string) => /\.(mp3|ogg|wav|flac)$/i.test(f));
    const diffs: any[] = [];
    let title = folder, artist = "", creator = "", bpm = 0;
    for (const f of osus) {
      const text = fs.readFileSync(path.join(dir, f), "utf8");
      const g = (k: string) => { const m = text.match(new RegExp("^" + k + "\\s*:\\s*(.*)$", "m")); return m ? m[1].trim() : ""; };
      if (diffs.length === 0) { title = g("Title") || title; artist = g("Artist"); creator = g("Creator"); }
      const mode = Number(g("Mode") || 0);
      if (mode !== 3) continue;
      const t = text.match(/^\s*([\d.]+),\d+,\d+,\d+,/gm);
      const audioName = g("AudioFilename");
      const bgMatch = text.match(/^\s*0,0,"([^"]+)"/m);
      const bgName = bgMatch ? bgMatch[1] : null;
      const ptM = text.match(/^PreviewTime\s*:\s*(-?\d+)/m);
      const previewTimeMs = ptM ? Math.max(0, Number(ptM[1])) : 0;
      let diffBpm: number | null = null;
      const tp = text.match(/^\[TimingPoints\]\s*\n([^\n]+)/m);
      if (tp) { const cols = tp[1].split(","); const bl = Number(cols[1]); if (bl > 0 && cols[6] !== "0") diffBpm = Math.round((60000 / bl) * 100) / 100; }
      const audioOk = !!audioName && fs.existsSync(path.join(dir, audioName));
      diffs.push({ ...chartSortMetrics(text), file: f, name: g("Version"), keys: Math.round(Number(g("CircleSize") || 4)), od: Number(g("OverallDifficulty") || 0), hp: Number(g("HPDrainRate") || 0), bpm: diffBpm, previewTimeMs, audio: audioOk ? "api/assets/" + encodeURIComponent(folder) + "/" + audioName.split("/").map(encodeURIComponent).join("/") : null, bg: bgName ? "api/assets/" + encodeURIComponent(folder) + "/" + bgName.split("\\").join("/").split("/").map(encodeURIComponent).join("/") : null });
      if (!bpm) { const tm = text.match(/^TimingPoints[\s\S]*?\n[^\n]*?,([\d.]+),[\d.]+,/m); if (tm) bpm = Number(tm[1]); }
    }
    return {
      folder, title, artist, creator,
      cover: image ? "api/assets/" + encodeURIComponent(folder) + "/" + encodeURIComponent(image) : null,
      audio: audio ? "api/assets/" + encodeURIComponent(folder) + "/" + encodeURIComponent(audio) : null,
      updated: fs.statSync(dir).mtimeMs,
      diffs,
    };
  };
  const install = (server: any) => {
      server.middlewares.use("/api/songs", (_req, res) => {
        try {
          const sets = fs.existsSync(root)
            ? fs.readdirSync(root, { withFileTypes: true }).filter((d: any) => d.isDirectory()).map((d: any) => readSet(d.name))
            : [];
          res.setHeader("content-type", "application/json; charset=utf-8");
          res.end(JSON.stringify(sets));
        } catch (e) { res.statusCode = 500; res.end(String(e)); }
      });
      server.middlewares.use("/api/info", (_req, res) => {
        res.setHeader("content-type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ root: path.relative(process.cwd(), root).split(path.sep).join("/") }));
      });
      server.middlewares.use("/api/storyboard", (req, res) => {
        try {
          const folder = new URL(req.url || "/", "http://localhost").searchParams.get("folder") || "";
          if (!folder || folder.includes("\\") || folder === "." || folder === ".." || /[\/:]/.test(folder)) throw Error();
          const dir = fs.realpathSync(path.join(root, folder));
          if (path.dirname(dir) !== fs.realpathSync(root)) throw Error();
          const name = fs.readdirSync(dir, { withFileTypes: true })
            .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith(".osb"))
            .map(entry => entry.name).sort()[0];
          res.setHeader("content-type", "application/json; charset=utf-8");
          if (!name) return res.end("null");
          const file = path.join(dir, name);
          if (fs.statSync(file).size > 32 * 1024 * 1024) throw Error();
          res.end(JSON.stringify(fs.readFileSync(file, "utf8")));
        } catch { res.statusCode = 400; res.end(); }
      });
      // Dev-only read API for the editor: GET /api/chart?folder=<folder>&file=<osu file>.
      // Both names must be single path segments directly under debug/Songs; the
      // resolved + real path is checked to stay inside the library root.
      server.middlewares.use("/api/chart", (req: any, res: any) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader("content-type", "application/json; charset=utf-8");
          res.end(JSON.stringify(body));
        };
        try {
          if (req.method && req.method !== "GET") { send(405, { error: "method-not-allowed" }); return; }
          const url = new URL(req.url || "/", "http://127.0.0.1");
          const folder = url.searchParams.get("folder") ?? "";
          const file = url.searchParams.get("file") ?? "";
          const isSegment = (s: string) => s.length > 0 && s !== "." && s !== ".." && !s.includes("/") && !s.includes("\\") && !s.includes("\0") && path.basename(s) === s;
          if (!isSegment(folder) || !isSegment(file) || !/\.osu$/i.test(file)) { send(400, { error: "invalid-params" }); return; }
          const setDir = path.resolve(root, folder);
          const target = path.resolve(setDir, file);
          const rootReal = fs.realpathSync(root);
          let inside = target.startsWith(root + path.sep) && path.dirname(target) === setDir;
          if (inside && fs.existsSync(target) && fs.existsSync(setDir)) {
            const realTarget = fs.realpathSync(target);
            const realDir = fs.realpathSync(setDir);
            inside = realDir === path.join(rootReal, folder) && path.dirname(realTarget) === realDir && realTarget.startsWith(rootReal + path.sep);
          }
          if (!inside) { send(403, { error: "forbidden" }); return; }
          if (!fs.existsSync(setDir) || !fs.statSync(setDir).isDirectory() || !fs.existsSync(target) || !fs.statSync(target).isFile()) { send(404, { error: "not-found" }); return; }
          const text = fs.readFileSync(target, "utf8");
          send(200, { folder, file, text });
        } catch (e) {
          send(500, { error: "read-failed", detail: String(e) });
        }
      });
      server.middlewares.use("/api/assets", (req, res) => {
        try {
          const rel = decodeURIComponent(((req as any).url || "").split("?")[0]).replace(/^\/+/, "");
          const file = path.resolve(root, rel);
          if (!file.startsWith(root + path.sep) || !fs.realpathSync(file).startsWith(fs.realpathSync(root) + path.sep)) { res.statusCode = 403; res.end(); return; }
          const types: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", avi: "video/x-msvideo", mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav", flac: "audio/flac", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png" };
          const ext = file.split(".").pop()!.toLowerCase();
          res.setHeader("content-type", types[ext] || "application/octet-stream");
          res.setHeader("accept-ranges", "bytes");
          const size = fs.statSync(file).size;
          const range = (req as any).headers?.range as string | undefined;
          const m = range?.match(/bytes=(\d+)-(\d*)/);
          const start = m ? Number(m[1]) : 0;
          const end = m?.[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
          if (start > end) { res.statusCode = 416; res.end(); return; }
          if (m) {
            res.statusCode = 206;
            res.setHeader("content-range", "bytes " + start + "-" + end + "/" + size);
          }
          res.setHeader("content-length", String(end - start + 1));
          if (req.method === "HEAD") { res.end(); return; }
          const stream = fs.createReadStream(file, { start, end });
          stream.on("error", () => res.destroy());
          res.on("close", () => stream.destroy());
          stream.pipe(res);
        } catch { res.statusCode = 404; res.end(); }
      });
  };
  return { name: "ciel-dev-songs", configureServer: install, configurePreviewServer: install };
}

export default defineConfig({
  plugins: [react(), devSongs()],
  preview: { host: true, port: 6767, strictPort: true },
  server: {
    host: true,
    port: 5174,
    strictPort: true,
    // 编辑器保存时产生的临时目录/文件不参与监听（Windows 上常被锁住导致 EBUSY）。
    watch: { ignored: ["**/*.tmpdir/**", "**/*.tmp", "**/node_modules/**", "**/.git/**"] },
  },
});
