#!/usr/bin/env bun
// Frame cost per look on Android (benchmarks/README.md): the example app's BenchCountup screen
// (apps/react-native-example/src/dev/BenchCountup.tsx) runs each look's first change and a steady
// stream of changes; this host times each phase. Per phase: UI-thread ms per frame (framestats
// HandleInputStart → SyncQueued: animation callbacks, layout, recording), p50/p95/p99, and ms per
// change. First-change setup per look comes from the renderer's "torph.setup:<preset>" trace counter.
//
//   bun tools/motion-compare/bench.ts --android <serial>   (a Release build installed, or Metro on 8097)
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const args = process.argv.slice(2);
const serial = args.includes("--android") ? args[args.indexOf("--android") + 1] : undefined;
if (!serial) {
  console.error("usage: bench.ts --android <serial>");
  process.exit(2);
}
const adb = join(process.env.ANDROID_HOME ?? join(process.env.HOME!, "Library/Android/sdk"), "platform-tools/adb");
const a = (...x: string[]) => spawnSync(adb, ["-s", serial, ...x], { encoding: "utf8", maxBuffer: 1 << 26 }).stdout;
const PKG = "torphnative.example";
const STEPS = 23; // tween("$100", "$1,250") and back: 23 values each way
const out: Record<string, unknown>[] = [];
// First-change setup per plugin list, from the renderer's "torph.setup:<preset>" trace counter (us):
// the first 2 of each look are warm-up.
const setupRows: { preset: string; n: number; p50: number; p95: number }[] = [];
function setup(trace: string) {
  const by = new Map<string, number[]>();
  for (const m of trace.matchAll(/C\|\d+\|torph\.setup:([^|]+)\|(\d+)/g)) {
    const list = by.get(m[1]!) ?? [];
    list.push(Number(m[2]) / 1000);
    by.set(m[1]!, list);
  }
  for (const [preset, all] of by) {
    const xs = all.slice(2).sort((x, y) => x - y);
    if (!xs.length) continue;
    const q = (p: number) => xs[Math.min(xs.length - 1, Math.ceil(xs.length * p) - 1)]!;
    setupRows.push({ preset, n: xs.length, p50: q(0.5), p95: q(0.95) });
  }
}
// Every frame seen this phase, by its vsync: UI-thread ms (HandleInputStart → SyncQueued).
const frames = new Map<string, number>();
let poll: ReturnType<typeof setInterval> | undefined;
function collect() {
  const g = a("shell", "dumpsys", "gfxinfo", PKG, "framestats");
  let hdr: string[] | null = null;
  for (const l of g.split("\n").map((x) => x.trim())) {
    if (l.startsWith("Flags,")) { hdr = l.replace(/,$/, "").split(","); continue; }
    if (!hdr || !/^\d/.test(l)) continue;
    const v = l.replace(/,$/, "").split(",").map(Number);
    const r = Object.fromEntries(hdr.map((h, i) => [h, v[i]!]));
    if (r.Flags !== 0) continue;
    frames.set(String(r.IntendedVsync), (r.SyncQueued! - r.HandleInputStart!) / 1e6);
  }
}
let done: () => void;
const finished = new Promise<void>((r) => (done = r));
Bun.serve({ port: 8098, fetch(req) {
  const u = new URL(req.url);
  if (u.pathname === "/ping") return new Response("bench-countup");
  if (u.pathname === "/phase" && u.searchParams.get("name")!.startsWith("setup:")) {
    if (u.searchParams.get("edge") === "start") a("shell", "atrace", "--async_start", "-b", "32768", "-a", PKG, "view");
    else setup(a("shell", "atrace", "--async_stop"));
    return new Response("ok");
  }
  if (u.pathname === "/phase") {
    const name = u.searchParams.get("name")!;
    if (u.searchParams.get("edge") === "start") {
      a("shell", "dumpsys", "gfxinfo", PKG, "reset");
      frames.clear();
      // framestats holds the last 120 frames only: read it every second through the phase.
      poll = setInterval(collect, 1000);
    } else {
      clearInterval(poll);
      collect();
      const ui = [...frames.values()];
      ui.sort((x, y) => x - y);
      const q = (p: number) => +ui[Math.min(ui.length - 1, Math.floor(ui.length * p))]!.toFixed(2);
      const total = ui.reduce((s, x) => s + x, 0);
      const changes = name === "steps" ? 10 * STEPS : 10;
      out.push({ phase: name, frames: ui.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), totalMs: +total.toFixed(1), perChangeMs: +(total / changes).toFixed(2), perTweenMs: +(total / 10).toFixed(1) });
    }
  }
  if (u.pathname === "/done") done();
  return new Response("ok");
}});
a("reverse", "tcp:8098", "tcp:8098");
a("reverse", "tcp:8097", "tcp:8097");
a("shell", "am", "force-stop", PKG);
a("shell", "am", "start", "-n", `${PKG}/.MainActivity`);
await Promise.race([finished, new Promise((r) => setTimeout(r, 2400000))]);
console.log(JSON.stringify(out, null, 1));
// The perf gate's setup line: first-change setup p95 within classic's + 2 ms.
const base = setupRows.find((r) => r.preset === "classic");
for (const r of setupRows) {
  const ok = base ? r.p95 <= base.p95 + 2 : false;
  console.log(`setup ${r.preset.padEnd(10)} n=${r.n} p50 ${r.p50.toFixed(2)} ms p95 ${r.p95.toFixed(2)} ms  ${ok ? "PASS" : "FAIL"} (<= classic ${base?.p95.toFixed(2)} + 2)`);
}
process.exit(0);
