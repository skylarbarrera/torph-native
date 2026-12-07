#!/usr/bin/env bun
// Frame bridge round trips, on device: once per process, when its first text view's renderer
// starts (Android: any debuggable build; iOS: launched with -torphBridgeTest YES), each logs its
// result under "TorphBridge".
//
//   bun tools/motion-compare/bridge.ts --android <serial> --ios <sim udid>   (Metro on, the example app installed)
//
// - Android: TorphCoreJni.cpp writes two Frames with every field distinct (nativeDebugFrames, through
//   the same packer as nativeSample); TorphFrame.roundTrip reads them back by field name.
// - iOS: TorphMorphFrame.debugFrames builds them through the initializer sampleAtMs uses;
//   TorphBridgeTest.roundTrip reads every property back.
// - React Native's snapshot path carries pixels only (no Frame fields), so it has no bridge of its own.
// Exit 1 on any FAIL or a missing result.
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const androidSerial = flag("android");
// --negative: the writers give each frame the other frame's values (and swap turnX and turnY); every
// platform must FAIL on every field.
const negative = args.includes("--negative");
// Every Frame field both round trips read (TorphFrame.kt, TorphBridgeTest.swift).
const FIELDS = ["x", "y", "width", "height", "opacity", "scale", "originX", "originY", "dx", "dy", "rotate", "blur",
  "clipTop", "clipBottom", "tint", "roll", "rollFrom", "rollDir", "rollSteps", "slotInset", "rollSpacing", "caret",
  "rotateX", "rotateY", "perspective", "turnX", "turnY", "turnZ", "clipSides", "glyph", "backfaceHidden",
  "ma", "mb", "mc", "md", "mOriginX", "mOriginY", "glow", "glowAlpha", "split", "slot", "feather", "phase"];
const iosSim = flag("ios");
const APP = "torphnative.example";
const adb = join(process.env.ANDROID_HOME ?? join(process.env.HOME!, "Library/Android/sdk"), "platform-tools/adb");
const run = (cmd: string, argv: string[]) => spawnSync(cmd, argv, { encoding: "utf8" });
let failed = false;
const report = (platform: string, line: string | undefined) => {
  if (!line) {
    console.log(`${platform}: no TorphBridge result`);
    failed = true;
    return;
  }
  console.log(`${platform}: ${line}`);
  if (negative) {
    // Every field must be caught: the writer gave each frame the other frame's values.
    const missed = FIELDS.filter((f) => !new RegExp(`frame 0 (box\\.)?${f}:`).test(line));
    if (!/negative control\): FAIL /.test(line) || missed.length) failed = true;
    console.log(`${platform}: negative control caught ${FIELDS.length - missed.length}/${FIELDS.length} fields${missed.length ? `; missed ${missed.join(", ")}` : ""}`);
  } else if (!/: PASS /.test(line)) failed = true;
};

if (androidSerial) {
  const a = (...x: string[]) => run(adb, ["-s", androidSerial, ...x]);
  a("shell", "settings", "put", "global", "torph_bridge_negative", negative ? "1" : "0");
  // A release build runs the round trip only when asked.
  a("shell", "settings", "put", "global", "torph_bridge_test", "1");
  a("logcat", "-c");
  a("shell", "am", "force-stop", APP);
  a("shell", "am", "start", "-n", `${APP}/.MainActivity`);
  let line: string | undefined;
  for (let i = 0; i < 60 && !line; i++) {
    await Bun.sleep(1000);
    line = a("logcat", "-d", "-s", "TorphBridge:I").stdout.split("\n").find((l) => l.includes("round trip"));
  }
  a("shell", "settings", "put", "global", "torph_bridge_test", "0");
  report("android", line?.replace(/^.*TorphBridge: /, ""));
}
if (iosSim) {
  run("xcrun", ["simctl", "terminate", iosSim, APP]);
  const started = new Date();
  run("xcrun", ["simctl", "launch", iosSim, APP, "-torphBridgeTest", "YES", "-torphBridgeNegative", negative ? "YES" : "NO"]);
  let line: string | undefined;
  for (let i = 0; i < 30 && !line; i++) {
    await Bun.sleep(2000);
    const p = (n: number) => String(n).padStart(2, "0");
    const since = `${started.getFullYear()}-${p(started.getMonth() + 1)}-${p(started.getDate())} ${p(started.getHours())}:${p(started.getMinutes())}:${p(started.getSeconds())}`;
    const out = run("xcrun", ["simctl", "spawn", iosSim, "log", "show", "--style", "compact", "--start", since,
      "--predicate", 'eventMessage CONTAINS "TorphBridge"']).stdout;
    // Numbered parts ("[i/n]: …"), in order, joined into one result.
    const parts = out.split("\n").filter((l) => l.includes("round trip [") || l.includes("control) ["));
    const total = Number(parts[0]?.match(/\[\d+\/(\d+)\]/)?.[1] ?? 0);
    if (total && parts.length >= total) {
      const body = parts.slice(0, total).map((l) => l.replace(/^.*?\[\d+\/\d+\]: /, "")).join("");
      line = parts[0]!.replace(/ \[\d+\/\d+\]: .*$/, `: ${body}`);
    }
  }
  report("ios", line?.replace(/^.*TorphBridge: /, ""));
}
if (!androidSerial && !iosSim) {
  console.error("usage: bun tools/motion-compare/bridge.ts [--android <serial>] [--ios <udid>]");
  process.exit(2);
}
process.exit(failed ? 1 : 0);
