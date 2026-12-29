import { readFileSync } from "node:fs";
import { strictEqual } from "node:assert";

const read = path => readFileSync(path, "utf8");
const version = JSON.parse(read("src-tauri/tauri.conf.json")).version;
const lock = JSON.parse(read("package-lock.json"));
const cargo = read("src-tauri/Cargo.toml").split(/^\[/m).find(s => s.startsWith("package]"));
const crate = read("src-tauri/Cargo.lock").split("[[package]]")
  .find(s => /^name = "viewer3d"$/m.test(s));
const rustVersion = section => section?.match(/^version\s*=\s*"([^"]+)"/m)?.[1];

for (const [source, actual] of Object.entries({
  "package.json": JSON.parse(read("package.json")).version,
  "package-lock.json": lock.version,
  "package-lock.json root package": lock.packages[""].version,
  "Cargo.toml": rustVersion(cargo),
  "Cargo.lock": rustVersion(crate),
})) {
  strictEqual(actual, version, `${source} has ${actual}, expected ${version} from tauri.conf.json`);
}

const tag = process.argv[2];
if (tag !== undefined) strictEqual(tag, `v${version}`, `Expected tag v${version}, got ${tag}`);
