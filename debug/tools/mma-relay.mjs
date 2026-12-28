// Serve the adjacent upstream UI without modifying its checkout.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, realpath } from "node:fs/promises";
import { extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = await realpath(fileURLToPath(new URL("../../../reference/osumania_map_analyser/ManiaMapAnalyser by Leo_Black/", import.meta.url)));
const types = { html:"text/html", js:"text/javascript", mjs:"text/javascript", css:"text/css", json:"application/json", wasm:"application/wasm", woff2:"font/woff2", otf:"font/otf", onnx:"application/octet-stream", txt:"text/plain" };
const host = "127.0.0.1:24101";
export const server = createServer(async (req,res) => {
  try {
    if (req.headers.host !== host || req.method !== "GET") return res.writeHead(403).end();
    const path = decodeURIComponent(new URL(req.url, "http://" + host).pathname);
    const file = await realpath(join(root, path === "/" ? "index.html" : path));
    const ext = extname(file).slice(1);
    if (!file.startsWith(root + sep) || !Object.hasOwn(types, ext)) return res.writeHead(404).end();
    let data = await readFile(file);
    if (file === join(root, "config.js") || file === join(root, "settings.json")) {
      data = data.toString().replaceAll("http://localhost:24050/ManiaMapAnalyser.by.Leo_Black/", "/").replaceAll("localhost:24050", "127.0.0.1:24100");
    }
    res.writeHead(200, {
      "Content-Type": types[ext],
      "Cache-Control": "no-store",
      "X-Ciel-MMA": "1",
      "Content-Security-Policy": "default-src 'self'; connect-src 'self' ws://127.0.0.1:24100 http://127.0.0.1:24100; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data: blob: http://127.0.0.1:24100; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; form-action 'none'; frame-ancestors 'none'",
    }).end(data);
  } catch { res.writeHead(404).end(); }
});
server.listen(24101, "127.0.0.1", () => console.log("MMA UI http://" + host + " | Ciel Relay 127.0.0.1:24100 | Ctrl+C to stop"));
function openPage() {
  if (process.argv.includes("--open") && process.platform === "win32") {
    spawn("rundll32.exe", ["url.dll,FileProtocolHandler", "http://" + host + "/"], {windowsHide:true, stdio:"ignore"}).unref();
  }
}
server.once("listening", openPage);
server.on("error", async error => {
  if (error.code === "EADDRINUSE") {
    const response = await fetch("http://" + host + "/config.js").catch(() => null);
    if (response?.headers.get("X-Ciel-MMA") === "1") { openPage(); return; }
  }
  console.error(error.message);
  process.exitCode = 1;
});
