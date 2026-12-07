#!/usr/bin/env bun
// The testbench's "Run checks" on devices: launches the example app (a Release build, its JS
// bundled) into apps/react-native-example/src/dev/runner.tsx, which runs all 83 verify checks,
// plays every case on the scripted clock with the geometry checks of torph's site
// (verify-dom.ts), and posts each case here. Several devices share the cases (every nth).
//
//   bun tools/motion-compare/testbench-device.ts --ios <udid>[,<udid>…] | --android <serial>[,…]
//     [--port 8099] [--per-screen N] [--only <text>[,<text>…]] [--limit K] [--live <label>|none]
//     [--json out.json] [--dump <dir>] [--timeout 900]
//
// iOS: (SIMLOCK_IOS_DEVICE_SET picks a leased simulator's device set) the app gets `-torphRunPort P -torphRunShard i -torphRunShards n` as launch arguments.
// Android: `adb reverse tcp:8099 tcp:P`; the app asks localhost:8099 at start and gets its shard.
// The host decodes each change's rest and first-frame PNGs for the pixel check (`ink`). Prints
// pass/fail per case; exits 1 on any failure.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodePng } from "./png";

const args = process.argv.slice(2);
const flag = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined);
const list = (v?: string) => (v ? v.split(",").map((x) => x.trim()).filter(Boolean) : []);

const ios = list(flag("ios"));
const android = list(flag("android"));
if (!ios.length && !android.length) {
  console.error("usage: testbench-device.ts --ios <udid>[,<udid>…] | --android <serial>[,…] [--per-screen N] [--port 8099]");
  process.exit(2);
}
const port = Number(flag("port") ?? 8099);
// Several morphs on a screen keep the same per-case results as one (checked against 1 on all 83
// cases: iOS, and Android's release build, every check's metric identical).
const perScreen = Number(flag("per-screen") ?? 8);
const only = list(flag("only"));
const limit = flag("limit") ? Number(flag("limit")) : undefined;
const LIVE = ["Word reorder + exit", "Multiline reorder", "Long paragraph", "Tabular currency counter", "Typing a currency field"];
const live = flag("live") === "none" ? [] : flag("live") ? list(flag("live")) : LIVE;
const timeoutS = Number(flag("timeout") ?? 900);
const APP = "torphnative.example";
const adb = join(process.env.ANDROID_HOME ?? join(process.env.HOME!, "Library/Android/sdk"), "platform-tools/adb");

type Device = { platform: "ios" | "android"; id: string; shard: number };
const devices: Device[] = [...ios.map((id) => ({ platform: "ios" as const, id })), ...android.map((id) => ({ platform: "android" as const, id }))].map((d, shard) => ({ ...d, shard }));
const shards = devices.length;

type Check = { pass: boolean; detail: string; metric?: number };
type CaseResult = {
  key: string;
  mode: string;
  label: string;
  shard: number;
  platform: string;
  perScreen: number;
  changes: number;
  pass: boolean;
  checks: Record<string, Check>;
  ink?: { step: number; rest: string; first: string; scale: number }[];
  ms: number;
  error?: string;
};

// ── The pixel check: the first frame from rest against the rest frame ──

/** Pixels that differ by more than a quarter of the range, and the largest difference. */
function inkCheck(pairs: NonNullable<CaseResult["ink"]>): Check {
  if (!pairs.length) return { pass: true, detail: "no change from rest" };
  let worstCount = 0;
  let worstDiff = 0;
  let detail = "";
  for (const p of pairs) {
    if (!p.rest || !p.first) continue;
    const a = decodePng(Buffer.from(p.rest, "base64"));
    const b = decodePng(Buffer.from(p.first, "base64"));
    // The view may ease to another height: compare what both frames cover.
    const w = Math.min(a.width, b.width);
    const h = Math.min(a.height, b.height);
    let count = 0;
    let max = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * a.width + x) * 4;
        const j = (y * b.width + x) * 4;
        const d = Math.max(Math.abs(a.data[i]! - b.data[j]!), Math.abs(a.data[i + 1]! - b.data[j + 1]!), Math.abs(a.data[i + 2]! - b.data[j + 2]!), Math.abs(a.data[i + 3]! - b.data[j + 3]!));
        if (d > 64) count++;
        if (d > max) max = d;
      }
    if (count > worstCount || (count === worstCount && max > worstDiff)) {
      worstCount = count;
      worstDiff = max;
      detail = `change ${p.step}: ${count} px differ (> 25%), largest ${max}/255${a.height !== b.height ? `, heights ${a.height}→${b.height}px` : ""}`;
    }
  }
  return { pass: worstCount === 0, detail: detail || "identical", metric: worstCount };
}

