#!/usr/bin/env bun
// API checks on device: the example app's LabApi screen drives a real TextMorph through
// torph's options and reports back. Exit 1 if any check fails on any platform.
//   bun tools/motion-compare/api.ts --android emulator-5590 [--ios <udid>]
import { spawnSync } from "node:child_process";
import { join } from "node:path";
const args = process.argv.slice(2);
const flag = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined);
const android = flag("android");
const ios = flag("ios");
const adb = join(process.env.ANDROID_HOME ?? join(process.env.HOME!, "Library/Android/sdk"), "platform-tools/adb");
type Result = { name: string; pass: boolean; detail: string };
const got = new Map<string, Result[]>();
const want = [android && "android", ios && "ios"].filter(Boolean) as string[];
let finish: () => void;
const done = new Promise<void>((r) => (finish = r));
const server = Bun.serve({
  port: 8098,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/ping") return new Response("api");
    if (url.pathname === "/result") {
      const body = (await req.json()) as { platform: string; results: Result[] };
      got.set(body.platform, body.results);
      if (want.every((p) => got.has(p))) finish();
    }
    return new Response("ok");
  },
});
if (android) {
  spawnSync(adb, ["-s", android, "reverse", "tcp:8098", "tcp:8098"]);
  spawnSync(adb, ["-s", android, "shell", "am", "force-stop", "torphnative.example"]);
  spawnSync(adb, ["-s", android, "shell", "am", "start", "-n", "torphnative.example/.MainActivity"]);
}
if (ios) {
  spawnSync("xcrun", ["simctl", "terminate", ios, "torphnative.example"]);
  spawnSync("xcrun", ["simctl", "launch", ios, "torphnative.example"]);
}
// About 3s per look checked; the list has grown past two minutes.
await Promise.race([done, new Promise((r) => setTimeout(r, 300_000))]);
server.stop();
let failed = 0;
for (const p of want) {
  const rs = got.get(p);
  if (!rs) {
    console.log(`${p}: no results`);
    failed++;
    continue;
  }
  console.log(`${p}: ${rs.filter((r) => r.pass).length}/${rs.length}`);
  for (const r of rs) if (!r.pass) (failed++, console.log(`  FAIL ${r.name}: ${r.detail}`));
  // Measurements, pass or fail.
  for (const r of rs) if (r.pass && r.name.includes("scrub")) console.log(`  ${r.name}: ${r.detail}`);
}
process.exit(failed ? 1 : 0);
