#!/usr/bin/env bun
// Legacy guard: the engine's exact output for every saved case, before and after a change.
//
//   bun tools/motion-compare/legacy.ts --save    record the baseline (out/legacy/baseline.json)
//   bun tools/motion-compare/legacy.ts           rebuild the driver, compare every case, frame by frame
//
// A new capability must leave every existing look's output byte-identical: a pass count can hide
// one case getting better while another gets worse. Each case's driver output (poses at every
// sampled time, IDs, groups) is kept whole; any difference is reported by case and first line.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const here = dirname(new URL(import.meta.url).pathname);
const repo = resolve(here, "../..");
const engineDir = join(repo, "packages/torph-native/cpp/engine");
const build = join(here, "out/engine-build");
const driver = join(build, "torph_compare_driver");
const cases = join(here, "out/cases");
const out = join(here, "out/legacy");
const save = process.argv.includes("--save");

for (const argv of [
  ["-S", engineDir, "-B", build, "-DTORPH_ENGINE_TESTS=ON", "-DCMAKE_BUILD_TYPE=Release"],
  ["--build", build, "--target", "torph_compare_driver", "-j", "4"],
]) {
  const r = spawnSync("cmake", argv, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr || r.stdout);
}

const outputs: Record<string, string> = {};
for (const file of readdirSync(cases).filter((f) => f.endsWith(".in")).sort()) {
  const r = spawnSync(driver, [], { input: readFileSync(join(cases, file), "utf8"), encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`${file}: ${r.stderr}`);
  outputs[file.replace(/\.in$/, "")] = r.stdout;
}

mkdirSync(out, { recursive: true });
const baselineFile = join(out, "baseline.json");
if (save) {
  writeFileSync(baselineFile, JSON.stringify(outputs));
  console.log(`legacy: baseline saved, ${Object.keys(outputs).length} cases`);
  process.exit(0);
}
if (!existsSync(baselineFile)) {
  console.error("legacy: no baseline; run with --save first");
  process.exit(2);
}
const baseline = JSON.parse(readFileSync(baselineFile, "utf8")) as Record<string, string>;
let changed = 0;
for (const [name, was] of Object.entries(baseline)) {
  const now = outputs[name];
  if (now === undefined) {
    console.log(`MISSING ${name}`);
    changed++;
    continue;
  }
  if (now === was) continue;
  changed++;
  const a = was.split("\n"), b = now.split("\n");
  const i = a.findIndex((line, k) => line !== b[k]);
  console.log(`CHANGED ${name} (line ${i + 1})\n  was: ${a[i]?.slice(0, 160)}\n  now: ${b[i]?.slice(0, 160)}`);
}
for (const name of Object.keys(outputs)) if (!(name in baseline)) console.log(`NEW ${name}`);
console.log(`legacy: ${Object.keys(baseline).length - changed}/${Object.keys(baseline).length} cases identical`);
process.exit(changed ? 1 : 0);