// ── The server ──

const results = new Map<string, CaseResult>();
const verify = new Map<number, { results: { mode: string; label: string; pass: boolean; detail: string }[]; ms: number }>();
const done = new Map<number, { cases: number; msPerCase: number }>();
const errors: string[] = [];
// Android devices take the shards set aside for them, in order (iOS names its own at launch).
const androidShards = devices.filter((d) => d.platform === "android").map((d) => d.shard);
let nextAndroid = 0;
const started = Date.now();

const server = Bun.serve({
  port,
  maxRequestBodySize: 512 * 1024 * 1024,
  async fetch(req) {
    const url = new URL(req.url);
    if (req.method === "GET" && url.pathname === "/run/config") {
      // Launch arguments name the shard; a device without them (Android) takes the next one.
      const asked = url.searchParams.get("shard");
      const shard = asked !== null && asked !== "" ? Number(asked) : (androidShards[Math.min(nextAndroid++, androidShards.length - 1)] ?? 0);
      return Response.json({ shard, shards, perScreen, live, only: only.length ? only : undefined, limit });
    }
    if (req.method !== "POST") return new Response("not found", { status: 404 });
    const body = (await req.json()) as Record<string, unknown>;
    switch (url.pathname) {
      case "/run/hello":
        console.log(`[${body.platform} shard ${body.shard}] up: ${body.width}×${body.height}pt @${body.scale}x, ${body.perScreen}/screen`);
        break;
      case "/run/verify": {
        const v = body as unknown as { shard: number; results: { mode: string; label: string; pass: boolean; detail: string }[]; ms: number };
        verify.set(v.shard, v);
        console.log(`[shard ${v.shard}] verify ${v.results.filter((r) => r.pass).length}/${v.results.length} (${v.ms} ms)`);
        break;
      }
      case "/run/case": {
        const r = body as unknown as CaseResult;
        if (r.ink && flag("dump")) {
          // Each change's rest and first frame, to look at (--dump <dir>).
          mkdirSync(flag("dump")!, { recursive: true });
          for (const p of r.ink) {
            const name = `${r.key.replace(":", "-")}-${p.step}`;
            if (p.rest) writeFileSync(join(flag("dump")!, `${name}-rest.png`), Buffer.from(p.rest, "base64"));
            if (p.first) writeFileSync(join(flag("dump")!, `${name}-first.png`), Buffer.from(p.first, "base64"));
          }
        }
        if (r.ink) {
          r.checks.ink = inkCheck(r.ink);
          r.pass = r.pass && r.checks.ink.pass;
          delete r.ink;
        }
        results.set(r.key, r);
        process.stdout.write(`${r.pass ? "." : "F"}`);
        break;
      }
      case "/run/frames": {
        const f = body as unknown as Check & { key: string };
        const r = results.get(f.key);
        if (r) {
          r.checks.frames = { pass: f.pass, detail: f.detail, metric: f.metric };
          r.pass = r.pass && f.pass;
        }
        break;
      }
      case "/run/done":
        done.set(body.shard as number, body as unknown as { cases: number; msPerCase: number });
        console.log(`\n[shard ${body.shard}] done: ${body.cases} cases, ${Math.round(body.msPerCase as number)} ms/case`);
        break;
      case "/run/error":
        errors.push(`shard ${body.shard}: ${body.error}`);
        console.error(`\n[shard ${body.shard}] error: ${body.error}`);
        done.set(body.shard as number, { cases: 0, msPerCase: 0 });
        break;
    }
    return new Response("ok");
  },
});

