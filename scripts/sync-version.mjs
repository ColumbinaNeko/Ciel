import { readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const check = process.argv.includes("--check");
if (check) {
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  if (lock.version !== version || lock.packages[""].version !== version)
    throw new Error("package-lock.json version mismatch");
}
for (const path of ["src-tauri/Cargo.toml", "src-tauri/Cargo.lock"]) {
  const source = readFileSync(path, "utf8");
  const entry = /^(name = "ciel"\r?\nversion = )"[^"]+"/gm;
  if (source.match(entry)?.length !== 1) throw new Error("Expected one ciel package in " + path);
  const next = source.replace(entry, '$1"' + version + '"');
  if (next === source) continue;
  if (check) throw new Error(path + " version mismatch. Run npm run version.");
  writeFileSync(path, next);
}
