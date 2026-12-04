/*
 * Sets the app version everywhere it is written down.
 *
 *   bun scripts/bump.ts alpha            0.1.0-alpha.6 -> 0.1.0-alpha.7
 *   bun scripts/bump.ts patch|minor|major
 *   bun scripts/bump.ts 0.1.0-beta.1     any exact version
 *
 * Writes app/package.json, tauri.conf.json, both Cargo.toml files and
 * their entries in Cargo.lock. Commit and tag (`v<version>`) yourself.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const repo = join(import.meta.dir, "..", "..");
const tauriConf = join(repo, "app/src-tauri/tauri.conf.json");
const arg = process.argv[2];

const current = JSON.parse(readFileSync(tauriConf, "utf8")).version as string;
const next = nextVersion(current, arg);

function nextVersion(v: string, how: string | undefined): string {
  const m = v.match(/^(\d+)\.(\d+)\.(\d+)(?:-([a-z]+)\.(\d+))?$/);
  if (!m) throw new Error(`Cannot read the current version "${v}"`);
  const [major, minor, patch] = [+m[1], +m[2], +m[3]];
  switch (how) {
    case "major":
      return `${major + 1}.0.0`;
    case "minor":
      return `${major}.${minor + 1}.0`;
    case "patch":
      // A pre-release becomes its own release, as semver orders them.
      return m[4] ? `${major}.${minor}.${patch}` : `${major}.${minor}.${patch + 1}`;
    case "alpha":
    case "beta":
    case "rc":
      // The next number in the same channel, or .1 when switching channel.
      return `${major}.${minor}.${patch}-${how}.${m[4] === how ? +m[5] + 1 : 1}`;
    default:
      if (how && /^\d+\.\d+\.\d+(-[a-z]+\.\d+)?$/.test(how)) return how;
      console.error("Usage: bun scripts/bump.ts <alpha|beta|rc|patch|minor|major|x.y.z[-pre.N]>");
      process.exit(1);
  }
}

const esc = current.replaceAll(".", "\\.");
const json = new RegExp(`("version": ")${esc}"`);
const toml = new RegExp(`^(version = ")${esc}"`, "m");
const lock = (crate: string) => new RegExp(`(name = "${crate}"\\r?\\nversion = ")${esc}"`);
const edits: [string, RegExp][] = [
  ["app/package.json", json],
  ["app/src-tauri/tauri.conf.json", json],
  ["app/src-tauri/Cargo.toml", toml],
  ["common/Cargo.toml", toml],
  ["Cargo.lock", lock("rednotes-plus")],
  ["Cargo.lock", lock("common")],
];

// Every edit is checked before any file is written, so a failure changes nothing.
const files = new Map<string, string>();
for (const [file, pattern] of edits) {
  const text = files.get(file) ?? readFileSync(join(repo, file), "utf8");
  const hits = text.match(new RegExp(pattern.source, pattern.flags + "g"))?.length ?? 0;
  if (hits !== 1) throw new Error(`${file}: expected one ${current} version line, found ${hits}`);
  files.set(file, text.replace(pattern, `$1${next}"`));
}
for (const [file, text] of files) writeFileSync(join(repo, file), text);
console.log(`${current} -> ${next}: ${[...files.keys()].join(", ")}`);
