import { readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const check = process.argv.includes("--check");
if (check) {
  const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
  if (lock.version !== version || lock.packages[""].version !== version)
    throw new Error("package-lock.json version mismatch");
}

/** 所有随应用版本走的 Cargo 清单与锁文件条目：[文件, 包名]。
 *  以后新增随版本发布的 crate/清单，只往这里加一行即可；`npm run build` 会 --check 全部。 */
const targets = [
  ["src-tauri/Cargo.toml", "ciel"],
  ["crates/ciel-bpm/Cargo.toml", "ciel-bpm"],
  ["src-tauri/Cargo.lock", "ciel"],
  ["src-tauri/Cargo.lock", "ciel-bpm"],
];

for (const [path, name] of targets) {
  const source = readFileSync(path, "utf8");
  const entry = new RegExp('^(name = "' + name + '"\\r?\\nversion = )"[^"]+"', "gm");
  if (source.match(entry)?.length !== 1) throw new Error("Expected one " + name + " package in " + path);
  const next = source.replace(entry, '$1"' + version + '"');
  if (next === source) continue;
  if (check) throw new Error(path + " (" + name + ") version mismatch. Run npm run version.");
  writeFileSync(path, next);
}
