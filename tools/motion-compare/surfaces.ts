#!/usr/bin/env bun
// The plugin API on every surface: UIKit, SwiftUI, Android Views, Compose (each platform's
// example-app probe drives the public builders) and React Native (the API lab, api.ts).
//
//   bun tools/motion-compare/surfaces.ts --ios <sim udid> --android <serial>
// iOS runs apps/swiftui-example's probe (install it on the simulator first); Android, the React Native
// example's SurfacesActivity. (Android reads the probe's results with run-as, so it needs the example's debug build.)
//
// Each native probe runs the same steps on "$1,204.42" with [counter(), figure()] and cents
// styled smaller, and writes what it saw; this judges it:
//   plain      size equals a plain text view of the same runs (UILabel string / TextView)
//   color      a colour-only mark: same size, new pixels, no morph
//   fillColor  the same under an opaque fill: same size, same pixels, no morph
//   size       a smaller cents size: the size eases through the widths between, to its reference
//   toggle     the marker off and on, and German separators: each size equals its reference
// React Native's checks run in api.ts (plugins, marks, fill + trend, a widening shared value).
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const ios = flag("ios");
const android = flag("android");
if (!ios && !android) {
  console.error("usage: bun tools/motion-compare/surfaces.ts [--ios <sim udid>] [--android <serial>]");
  process.exit(2);
}
const sh = (cmd: string, argv: string[]) => spawnSync(cmd, argv, { encoding: "utf8" });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const adb = join(process.env.ANDROID_HOME ?? join(process.env.HOME!, "Library/Android/sdk"), "platform-tools/adb");

async function iosResults(udid: string) {
  const data = sh("xcrun", ["simctl", "get_app_container", udid, "dev.torph.example", "data"]).stdout.trim();
  sh("rm", ["-rf", join(data, "Documents/surfaces")]);
  sh("xcrun", ["simctl", "terminate", udid, "dev.torph.example"]);
  sh("xcrun", ["simctl", "launch", udid, "dev.torph.example", "-torphSurfaces", "YES"]);
  for (let i = 0; i < 90 && sh("test", ["-f", join(data, "Documents/surfaces/DONE")]).status !== 0; i++) await sleep(1000);
  sh("xcrun", ["simctl", "terminate", udid, "dev.torph.example"]);
  return JSON.parse(await Bun.file(join(data, "Documents/surfaces/results.json")).text());
}

async function androidResults(serial: string) {
  const a = (...x: string[]) => sh(adb, ["-s", serial, ...x]);
  a("shell", "run-as", "torphnative.example", "rm", "-rf", "files/surfaces");
  a("shell", "am", "force-stop", "torphnative.example");
  a("shell", "am", "start", "-n", "torphnative.example/.SurfacesActivity");
  for (let i = 0; i < 90 && a("shell", "run-as", "torphnative.example", "ls", "files/surfaces/DONE").status !== 0; i++) await sleep(1000);
  const out = a("exec-out", "run-as", "torphnative.example", "cat", "files/surfaces/results.json").stdout;
  a("shell", "am", "force-stop", "torphnative.example");
  // run-as reads the app's files only from a debuggable build.
  if (out.startsWith("run-as:")) throw new Error(`Android needs the example's debug build: ${out.trim()}`);
  return JSON.parse(out);
}

// Sizes: points on iOS (to a third of a point), whole pixels on Android.
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
let failed = 0;
function judge(surface: string, r: any, tol: number) {
  const checks: [string, boolean, string][] = [
    ["plain size = text view of the same runs", near(r.plain.w, r.plain.refW, tol) && near(r.plain.h, r.plain.refH, tol), `${r.plain.w}x${r.plain.h} vs ${r.plain.refW}x${r.plain.refH}`],
    ["colour: repaints, same size, no morph", r.color.repainted && r.color.sameSize && r.color.morphs === 0, JSON.stringify(r.color)],
    ["colour under fill: nothing changes", r.fillColor.samePixels && r.fillColor.sameSize && r.fillColor.morphs === 0, JSON.stringify(r.fillColor)],
    ["size: eases to its reference", r.size.between && near(r.size.to, r.size.refTo, tol) && r.size.to < r.size.from, `${r.size.from} -> ${r.size.to} (ref ${r.size.refTo}), between ${r.size.between}`],
    [
      "toggles: marker and locale reshape to their references",
      near(r.toggle.unmarked, r.toggle.ref64, tol) && near(r.toggle.marked, r.toggle.ref44, tol) && near(r.toggle.german, r.toggle.refDe, tol),
      `none ${r.toggle.unmarked}/${r.toggle.ref64} figure ${r.toggle.marked}/${r.toggle.ref44} de ${r.toggle.german}/${r.toggle.refDe}`,
    ],
  ];
  const pass = checks.filter((c) => c[1]).length;
  console.log(`${surface.padEnd(8)} ${pass}/${checks.length}`);
  for (const [name, ok, detail] of checks) if (!ok) console.log(`  FAIL ${name}: ${detail}`);
  failed += checks.length - pass;
}

if (ios) {
  const r = await iosResults(ios);
  judge("uikit", r.uikit, 0.34);
  judge("swiftui", r.swiftui, 0.34);
}
if (android) {
  const r = await androidResults(android);
  judge("views", r.views, 1);
  judge("compose", r.compose, 1);
}
console.log("react native: bun tools/motion-compare/api.ts (plugins, marks, fill + trend, shared value)");
process.exit(failed ? 1 : 0);
