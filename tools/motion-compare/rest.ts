#!/usr/bin/env bun
// At-rest pixel parity on device: the example app's parity screen shows its specimen matrix
// (fonts, tracking, line height, emoji, RTL, joined script, wrap, scaling) as React Native's <Text>,
// then as the native view in each look at rest; the device's own screenshots are diffed against
// <Text>. The bar is zero differing pixels. Exit 1 on any difference.
//   bun tools/motion-compare/rest.ts --android emulator-5590 [--ios <udid>]
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodePng, type Image } from "./png";

const args = process.argv.slice(2);
const flag = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined);
const android = flag("android");
const ios = flag("ios");
const out = join(import.meta.dir, "out/rest");
mkdirSync(out, { recursive: true });
const adb = join(process.env.ANDROID_HOME ?? join(process.env.HOME!, "Library/Android/sdk"), "platform-tools/adb");

type Region = { y: number; height: number };
type Shot = { image: Image; top: number; bottom: number; cases: Record<string, { top: number; bottom: number }> };
const shots = new Map<string, Map<string, Shot>>();
const want = [android && "android", ios && "ios"].filter(Boolean) as string[];
const finished = new Set<string>();
let finish: () => void;
const done = new Promise<void>((r) => (finish = r));

const server = Bun.serve({
  port: 8098,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/ping") return new Response("parity");
    if (url.pathname === "/shot") {
      const body = (await req.json()) as { mode: string; platform: string; window: number; region: Region; cases?: Record<string, Region> };
      const image =
        body.platform === "ios"
          ? await (async () => {
              const file = join(out, `ios-${body.mode}.png`);
              spawnSync("xcrun", [...simctl, "io", ios!, "screenshot", file]);
              return decodePng(await Bun.file(file).bytes());
            })()
          : (() => {
              const png = spawnSync(adb, ["-s", android!, "exec-out", "screencap", "-p"], { maxBuffer: 64 << 20 }).stdout;
              writeFileSync(join(out, `android-${body.mode}.png`), png);
              return decodePng(new Uint8Array(png));
            })();
      const scale = image.width / body.window;
      const top = Math.floor(body.region.y * scale);
      const bottom = Math.ceil((body.region.y + body.region.height) * scale);
      if (!shots.has(body.platform)) shots.set(body.platform, new Map());
      // Named cases (ParityLab's `case` rows, e.g. 'tabular'): each also diffed on its own.
      const cases = Object.fromEntries(
        Object.entries(body.cases ?? {}).map(([k, r]) => [k, { top: Math.floor(r.y * scale), bottom: Math.ceil((r.y + r.height) * scale) }]),
      );
      shots.get(body.platform)!.set(body.mode, { image, top, bottom, cases });
      return new Response("ok");
    }
    if (url.pathname === "/done") {
      finished.add(((await req.json()) as { platform: string }).platform);
      if (want.every((p) => finished.has(p))) finish();
      return new Response("ok");
    }
    return new Response("ok");
  },
});

if (android) {
  spawnSync(adb, ["-s", android, "reverse", "tcp:8098", "tcp:8098"]);
  spawnSync(adb, ["-s", android, "shell", "am", "force-stop", "torphnative.example"]);
  spawnSync(adb, ["-s", android, "shell", "am", "start", "-n", "torphnative.example/.MainActivity"]);
}
// A leased simulator lives in its own device set (SIMLOCK_IOS_DEVICE_SET), as testbench-device.ts.
const simctl = process.env.SIMLOCK_IOS_DEVICE_SET ? ["simctl", "--set", process.env.SIMLOCK_IOS_DEVICE_SET] : ["simctl"];
if (ios) {
  spawnSync("xcrun", [...simctl, "terminate", ios, "torphnative.example"]);
  spawnSync("xcrun", [...simctl, "launch", ios, "torphnative.example"]);
}
await Promise.race([done, new Promise((r) => setTimeout(r, 90_000))]);
server.stop();

let failed = 0;
for (const p of want) {
  const modes = shots.get(p);
  const text = modes?.get("text");
  if (!modes || !text) {
    console.log(`${p}: no screenshots`);
    failed++;
    continue;
  }
  for (const [mode, shot] of modes) {
    if (mode === "text") continue;
    const a = text.image, b = shot.image;
    const diff = (top: number, bottom: number) => {
      let differing = 0, worst = 0;
      for (let y = top; y < Math.min(bottom, a.height, b.height); y++) {
        for (let x = 0; x < Math.min(a.width, b.width); x++) {
          const i = (y * a.width + x) * 4;
          let d = 0;
          for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(a.data[i + c]! - b.data[i + c]!));
          if (d) (differing++, (worst = Math.max(worst, d)));
        }
      }
      return { differing, worst };
    };
    const { differing, worst } = diff(text.top, text.bottom);
    if (differing) failed++;
    console.log(`${p} ${mode.padEnd(8)} vs <Text>: ${differing} differing px${differing ? `, max delta ${worst}/255` : ""}`);
    // Each named case's row on its own (within the whole above, so it adds no failure of its own).
    for (const [name, r] of Object.entries(text.cases)) {
      const c = diff(r.top, r.bottom);
      console.log(`${p} ${mode.padEnd(8)}   ${name} vs <Text>: ${c.differing} differing px${c.differing ? `, max delta ${c.worst}/255` : ""}`);
    }
  }
}
process.exit(failed ? 1 : 0);