// ── Launch ──

function sh(cmd: string, argv: string[]) {
  const r = spawnSync(cmd, argv, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd} ${argv.join(" ")}: ${r.stderr || r.stdout}`);
  return r.stdout;
}
// A leased simulator lives in its own device set (Simlock's SIMLOCK_IOS_DEVICE_SET).
const simctl = [...(process.env.SIMLOCK_IOS_DEVICE_SET ? ["--set", process.env.SIMLOCK_IOS_DEVICE_SET] : [])];
for (const d of devices) {
  if (d.platform === "ios") {
    spawnSync("xcrun", ["simctl", ...simctl, "terminate", d.id, APP]);
    sh("xcrun", ["simctl", ...simctl, "launch", d.id, APP, "-torphRunPort", String(port), "-torphRunShard", String(d.shard), "-torphRunShards", String(shards)]);
  } else {
    const a = (...x: string[]) => sh(adb, ["-s", d.id, ...x]);
    a("reverse", "tcp:8099", `tcp:${port}`);
    a("shell", "am", "force-stop", APP);
    // The launcher activity by name: monkey exits non-zero on an emulator without keys.
    a("shell", "am", "start", "-n", `${APP}/.MainActivity`);
  }
  console.log(`launched ${d.platform} ${d.id} as shard ${d.shard}/${shards}`);
}

while (done.size < shards && Date.now() - started < timeoutS * 1000) await Bun.sleep(500);
server.stop(true);
// A leftover reverse would make the next launch wait on a host that is gone.
for (const d of devices) if (d.platform === "android") spawnSync(adb, ["-s", d.id, "reverse", "--remove", "tcp:8099"]);
const timedOut = done.size < shards;

// ── Report ──

const all = [...results.values()].sort((a, b) => (a.mode === b.mode ? Number(a.key.split(":")[1]) - Number(b.key.split(":")[1]) : a.mode < b.mode ? 1 : -1));
console.log("");
for (const r of all) {
  const failed = Object.entries(r.checks).filter(([, c]) => !c.pass);
  console.log(`${r.pass ? "PASS" : "FAIL"}  ${r.mode.padEnd(7)} ${r.label}${r.error ? `  error: ${r.error}` : ""}`);
  for (const [name, c] of failed) console.log(`        ${name}: ${c.detail}`);
}
const v = verify.get(0) ?? [...verify.values()][0];
const verifyPass = v ? v.results.filter((r) => r.pass).length : 0;
if (v) for (const r of v.results.filter((x) => !x.pass)) console.log(`VERIFY FAIL ${r.mode}: ${r.label}: ${r.detail}`);
const failing = all.filter((r) => !r.pass);
const perCheck = new Map<string, [number, number]>();
for (const r of all) for (const [name, c] of Object.entries(r.checks)) {
  const [p, n] = perCheck.get(name) ?? [0, 0];
  perCheck.set(name, [p + (c.pass ? 1 : 0), n + 1]);
}
const ms = [...done.values()].filter((d) => d.cases).map((d) => d.msPerCase);
console.log(`\nverify ${verifyPass}/${v?.results.length ?? 0} · cases played ${all.length} · geometry ${all.length - failing.length}/${all.length} pass · ${perScreen}/screen · ${ms.length ? Math.round(ms.reduce((a, b) => a + b, 0) / ms.length) : "?"} ms/case per device · ${Math.round((Date.now() - started) / 1000)} s`);
console.log([...perCheck].map(([name, [p, n]]) => `${name} ${p}/${n}`).join(" · "));
if (timedOut) console.log(`timed out: ${shards - done.size} device(s) never finished`);
if (flag("json")) writeFileSync(flag("json")!, JSON.stringify({ perScreen, verify: v, cases: all, errors, msPerCase: ms }, null, 2));
process.exit(timedOut || failing.length || errors.length || !v || verifyPass !== v.results.length ? 1 : 0);
