#!/usr/bin/env bun
// The visual oracle: torph on the web against the native renderers, box by box, on one
// deterministic clock. See README.md ("oracle.ts").
//
//   bun tools/motion-compare/oracle.ts --torph <checkout> [--android <serial>] [--ios <udid>] [--case text] [--out dir]
//
// Both sides run the same timestamped script: `[{ t, change }, { t, sample: true }, …]`, t in ms
// from the script's start, after the case's first value (`a`) has settled.
// - Web: a virtual clock in the page (fake setTimeout/setInterval/requestAnimationFrame,
//   performance.now and Date.now; every Web Animation paused and its currentTime set from the
//   clock, finished for real when the clock passes its end; microtasks and events flushed after
//   each step), advanced event by event, so animations made later from promises and timers, and
//   timer or frame text writes, land at their real virtual times.
// - Native: the Lab screen holds the view's virtual clock at each script time (TextMorph
//   seekScript: a change lands at the script's time, no jump) and captures it box by box
//   (TextMorph capture).
// At each sample both sides give: each box's identity and text, the root's bounds, each box drawn
// alone, and the composited frame. compare() checks per box: centroid, ink, spatial colour, and
// per sample the visible text and the root's bounds. Exit 1 on any failure, a missing device
// capture, an unknown preset, or a skipped capture.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { chromium, type Page } from "playwright-core";
import { decodePng, type Image } from "./png";

const here = dirname(new URL(import.meta.url).pathname);
const repo = resolve(here, "../..");
const args = process.argv.slice(2);
const flag = (name: string, fallback?: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const torph = resolve(flag("torph") ?? "");
if (!existsSync(join(torph, "packages/torph/src/index.ts"))) {
  console.error("usage: bun tools/motion-compare/oracle.ts --torph <checkout> [--android <serial>] [--ios <udid>] [--case text] [--out dir]");
  process.exit(2);
}
/** Compare a previous run's captures again (its out dir), with no browser or device. */
const replay = flag("replay");
const androidSerial = flag("android");
const iosSim = flag("ios");
const only = flag("case");
// --batch N: the device runs up to N scripted cases on screen at once (1: one at a time).
const batch = Math.max(1, Number(flag("batch", "1")));
// --every K: keep every Kth sample of each case (iterating; the final sweep keeps them all).
const every = Math.max(1, Number(flag("every", "1")));
const out = resolve(flag("out", join(repo, "tools/motion-compare/out/oracle")) as string);
const chrome = flag("chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome") as string;
const PORT = 8098;
const APP = "torphnative.example";
const adb = join(process.env.ANDROID_HOME ?? join(process.env.HOME!, "Library/Android/sdk"), "platform-tools/adb");

// ── Cases ──
// The script format, shared by both sides.
type Step = { t: number; change: string } | { t: number; sample: true };
// The looks both sides know: the web's plugin factory per name, the engine's preset by the same name.
const PRESETS = ["classic", "blur", "slot", "wave", "mask", "trend", "odometer", "inflate", "stamp", "typewriter", "ripple", "roll", "reveal", "lookalike", "scramble", "flap", "smoke", "squash", "neon", "glitch"] as const;
type Preset = (typeof PRESETS)[number];
type Font = { family: string; size: number; weight?: number; lineHeight?: number };
// `options`: the plugin's options, passed to the web factory and as the engine member's query.
type Case = { id: string; a: string; preset: Preset; font: Font; padding: number; script: Step[]; legacy?: boolean; options?: Record<string, string | number | boolean> };
/** The engine's member for a case: its preset with its options as a query (as presetOf encodes). */
const memberOf = (c: Case) => {
  const q = Object.entries(c.options ?? {}).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return q.length ? `${c.preset}?${q.join("&")}` : c.preset;
};
const steps = (to: number, every: number) => Array.from({ length: Math.floor(to / every) + 1 }, (_, i) => i * every);
const SN = (size: number, weight = 500): Font => ({ family: "SN Pro", size, weight });
const INTER = (size: number, weight = 400): Font => ({ family: "Inter", size, weight });
/** visual.ts's single change at t 0, sampled at its times. */
const once = (id: string, a: string, b: string, preset: Preset, times: number[], font: Font, padding: number): Case => ({
  id, a, preset, font, padding, legacy: true,
  script: [{ t: 0, change: b }, ...times.map((t) => ({ t, sample: true as const }))],
});
/** A second change mid-motion; samples every 20ms, and a frame either side of each change. */
const interrupt = (id: string, a: string, b: string, c: string, at: number, preset: Preset, until: number, font: Font, padding: number): Case => ({
  id, a, preset, font, padding,
  script: [
    { t: 0, change: b },
    { t: at, change: c },
    ...[...new Set([...steps(until, 20), 1, at - 1, at + 1, at + 17])].sort((x, y) => x - y).map((t) => ({ t, sample: true as const })),
  ],
});
// visual.ts's 19 cases, the same texts, fonts, times and padding.
const LEGACY: Case[] = [
  once("copy-blur", "Copy", "Copied", "blur", steps(1200, 60), SN(16), 24),
  once("copied-blur", "Copied", "Copy", "blur", steps(1200, 60), SN(16), 24),
  once("action-classic", "Processing Transaction", "Transaction Safe", "classic", steps(600, 40), SN(16), 24),
  once("amount-classic", "$1,234.56", "$12,345.67", "classic", steps(600, 40), SN(36, 600), 40),
  once("greeting-classic", "Hello", "Bonjour", "classic", steps(600, 40), SN(16), 24),
  once("rtl-classic", "שלום עולם", "שלום חברים", "classic", steps(600, 40), INTER(20), 32),
  once("words-slot", "hello world", "world hello", "slot", steps(600, 40), INTER(20), 24),
  once("copy-wave", "Copy Address", "Address Copied", "wave", steps(1500, 75), SN(20, 600), 32),
  once("tone-mask", "Direct", "Friendly", "mask", steps(720, 40), SN(16), 24),
  once("delta-trend", "+2.4%", "+11.2%", "trend", steps(1000, 100), SN(20, 600), 24),
  once("earned-odometer", "$1,204.42", "$1,207.95", "odometer", steps(600, 40), SN(36, 600), 40),
  once("down-odometer", "$1,207.95", "$1,203.18", "odometer", steps(600, 40), SN(36, 600), 40),
  once("grow-odometer", "$987", "$1,002", "odometer", steps(600, 40), SN(36, 600), 40),
  once("headline-mask", "Ship text that moves", "Ship words that land", "mask", steps(720, 40), INTER(20), 32),
  once("runs-blur", "the quick brown fox", "the slow brown fox", "blur", steps(1200, 60), SN(16), 24),
  once("rtl-rest", "שלום עולם", "שלום עולם", "classic", [0], INTER(20), 32),
  ...[400, 500, 600].map((w) => once(`weight-${w}`, "Copied", "Copied", "classic", [0], SN(16, w), 24)),
];
// Interruptions: the second change at 120ms, mid-motion.
const INTERRUPTS: Case[] = [
  interrupt("interrupt-classic", "Hello", "Bonjour", "Hola", 120, "classic", 900, SN(24), 32),
  interrupt("interrupt-blur", "Copy", "Copied", "Copy", 120, "blur", 1400, SN(16), 24),
  interrupt("interrupt-mask", "Direct", "Friendly", "Formal", 120, "mask", 1000, SN(16), 24),
  // The inflate goldens' cases: every box scales while it moves (the transform order).
  interrupt("interrupt-inflate", "one", "three", "two", 160, "inflate", 1000, SN(24), 40),
];
// Scale and move at once (the inflate goldens' exit and growth cases).
const SCALED: Case[] = [
  once("inflate-exit", "cat", "dog", "inflate", steps(700, 20), SN(24), 40),
  once("inflate-grow", "hello", "hello world", "inflate", steps(700, 20), SN(24), 40),
];
// Step 4: stamp (a root effect: the whole line shudders at impact) and typewriter (keystrokes in
// reverse then in order, absolute ms, and the caret), each once and interrupted.
const STEP4: Case[] = [
  once("stamp-slam", "Draft", "Approved", "stamp", steps(700, 20), SN(24), 40),
  interrupt("interrupt-stamp", "Draft", "Approved", "Sent", 160, "stamp", 1100, SN(24), 40),
  once("typewriter-type", "Saving", "Saved!", "typewriter", steps(600, 15), SN(24), 40),
  interrupt("interrupt-typewriter", "Saving", "Saved!", "Sent", 100, "typewriter", 900, SN(24), 40),
];
// Step 6, C5's 3D looks: perspective calibration (roll: rotateX about an axis behind the text;
// reveal: rotateY per character, its glyph swapped at the half-turn), then mask's tilt and sideways.
const with_ = (c: Case, options: Case["options"]): Case => ({ ...c, options });
const STEP6: Case[] = [
  once("roll-turn", "Monday", "Tuesday", "roll", steps(600, 20), SN(24), 40),
  with_(once("roll-down", "Monday", "Tuesday", "roll", steps(600, 20), SN(24), 40), { direction: "down" }),
  interrupt("interrupt-roll", "Monday", "Tuesday", "Wednesday", 160, "roll", 1000, SN(24), 40),
  once("reveal-turn", "1234", "5678", "reveal", steps(700, 20), SN(24), 40),
  interrupt("interrupt-reveal", "1234", "5678", "9012", 160, "reveal", 1100, SN(24), 40),
  with_(once("mask-tilt", "Direct", "Friendly", "mask", steps(720, 20), SN(24), 40), { tilt: 30 }),
  with_(once("mask-left", "Direct", "Friendly", "mask", steps(720, 20), SN(24), 40), { from: "left" }),
  with_(once("mask-right-tilt", "Direct", "Friendly", "mask", steps(720, 20), SN(24), 40), { from: "right", tilt: 30 }),
  with_(interrupt("interrupt-mask-tilt", "Direct", "Friendly", "Formal", 120, "mask", 1000, SN(24), 40), { tilt: 30 }),
];
// Step 7, C6 glyph programs: lookalike's steps (timers), scramble's seeded random glyphs (frames),
// flap's faces folding on C5's turn and the tile clip; each once and interrupted.
const STEP7: Case[] = [
  once("lookalike-step", "Hello", "Help!", "lookalike", steps(600, 15), SN(24), 40),
  interrupt("interrupt-lookalike", "Hello", "Help!", "Jello", 160, "lookalike", 1000, SN(24), 40),
  once("scramble-in", "hello", "world", "scramble", steps(600, 15), SN(24), 40),
  interrupt("interrupt-scramble", "hello", "world", "help", 160, "scramble", 1000, SN(24), 40),
  once("flap-board", "NYC", "LAX", "flap", steps(600, 15), SN(24), 40),
  interrupt("interrupt-flap", "NYC", "LAX", "SFO", 160, "flap", 1000, SN(24), 40),
];
// Step 8, C5 in 2D: smoke (skew, rotation, swelling and blur per letter from its DRIFT table, the
// arrivals late and spread) and squash (uneven scale and lean about the baseline, a hop that only
// moving letters make), each once and interrupted mid-hop.
const STEP8: Case[] = [
  once("smoke-wisp", "fire", "smoke", "smoke", steps(800, 20), SN(24), 48),
  with_(once("smoke-rise", "hello world", "hello", "smoke", steps(800, 20), SN(24), 56), { rise: 2 }),
  interrupt("interrupt-smoke", "fire", "smoke", "ash", 160, "smoke", 1200, SN(24), 48),
  once("squash-hop", "red blue", "blue red", "squash", steps(800, 20), SN(24), 48),
  with_(once("squash-drop", "cat", "cart", "squash", steps(800, 20), SN(24), 48), { stretch: 0.3, hop: "8px" }),
  interrupt("interrupt-squash", "red blue", "blue red", "red", 160, "squash", 1200, SN(24), 48),
  // Step 8, C8 glyph copies: neon's stepped flicker and its blurred glow (the text's colour), and
  // glitch's seeded cuts (bands, shoves, the chromatic split in two tinted copies); each once and
  // interrupted. Glitch samples every 10ms: its cuts are 320/7 ≈ 46ms apart.
  once("neon-on", "OPEN", "CLOSED", "neon", steps(900, 15), SN(24), 40),
  interrupt("interrupt-neon", "OPEN", "CLOSED", "OPEN", 160, "neon", 1200, SN(24), 40),
  // glitch is cut (step 8): glitch-cut, "online" → "offline", and interrupt-glitch, → "unknown" at 160,
  // failed on both platforms. A ligature run ("fli") matched apart from Chrome's (identity, visible
  // text, ink 10–21 points at every sample), and after the interruption arriving letters sat up to
  // 6.7pt from Chrome's for ~300ms (ink off by up to 100 points).
];
// glitch (cut in step 8), kept for its retry: run only when asked for by --case.
const GLITCH: Case[] = [
  once("glitch-cut", "online", "offline", "glitch", steps(600, 10), SN(24), 40),
  interrupt("interrupt-glitch", "online", "offline", "unknown", 160, "glitch", 1000, SN(24), 40),
];
// Ligatures (fi, fl, ffi in SN Pro) across changes: whole-word looks and per-letter ones.
const LIGATURES: Case[] = [
  once("lig-classic", "office", "offline", "classic", steps(600, 20), SN(24), 40),
  once("lig-classic-fi", "find it", "fluff it", "classic", steps(600, 20), SN(24), 40),
  once("lig-stamp", "office", "offline", "stamp", steps(700, 20), SN(24), 40),
  once("lig-ripple", "affix", "offline", "ripple", steps(700, 20), SN(24), 40),
  once("lig-lookalike", "office", "offline", "lookalike", steps(600, 20), SN(24), 40),
  once("lig-typewriter", "fist", "flat", "typewriter", steps(600, 20), SN(24), 40),
];
const CASES = [...LEGACY, ...INTERRUPTS, ...SCALED, ...STEP4, ...STEP6, ...STEP7, ...STEP8, ...LIGATURES, ...(only?.includes("glitch") ? GLITCH : [])]
  .filter((c) => !only || only.split(",").some((o) => c.id.includes(o)))
  .map((c) => (every === 1 ? c : { ...c, script: c.script.filter((s) => !("sample" in s) || c.script.indexOf(s) % every === 0 || s.t === 0) }))
  // --pad P: at least P pt of capture padding around each view (a look that reaches far past its
  // box: smoke's rise and blur, stamp's slam), so nothing it draws runs off the capture.
  .map((c) => (flag("pad") ? { ...c, padding: Math.max(c.padding, Number(flag("pad"))) } : c));
for (const c of CASES) if (!PRESETS.includes(c.preset)) throw new Error(`${c.id}: unknown preset ${c.preset}`);
const samplesOf = (c: Case) => c.script.filter((s): s is { t: number; sample: true } => "sample" in s).map((s) => s.t);
const lastChange = (c: Case) => [...c.script].reverse().find((s): s is { t: number; change: string } => "change" in s)?.change ?? c.a;

/**
 * Known platform differences, each with its reason: allowed, not silent. Every allowance used is
 * listed in the report.
 */
const ALLOW: { platform: string; cases: RegExp; check: "edge-on" | "layer-ink" | "chain-frame" | "band-sliver" | "add-lens" | "end-frame" | "blur-tail" | "leaving-rest" | "turn-rest" | "turn-interp" | "sides-edge" | "rest-y" | "rest-x" | "colour" | "colour-rgb" | "ink" | "text" | "root" | "root-snap" | "capture-edge" | "box-rest" | "pixel-snap" | "slot-band" | "scaled-rest" | "band-edge" | "wheel-pitch" | "number-name"; limit: number; reason: string }[] = [
  { platform: "android", cases: /./, check: "rest-y", limit: 4.5, reason: "Android's line box is taller for the same font: the glyphs rest ~3.6pt lower than the web's (known since rest.ts; motion is compared from each platform's rest)." },
  { platform: "android", cases: /./, check: "box-rest", limit: 1.5, reason: "Skia's glyph advances differ from Chrome's: boxes along a line rest up to ~1.3pt from the web's, beyond the text's average (measured per box; its motion is compared from there)." },
  { platform: "ios", cases: /./, check: "box-rest", limit: 1, reason: "CoreText's advances and line box: boxes rest up to ~0.8pt from the web's, beyond the text's average (measured per box; its motion is compared from there)." },
  { platform: "ios", cases: /^rtl-/, check: "box-rest", limit: 3.8, reason: "None of the shipped faces (Inter, SN Pro, a licensed face) has Hebrew, so each platform draws it in its own system fallback, and iOS's is a different, narrower face: 'שלום עולם' is 79.7pt of ink across on iOS against 92.3pt in Chrome (Android 88.4), with 22% less ink. Its boxes rest where that face's advances put them: measured 3.75pt (rtl-classic 'שלום'), 2.57 and 2.37." },
  { platform: "*", cases: /./, check: "pixel-snap", limit: -1, reason: "Per-box centroids sit on each device's pixel grid (1/2.625pt, 1/3pt) where Chrome's are fractional: up to 0.5pt plus one device pixel." },
  { platform: "android", cases: /./, check: "slot-band", limit: 5, reason: "A slot's band follows the line box, and Android's is taller with the glyphs ~1.2-3.6pt lower in it (the known rest offset), so a digit or masked word crossing its band shows a different part of itself: measured up to 4.6pt (odometer wheels) and 10 points of ink." },
  { platform: "ios", cases: /typewriter/, check: "ink", limit: 0.085, reason: "CoreText draws SN Pro 24's 'n' and '!' 5.1-5.7 points of their ink off Chrome's at rest; while a letter holds the caret, the bar spans the box's line height, which follows CoreText's line box, adding up to 3.1 points (8.2 measured)." },
  { platform: "android", cases: /typewriter/, check: "ink", limit: 0.075, reason: "SN Pro 24's thin 'i' (stem and dot) rasterises 7.0 points of its ink lighter on Android than in Chrome, at rest as in motion: measured at t=0, before anything moves, and constant through the case." },
  { platform: "android", cases: /inflate|stamp|ripple|caseless/, check: "scaled-rest", limit: 1.1, reason: "A box scaled about its centre carries its glyphs' rest offset (Android's ~1.6pt lower) scaled too, so at scale s it sits (1 − s) of that from the full-size offset: measured up to 1.02pt." },
  { platform: "*", cases: /./, check: "capture-edge", limit: 1, reason: "A box partly outside the capture window (the view's box plus padding; the platforms' views differ in height) has a different visible part on each side: its centroid, ink and colour aren't compared at that sample." },
  { platform: "*", cases: /./, check: "root-snap", limit: 1, reason: "React Native lays the view out on whole device pixels (1/2.625pt on the emulator, 1/3pt on the simulator), so a size mid-ease can sit up to one pixel past 0.5pt of the web's fractional one." },
  { platform: "android", cases: /./, check: "rest-x", limit: 1.5, reason: "Skia's glyph advances differ from Chrome's: the ink at rest sits up to ~1.3pt to one side for wide or large text (visual.ts's 'static' difference; motion is compared from each platform's rest)." },
  { platform: "ios", cases: /./, check: "rest-y", limit: 1, reason: "CoreText's line box differs from Chrome's for larger sizes: the ink at rest sits ~0.75pt lower for 20-36pt text (motion is compared from each platform's rest)." },
  { platform: "ios", cases: /^rtl-/, check: "root", limit: 12, reason: "iOS draws Hebrew in a fallback font: its advances and line box make the view 11.4pt narrower and 2.3pt taller at rest than Chrome's." },
  { platform: "ios", cases: /./, check: "root", limit: 1.01, reason: "CoreText's line box for SN Pro differs from Chrome's 'normal' line height (hhea ascent + descent + gap): the view rests 1.00pt taller at 36pt and 0.67pt shorter at 24pt, as <Text> does (rest.ts pins the view to <Text>); motion is compared beyond each platform's rest size." },
  { platform: "android", cases: /./, check: "root", limit: 8, reason: "The same taller line box makes the view taller at rest; root bounds are compared beyond each platform's rest size." },
  { platform: "*", cases: /./, check: "colour-rgb", limit: 1, reason: "Rasterisers: Chrome on macOS draws text ~17% heavier than Android and differs from CoreText at every antialiased edge, so a strict per-channel match is 60-75% even at rest. Gated on chroma (the ink's colour where both sides have ink, as a unit vector from white, within 24/255 per channel, ≥95% of those pixels); the strict share is reported." },
  { platform: "ios", cases: /^rtl-/, check: "colour", limit: 1, reason: "iOS draws Hebrew in a fallback font (the app ships no Hebrew face): different outlines, so pixels and ink differ; centroids still compare." },
  { platform: "ios", cases: /^rtl-/, check: "ink", limit: 1, reason: "As above: a fallback font's ink differs." },
  { platform: "ios", cases: /^rtl-/, check: "rest-x", limit: 6, reason: "As above: a fallback font's advances move the rest centroid." },
  { platform: "ios", cases: /^rtl-/, check: "rest-y", limit: 1.7, reason: "As above: the fallback face's own vertical metrics put its ink lower: measured 1.61pt (rtl-classic) and 1.47pt (rtl-rest)." },
  { platform: "*", cases: /roll|reveal|tilt|flap/, check: "edge-on", limit: 2.5, reason: "A box turned to within a few degrees of edge-on (projected under 2.5pt across, a few device pixels): Chrome draws the strip as nothing below ~0.5pt and the devices as a one-pixel line at the box's opacity (≤ 1.3pt² of ink), and above that each rasteriser puts its few rows on its own pixel grid (centroids up to 1.23pt apart, measured). Its visibility, centroid and ink aren't compared at that sample." },
  { platform: "*", cases: /roll|reveal|tilt|flap/, check: "layer-ink", limit: 0.125, reason: "Chrome draws text in a 3D-transformed layer 10.8% heavier than flat (5563 vs 5025 px² for the same face) and keeps that layer at rotateX(0) while an effect fills; natively an unturned box is drawn flat, turned as heavy (iOS 5056 vs 4564). Ink is a share of each side's fullest frame, which is the heavy layer on the web and the flat face on device, so every 3D sample's ink is off by up to that ratio (measured up to 12.1 points); geometry (centroid) and colour are compared as usual." },
  { platform: "android", cases: /roll|reveal|tilt|flap/, check: "turn-rest", limit: 1.3, reason: "A turned box foreshortens toward its line box's axis, and Android's line box is taller with the glyphs ~1.6pt lower in it (the known rest offset): as it turns edge-on its ink moves from the glyphs' rest offset to the box's, up to 1.28pt (measured; iOS 0.2pt)." },
  { platform: "*", cases: /^interrupt-(roll|reveal|mask-tilt|flap)/, check: "turn-interp", limit: 1.7, reason: "Interrupted mid-turn, upstream's next motion starts from the transform it reads back (a matrix3d with the perspective folded in; reveal's second half reads it at the interruption and starts later), which Chrome interpolates to the next keyframe by matrix decomposition, not by angle as the engine does: within the morph after the interruption a turned box sits up to 1.64pt off the angle path (measured, both platforms alike)." },
  { platform: "*", cases: /^mask-(left|right)/, check: "sides-edge", limit: 0.21, reason: "Sideways, a letter is clipped at its own box's edges, and each platform's box rests where its advances put it (iOS ~0.2pt, Android up to 1.3pt from Chrome's): a letter sliding past its edge shows a one-pixel sliver on one side only, and a narrow letter's ink differs by up to 20.3 points mid-slide (measured, 'l')." },
  { platform: "*", cases: /reveal|flap/, check: "chain-frame", limit: 0.2, reason: "reveal's second half and flap's next face start when the previous turn's `finished` settles, which a browser (and the page's clock, at its next event: a frame or the sample itself) does after it ends, up to 16.7ms late; the engine starts it at the end. Early in the ease-out a character a few degrees further round shows up to 19.1 points more of its ink (measured, both platforms alike); its centroid and colour are compared as usual." },
  { platform: "android", cases: /mask/, check: "band-sliver", limit: 1.5, reason: "A masked letter's first sliver crossing its slot band's edge: Android's band follows its taller line box with the glyphs lower in it (the known rest offset, as slot-band), so at that sample one side shows a sliver under the visibility threshold and the other just over it: measured 1.26pt² web vs 0.25pt² device (interrupt-mask 'l', t=180) and 0.36 vs 0.18 (interrupt-mask-tilt 'd', t=180). Its visibility and visible text aren't compared at that sample." },
  { platform: "*", cases: /^interrupt-flap/, check: "add-lens", limit: 0.25, reason: "Interrupted, flap's new face folds additively over the old one still turning, each a \`perspective(20em) rotateX(…)\` of its own: Chrome concatenates both lists (two lenses), the engine sums the angles under one lens (the goldens' angles match exactly). Within the morph after the interruption a face's ink differs by up to 24.9 points (measured, one sample per platform)." },
  { platform: "*", cases: /./, check: "end-frame", limit: 1, reason: "At a sample on a morph's end the page still draws its last boxes (its last animation finishes on the next frame) while the device is back to plain text: that sample's ink is set aside (measured up to 20 points, squash's run box 'red' at t=720)." },
  { platform: "*", cases: /smoke/, check: "blur-tail", limit: 1.9, reason: "smoke blurs its letters up to several points while they fade and swell: Chrome's Gaussian and each device's blur (iOS a downsampled box approximation, Android RenderEffect) spread the faint tails differently, and the ink measure drops whatever is under 1/255. So a heavily blurred letter's ink differs by up to 28.4 points (iOS) and 16.6 (Android), and its centroid by up to 1.87pt (Android; iOS 1.18). A faint one (under 0.15 opacity) can fall under the visibility threshold on one side only. Measured on smoke-wisp, smoke-rise and interrupt-smoke; opacity matches exactly." },
  { platform: "ios", cases: /^interrupt-squash/, check: "leaving-rest", limit: 0.9, reason: "A box seen only while it leaves (\"b\", after the interruption) has no resting sample. Its reference is its last sample, still moving at 0.1 opacity and 0.63pt off its line, so it reads 0.87–0.88pt off from it. Its raw offset from Chrome is at most 0.62pt at every sample, within iOS's 1pt per-box advance difference (box-rest)." },
  { platform: "ios", cases: /^delta-trend$/, check: "rest-x", limit: 0.55, reason: "Not placement: the ink's extents match Chrome's to the pixel (24.67-84.33pt both) at rest. CoreText draws SN Pro 20 semibold lighter than Chrome and unevenly across glyphs ('+' 10% less ink, '%' 15% less), which pulls the ink-weighted centroid 0.53pt left (0.40 at t=0, before anything moves)." },
  { platform: "ios", cases: /mask/, check: "band-edge", limit: 0.08, reason: "A masked word crossing its band's edge: the band follows CoreText's line box, in which the glyphs sit ~0.4-0.75pt lower than in Chrome's (the known iOS rest offset), so a word mostly out of its band keeps a little more of itself: measured 7.7 points of its full ink (headline-mask 'moves' t=120, 20.3% shown vs 12.6%), 6.7 (interrupt-mask 'c' t=121) and 5.6 (interrupt-mask 'i' t=220). Compared only where a side shows under 90% of the word. Android's larger case is slot-band." },
  { platform: "ios", cases: /odometer/, check: "wheel-pitch", limit: 1.9, reason: "A wheel turns one line per digit, and a line is each platform's own: Chrome's 'normal' line height for SN Pro 36 rounds ascent and descent to whole pixels (35 + 11 = 46px), CoreText keeps 46.8pt (hhea 985 + 315 per 1000). Mid-turn a digit k lines from the stop sits 0.8k pt further along on iOS, so the digits either side of the band's edges show differently: measured 1.82pt (down-odometer's 9-digit wheel, t=160; top digit 0.2pt, the next 0.57pt from rest), 0.97-1.02 elsewhere. At rest (whole lines) it is 0." },
  { platform: "android", cases: /odometer/, check: "wheel-pitch", limit: 7.1, reason: "As iOS, with Android's taller line box: 49.9pt a line (win ascent + descent, 1077 + 300) against Chrome's 46, 3.9pt per digit turned, and the band itself sits on that line box with the glyphs ~3.5pt lower in it (slot-band): measured 7.06pt (down-odometer's 9-digit wheel, t=160) and 5.68pt (grow-odometer's 6-digit wheel, t=40); the rest stay within slot-band's 5pt. At rest it is 0." },
  { platform: "*", cases: /odometer|trend/, check: "number-name", limit: 1, reason: "classic, odometer and trend box a number's digits alike (one box per slot, the same ids and count) and the shared engine names them all \"classic\" (\"\\0pclassic\\05\" for the web's \"\\0podometer\\05\"); the web's odometer also mints its turning wheels fresh ids. Such boxes pair by the rest of their id, else by place, else (a turning wheel) by column; the case passes only if that pairing is one to one over the whole case, and every pair is then compared as usual." },
  { platform: "*", cases: /odometer/, check: "text", limit: 1, reason: "A turning wheel on the web is one column holding every digit it passes; natively it draws the turn from its digits. Visible text is compared only when no wheel turns." },
];
// A case-specific entry wins over a catch-all one (/./) for the same check.
const allowance = (platform: string, id: string, check: string) => {
  const hits = ALLOW.filter((a) => (a.platform === platform || a.platform === "*") && a.cases.test(id) && a.check === check);
  return hits.find((a) => a.cases.source !== ".") ?? hits[0];
};

// ── Fonts: the files the app ships, so both sides draw the same outlines ──
const fontDir = join(repo, "apps/react-native-example/android/app/src/main/res/font");
const FACES = [
  { family: "Inter", weight: 400, file: "inter_regular.otf" },
  { family: "Inter", weight: 500, file: "inter_medium.ttf" },
  { family: "Inter", weight: 600, file: "inter_semibold.otf" },
  { family: "SN Pro", weight: 400, file: "snpro_regular.ttf" },
  { family: "SN Pro", weight: 500, file: "snpro_medium.ttf" },
  { family: "SN Pro", weight: 600, file: "snpro_semibold.ttf" },
  { family: "SN Pro", weight: 700, file: "snpro_bold.ttf" },
];
const fontCss = FACES.map(
  (f) => `@font-face{font-family:"${f.family}";font-weight:${f.weight};src:url(data:font/${f.file.endsWith("otf") ? "otf" : "ttf"};base64,${readFileSync(join(fontDir, f.file)).toString("base64")})}`,
).join("\n");

// ── Captures ──
type Rect = { x: number; y: number; w: number; h: number };
type BoxCapture = { id: string; text: string; phase: number; opacity: number; frame: Rect; png: string; kind?: string; wheel?: boolean };
type Capture = { scale: number; root: Rect; padding: number; png: string; boxes: BoxCapture[] };
/** platform → case → t → capture ("web@<scale>" for the web). */
const captures = new Map<string, Map<string, Map<number, Capture>>>();
const put = (platform: string, id: string, t: number, c: Capture) => {
  if (!captures.has(platform)) captures.set(platform, new Map());
  const p = captures.get(platform)!;
  if (!p.has(id)) p.set(id, new Map());
  p.get(id)!.set(t, c);
};
const files = (platform: string, id: string, t: number, c: Capture) => {
  const dir = join(out, "frames", platform, id, String(t));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "frame.png"), Buffer.from(c.png, "base64"));
  c.boxes.forEach((b, i) => b.png && writeFileSync(join(dir, `box-${i}.png`), Buffer.from(b.png, "base64")));
};

// ── The harness server the app talks to (the Lab's protocol) ──
const scales = new Map<string, number>();
const done = new Map<string, () => void>();
const errors: string[] = [];
const erroring = new Map<string, ReturnType<typeof setTimeout>>();
const finished = (platform: string) => new Promise<void>((r) => done.set(platform, r));
const server = replay ? { stop() {} } : Bun.serve({
  port: PORT,
  maxRequestBodySize: 512 * 1024 * 1024,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/ping") return new Response("ok");
    if (url.pathname === "/batch") return Response.json(batch);
    if (url.pathname === "/cases")
      return Response.json(CASES.map((c) => ({ id: c.id, a: c.a, b: lastChange(c), preset: memberOf(c), times: samplesOf(c), font: c.font, padding: c.padding, script: c.script })));
    const body = req.method === "POST" ? ((await req.json()) as Record<string, any>) : {};
    if (url.pathname === "/hello") {
      // A reload (Metro refreshing the bundle mid-run) starts the Lab over: its last error is void.
      clearTimeout(erroring.get(body.platform));
      scales.set(body.platform, body.scale);
      console.log(`${body.platform}: connected, scale ${body.scale}`);
    } else if (url.pathname === "/capture") {
      const c = JSON.parse(body.capture) as Capture;
      put(body.platform, body.id, body.t, c);
      files(body.platform, body.id, body.t, c);
    } else if (url.pathname === "/done") {
      console.log(`${body.platform}: done`);
      done.get(body.platform)?.();
    } else if (url.pathname === "/error") {
      console.error(`${body.platform}: ${body.error}`);
      erroring.set(body.platform, setTimeout(() => {
        errors.push(`${body.platform}: ${body.error}`);
        done.get(body.platform)?.();
      }, 15_000));
    }
    return new Response("ok");
  },
});

// ── Devices ──
const platforms: string[] = [];
const waits: Promise<void>[] = [];
const sh = (cmd: string, argv: string[]) => {
  const r = spawnSync(cmd, argv, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd} ${argv.join(" ")}: ${r.stderr}`);
  return r.stdout;
};
// --wait S: how long a device may take for its whole run (default 1200s; a loaded machine needs more).
const waitMs = Number(flag("wait", "1200")) * 1000;
const timeout = (platform: string, ms: number) =>
  new Promise<void>((_, reject) => setTimeout(() => reject(new Error(`${platform}: no result in ${ms / 1000}s`)), ms));
if (androidSerial && !replay) {
  platforms.push("android");
  waits.push(Promise.race([finished("android"), timeout("android", waitMs)]));
  const a = (...x: string[]) => sh(adb, ["-s", androidSerial, ...x]);
  a("reverse", `tcp:${PORT}`, `tcp:${PORT}`);
  a("shell", "am", "force-stop", APP);
  a("shell", "am", "start", "-n", `${APP}/.MainActivity`);
}
if (iosSim && !replay) {
  platforms.push("ios");
  waits.push(Promise.race([finished("ios"), timeout("ios", waitMs)]));
  spawnSync("xcrun", ["simctl", "terminate", iosSim, APP]);
  sh("xcrun", ["simctl", "launch", iosSim, APP]);
}
if (!platforms.length) console.warn("no --android or --ios: web captures only");

// ── Web: torph itself on a virtual clock ──
const work = join(tmpdir(), "torph-oracle");
mkdirSync(work, { recursive: true });
const src = join(torph, "packages/torph/src");
writeFileSync(
  join(work, "entry.ts"),
  `import { TextMorph } from ${JSON.stringify(join(src, "index.ts"))};
${PRESETS.filter((p) => p !== "classic").map((p) => `import { ${p} } from ${JSON.stringify(join(src, `plugins/${p}/index.ts`))};`).join("\n")}
(window as any).__torph = { TextMorph, ${PRESETS.filter((p) => p !== "classic").join(", ")} };
`,
);
const bundled = spawnSync("bun", ["build", join(work, "entry.ts"), "--outfile", join(work, "torph.js"), "--format", "esm", "--target", "browser"], { encoding: "utf8" });
if (bundled.status !== 0) throw new Error(bundled.stderr);

/**
 * Runs in the page before torph: the virtual clock. Time moves only in advanceTo(), event by
 * event: the earliest due timer, else the next 60Hz frame (its requestAnimationFrame callbacks),
 * each followed by a flush (two macrotask turns: microtasks, promise reactions and events). Every
 * animation torph makes is paused at birth and placed from the clock; one whose time passes its
 * end is finished for real (its `finished` resolves and `onfinish` fires, as torph waits on).
 */
const CLOCK = `(() => {
  const real = { setTimeout: setTimeout.bind(window), raf: requestAnimationFrame.bind(window), dateNow: Date.now };
  const epoch = real.dateNow();
  let V = 0, seq = 0, rafSeq = 0;
  const FRAME = 1000 / 60;
  // Frame k at k·FRAME (not a running sum, which drifts off the grid an engine computes).
  let frameIndex = 1, nextFrame = FRAME;
  const timers = new Map();
  let rafs = new Map();
  performance.now = () => V;
  Date.now = () => Math.floor(epoch + V);
  window.setTimeout = (fn, ms = 0, ...a) => { const id = ++seq; timers.set(id, { at: V + Math.max(0, Number(ms) || 0), fn, a, every: 0 }); return id; };
  window.setInterval = (fn, ms = 0, ...a) => { const id = ++seq; const every = Math.max(1, Number(ms) || 0); timers.set(id, { at: V + every, fn, a, every }); return id; };
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (fn) => { const id = ++rafSeq; rafs.set(id, fn); return id; };
  window.cancelAnimationFrame = (id) => { rafs.delete(id); };
  const ct = Object.getOwnPropertyDescriptor(Animation.prototype, "currentTime");
  const realFinish = Animation.prototype.finish;
  const realCancel = Animation.prototype.cancel;
  const tracked = new Map();
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (keyframes, options) {
    const anim = animate.call(this, keyframes, options);
    anim.pause();
    ct.set.call(anim, 0);
    const st = { start: V, offset: 0 };
    tracked.set(anim, st);
    Object.defineProperty(anim, "currentTime", {
      configurable: true,
      get() { return ct.get.call(anim); },
      set(v) { if (tracked.has(anim)) { st.start = V; st.offset = Number(v) || 0; } ct.set.call(anim, v); },
    });
    anim.cancel = () => { tracked.delete(anim); realCancel.call(anim); };
    anim.finish = () => { tracked.delete(anim); realFinish.call(anim); };
    anim.play = () => { tracked.delete(anim); Animation.prototype.play.call(anim); };
    return anim;
  };
  let finishedAny = false;
  // A browser settles an animation's \`finished\` in its frame update only: between frames (a
  // timer, a sample) one past its end shows as ended (its fill), and its promise waits for the frame.
  const place = (frame = true) => {
    for (const [anim, st] of tracked) {
      if (anim.playState === "idle") { tracked.delete(anim); continue; }
      const t = st.offset + (V - st.start);
      const end = anim.effect ? anim.effect.getComputedTiming().endTime : 0;
      // Within a microsecond of its end is at its end (float clock times).
      if (end !== Infinity && t >= end - 1e-6 && frame) { tracked.delete(anim); realFinish.call(anim); finishedAny = true; }
      else ct.set.call(anim, t);
    }
  };
  const turn = () => new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });
  const flush = async () => {
    await turn();
    await turn();
    // A finished animation's events go out on the next real frame.
    if (finishedAny) { finishedAny = false; await new Promise((r) => real.raf(() => r())); await turn(); }
  };
  const advanceTo = async (target) => {
    for (let guard = 0; guard < 100000; guard++) {
      let id = 0, at = Infinity;
      for (const [k, t] of timers) if (t.at < at || (t.at === at && k < id)) { at = t.at; id = k; }
      if (at <= target && at <= nextFrame) {
        V = Math.max(V, at);
        const t = timers.get(id);
        if (t.every) t.at += t.every; else timers.delete(id);
        place(false);
        try { t.fn(...t.a); } catch (e) { console.error(e); }
        await flush();
        continue;
      }
      // A frame within a microsecond of the target is the target's (float grid times).
      if (nextFrame <= target + 1e-6) {
        V = Math.max(V, nextFrame);
        nextFrame = ++frameIndex * FRAME;
        place();
        const run = rafs;
        rafs = new Map();
        for (const fn of run.values()) { try { fn(V); } catch (e) { console.error(e); } }
        await flush();
        continue;
      }
      break;
    }
    V = Math.max(V, target);
    place(false);
    await flush();
  };
  window.__clock = { now: () => V, advanceTo, flush, place, tracked: () => tracked.size, nextFrame: () => nextFrame };
})();`;

/** In the page: the case's view, its steps on the clock, and what it shows, box by box. */
const PAGE = `(() => {
  let morph, root, start = 0, origin;
  window.__oracle = {
    async setup(c) {
      document.body.replaceChildren();
      root = document.createElement("span");
      root.style.cssText = "position:absolute;left:" + (c.padding + 20) + "px;top:" + (c.padding + 80) + "px;white-space:pre;color:#000;font-family:\\"" + c.font.family + "\\";font-size:" + c.font.size + "px;font-weight:" + (c.font.weight || 400) + ";" + (c.font.lineHeight ? "line-height:" + c.font.lineHeight + "px;" : "");
      document.body.append(root);
      const T = window.__torph;
      const make = c.preset === "classic" ? null : T[c.preset];
      if (make === undefined) throw new Error("unknown preset " + c.preset);
      morph = new T.TextMorph({ element: root, ...(make ? { plugins: [make(c.options)] } : {}) });
      // As in an app: a first value, then the case's, each settled on the clock.
      morph.update("·");
      await __clock.advanceTo(__clock.now() + 2000);
      morph.update(c.a);
      await __clock.flush();
      await __clock.advanceTo(__clock.now() + 3000);
      if (c.preset === "scramble" || c.preset === "reveal" || c.preset === "flap" || c.preset === "glitch") {
        // glitch draws its cuts from Math.random as a change starts (the native engine from the
        // same seed). scramble writes on requestAnimationFrame and draws Math.random, and reveal's and flap's
        // chained turns start on the frame after the last ends: the script starts on a frame (the
        // native engine's grid starts at the script's start) with Math.random seeded mulberry32(1),
        // as the native engine reseeds when the script starts.
        await __clock.advanceTo(__clock.nextFrame());
        let a = 1;
        Math.random = () => {
          a = (a + 0x6d2b79f5) >>> 0;
          let t = a;
          t = Math.imul(t ^ (t >>> 15), t | 1);
          t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
      }
      start = __clock.now();
      const r = root.getBoundingClientRect();
      origin = { x: r.left, y: r.top };
      return origin;
    },
    async step(s) {
      await __clock.advanceTo(start + s.t);
      if ("change" in s) {
        morph.update(s.change);
        await __clock.flush();
        __clock.place(false);
        await __clock.flush();
      }
    },
    /** The root's bounds (from its rest origin) and every box: identity, text, phase. */
    boxes() {
      const r = root.getBoundingClientRect();
      const boxes = [];
      for (const [i, el] of Array.from(root.children).entries()) {
        if (el.hasAttribute("torph-sr") || el.tagName === "BR") continue;
        const plain = el.hasAttribute("torph-text");
        const id = plain ? "text" : el.getAttribute("torph-id");
        if (!id) continue;
        const b = el.getBoundingClientRect();
        const wheel = !plain && /\\n/.test(el.textContent || "");
        boxes.push({ index: i, id, text: el.textContent || "", kind: el.getAttribute("torph-kind") || undefined, wheel,
          phase: el.hasAttribute("torph-exiting") ? 2 : 1, opacity: parseFloat(getComputedStyle(el).opacity),
          frame: { x: b.left - origin.x, y: b.top - origin.y, w: b.width, h: b.height } });
      }
      // Text not in any box (torph's rest can be a bare text node).
      const loose = Array.from(root.childNodes).filter((n) => n.nodeType === 3 && n.textContent.trim()).map((n) => n.textContent).join("");
      if (loose) boxes.push({ index: -1, id: "text", text: loose, phase: 1, opacity: 1, frame: { x: 0, y: 0, w: r.width, h: r.height } });
      return { root: { x: r.left - origin.x, y: r.top - origin.y, w: r.width, h: r.height }, boxes };
    },
    /** Only child \`index\` drawn (-1: only loose text); null: all. */
    isolate(index) {
      for (const [i, el] of Array.from(root.children).entries()) el.toggleAttribute("data-oracle-hide", index !== null && i !== index);
      root.classList.toggle("oracle-loose", index === -1);
    },
    origin: () => origin,
  };
})();`;

async function captureWeb(scale: number) {
  const platform = `web@${scale}`;
  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  const page: Page = await browser.newPage({ viewport: { width: 700, height: 500 }, deviceScaleFactor: scale });
  page.on("console", (m) => m.type() === "error" && console.error(`page: ${m.text()}`));
  page.on("pageerror", (e) => console.error(`page: ${e.message}`));
  await page.setContent(
    `<!doctype html><style>${fontCss}\nhtml,body{margin:0;background:#fff}[data-oracle-hide]{opacity:0!important}.oracle-loose>*{opacity:0!important}</style><script>${CLOCK}</script><script>${PAGE}</script><body></body>`,
  );
  await page.addScriptTag({ content: readFileSync(join(work, "torph.js"), "utf8"), type: "module" });
  await page.waitForFunction(() => (window as any).__torph);
  await page.evaluate(() => document.fonts.ready);
  for (const c of CASES) {
    const origin = await page.evaluate((c) => (window as any).__oracle.setup(c), c);
    const sorted = [...c.script].sort((x, y) => x.t - y.t || Number("sample" in x) - Number("sample" in y));
    for (const s of sorted) {
      await page.evaluate((s) => (window as any).__oracle.step(s), s);
      if (!("sample" in s)) continue;
      const shown = await page.evaluate(() => (window as any).__oracle.boxes());
      const clip = { x: origin.x - c.padding, y: origin.y - c.padding, width: shown.root.w + 2 * c.padding, height: shown.root.h + 2 * c.padding };
      const shot = async () => (await page.screenshot({ clip })).toString("base64");
      const png = await shot();
      const boxes: BoxCapture[] = [];
      for (const b of shown.boxes) {
        await page.evaluate((i) => (window as any).__oracle.isolate(i), b.index);
        boxes.push({ ...b, frame: { ...b.frame, x: b.frame.x + c.padding, y: b.frame.y + c.padding }, png: await shot() });
      }
      await page.evaluate(() => (window as any).__oracle.isolate(null));
      const cap: Capture = { scale, root: shown.root, padding: c.padding, png, boxes };
      put(platform, c.id, s.t, cap);
      files(platform, c.id, s.t, cap);
    }
  }
  await browser.close();
}

// ── Run ──
mkdirSync(out, { recursive: true });
const started = Date.now();
if (replay) {
  // Captures without their images, then each image from its file.
  const saved = JSON.parse(readFileSync(join(replay, "captures.json"), "utf8")) as { scales: Record<string, number>; captures: [string, string, number, Capture][] };
  for (const [p, s] of Object.entries(saved.scales)) scales.set(p, s);
  for (const [p, id, t, cap] of saved.captures) {
    const dir = join(replay, "frames", p, id, String(t));
    cap.png = readFileSync(join(dir, "frame.png")).toString("base64");
    cap.boxes.forEach((b, i) => (b.png = existsSync(join(dir, `box-${i}.png`)) ? readFileSync(join(dir, `box-${i}.png`)).toString("base64") : ""));
    put(p, id, t, cap);
  }
  platforms.splice(0, platforms.length, ...Object.keys(saved.scales));
}
const web = replay ? Promise.resolve() : (async () => {
  const until = Date.now() + 90_000;
  while (platforms.some((p) => !scales.has(p)) && Date.now() < until) await Bun.sleep(200);
  const seen = new Set<number>();
  for (const s of platforms.length ? platforms.map((p) => scales.get(p) ?? 3) : [3]) {
    if (seen.has(s)) continue;
    seen.add(s);
    await captureWeb(s);
  }
})();
const settled = await Promise.allSettled(replay ? [] : [web, ...waits]);
server.stop();
for (const r of settled) if (r.status === "rejected") errors.push(String(r.reason));
console.log(`captured in ${((Date.now() - started) / 1000).toFixed(1)}s`);
if (!replay) {
  const list: [string, string, number, Capture][] = [];
  for (const [p, cases] of captures)
    for (const [id, ts] of cases)
      for (const [t, cap] of ts) list.push([p, id, t, { ...cap, png: "", boxes: cap.boxes.map((b) => ({ ...b, png: b.png ? "file" : "" })) }]);
  writeFileSync(join(out, "captures.json"), JSON.stringify({ scales: Object.fromEntries(scales.entries()), captures: list }));
}

// ── Measures ──
const decoded = new Map<string, Image>();
const img = (png: string) => {
  let im = decoded.get(png);
  if (!im) decoded.set(png, (im = decodePng(Buffer.from(png, "base64"))));
  return im;
};
/** Over white, per channel (a snapshot's uncovered edge is transparent). */
const over = (im: Image, i: number, ch: number) => {
  const a = im.data[i + 3]! / 255;
  return im.data[i + ch]! * a + 255 * (1 - a);
};
type Measure = { mass: number; cx: number; cy: number; edge: boolean };
/** Ink (1 − luminance) on white: amount in pt², centroid in points from the crop's corner. */
function measure(im: Image, scale: number): Measure {
  let mass = 0, sx = 0, sy = 0, edge = false;
  for (let y = 0; y < im.height; y++)
    for (let x = 0; x < im.width; x++) {
      const i = (y * im.width + x) * 4;
      const k = 1 - (0.299 * over(im, i, 0) + 0.587 * over(im, i, 1) + 0.114 * over(im, i, 2)) / 255;
      if (k <= 0.004) continue;
      // Ink on the capture's border: the window cut it off.
      if (k > 0.1 && (x === 0 || y === 0 || x === im.width - 1 || y === im.height - 1)) edge = true;
      mass += k;
      sx += k * x;
      sy += k * y;
    }
  return { mass: mass / (scale * scale), cx: mass ? (sx / mass + 0.5) / scale : NaN, cy: mass ? (sy / mass + 0.5) / scale : NaN, edge };
}
/**
 * Spatial colour: the device image shifted by (dx, dy) px onto the web's, then the best whole
 * pixel within one; of the pixels where either has ink, the share within 24/255 on every channel
 * (`rgb`); and `chroma`: of the pixels inked on both sides, the share whose ink colour agrees,
 * each pixel's ink taken as its departure from white (255 − rgb) scaled to unit length, within
 * 24/255 per channel. That is the hue and tint of the ink, blind to how much of an antialiased
 * edge either rasteriser covers, so a rasteriser's weight doesn't count but a red/blue fringe, a
 * missing tint or a wrong mix does.
 */
function colourMatch(web: Image, dev: Image, dx: number, dy: number) {
  return { rgb: matchShare(web, dev, dx, dy, false), chroma: matchShare(web, dev, dx, dy, true) };
}
// Per image, once: each pixel over white (RGB), and its ink colour as a unit vector from white
// (NaN where it is under 30/255 from white: not inked for chroma). The same arithmetic as per pixel.
type Planes = { rgb: Float64Array; unit: Float64Array };
const planesOf = new WeakMap<Image, Planes>();
function planes(im: Image): Planes {
  let p = planesOf.get(im);
  if (p) return p;
  const n = im.width * im.height;
  const rgb = new Float64Array(n * 3), unit = new Float64Array(n * 3);
  for (let k = 0; k < n; k++) {
    const i = k * 4;
    const d0 = 255 - over(im, i, 0), d1 = 255 - over(im, i, 1), d2 = 255 - over(im, i, 2);
    rgb[k * 3] = over(im, i, 0);
    rgb[k * 3 + 1] = over(im, i, 1);
    rgb[k * 3 + 2] = over(im, i, 2);
    const l = Math.hypot(d0, d1, d2);
    if (l < 30) unit[k * 3] = NaN;
    else {
      unit[k * 3] = d0 / l;
      unit[k * 3 + 1] = d1 / l;
      unit[k * 3 + 2] = d2 / l;
    }
  }
  p = { rgb, unit };
  planesOf.set(im, p);
  return p;
}
function matchShare(web: Image, dev: Image, dx: number, dy: number, chroma: boolean) {
  const W = planes(web), D = planes(dev);
  let best = 0;
  for (let oy = -1; oy <= 1; oy++)
    for (let ox = -1; ox <= 1; ox++) {
      let ink = 0, ok = 0;
      for (let y = 0; y < web.height; y++)
        for (let x = 0; x < web.width; x++) {
          const k = y * web.width + x;
          const X = x + dx + ox, Y = y + dy + oy;
          const inside = X >= 0 && Y >= 0 && X < dev.width && Y < dev.height;
          const j = Y * dev.width + X;
          let worst = 0;
          if (chroma) {
            // Outside the device image: white, never inked.
            if (!inside || Number.isNaN(W.unit[k * 3]!) || Number.isNaN(D.unit[j * 3]!)) continue;
            for (let ch = 0; ch < 3; ch++) worst = Math.max(worst, Math.abs((W.unit[k * 3 + ch]! - D.unit[j * 3 + ch]!) * 255));
          } else {
            let inked = false;
            for (let ch = 0; ch < 3; ch++) {
              const a = W.rgb[k * 3 + ch]!, b = inside ? D.rgb[j * 3 + ch]! : 255;
              if (a < 230 || b < 230) inked = true;
              worst = Math.max(worst, Math.abs(a - b));
            }
            if (!inked) continue;
          }
          ink++;
          if (worst <= 24) ok++;
        }
      best = Math.max(best, ink ? ok / ink : 1);
    }
  return best;
}

// ── Compare ──
type Finding = { platform: string; id: string; t: number; check: string; detail: string; allowed?: string };
const failures: Finding[] = [];
const allowedUsed = new Map<string, Finding[]>();
const fail = (f: Finding) => {
  const a = allowance(f.platform, f.id, f.check);
  if (a) {
    f.allowed = a.reason;
    if (!allowedUsed.has(a.reason)) allowedUsed.set(a.reason, []);
    allowedUsed.get(a.reason)!.push(f);
    return;
  }
  failures.push(f);
};
for (const e of errors) failures.push({ platform: "*", id: "*", t: 0, check: "run", detail: e });
const VISIBLE = 0.3; // pt² of ink: a box with less is not on screen
const graphemes = (s: string) =>
  Array.from(new Intl.Segmenter("en", { granularity: "grapheme" }).segment(s), (g) => g.segment).filter((g) => g.trim()).sort().join("");
type Row = {
  platform: string; id: string; t: number;
  frame: { dx: number; dy: number; ink: number }; // visual.ts's: the whole frame's motion from rest, device − web
  boxes: { id: string; text: string; dc: number; ink: number; colour: number; rgb: number }[];
  text: { web: string; dev: string };
  root: { dw: number; dh: number };
};
const rows: Row[] = [];
const summary: Record<string, Record<string, { samples: number; boxes: number; worstDc: number; worstInk: number; worstColour: number; worstRgb: number; frameDx: number; frameDy: number; frameInk: number; restOffset: { x: number; y: number }; fails: number }>> = {};
for (const platform of platforms) {
  summary[platform] = {};
  const scale = scales.get(platform) ?? 3;
  const webCol = `web@${scale}`;
  for (const c of CASES) {
    const devCaps = captures.get(platform)?.get(c.id);
    const webCaps = captures.get(webCol)?.get(c.id);
    const times = samplesOf(c);
    const before = failures.length;
    for (const t of times) {
      if (!webCaps?.has(t)) fail({ platform: webCol, id: c.id, t, check: "missing", detail: "no web capture" });
      if (!devCaps?.has(t)) fail({ platform, id: c.id, t, check: "missing", detail: "no device capture" });
    }
    const last = times[times.length - 1]!;
    const wRest = webCaps?.get(last), dRest = devCaps?.get(last);
    if (!wRest || !dRest) continue;
    // Each platform's own rest: the last sample, the whole text.
    const wr = measure(img(wRest.png), scale), dr = measure(img(dRest.png), dRest.scale);
    const rest = { x: dr.cx - wr.cx, y: dr.cy - wr.cy };
    const restRoot = { w: dRest.root.w - wRest.root.w, h: dRest.root.h - wRest.root.h };
    // A rest offset over 0.5pt passes only as a listed allowance, within its limit.
    const restCheck = (check: string, v: number, detail: string) => {
      if (Math.abs(v) <= 0.5) return;
      const a = allowance(platform, c.id, check);
      const f = { platform, id: c.id, t: last, check, detail };
      if (a && Math.abs(v) <= a.limit) fail(f);
      else failures.push(f);
    };
    restCheck("rest-x", rest.x, `rest offset x ${rest.x.toFixed(2)}pt`);
    restCheck("rest-y", rest.y, `rest offset y ${rest.y.toFixed(2)}pt`);
    restCheck("root", restRoot.w, `rest root w ${restRoot.w.toFixed(2)}pt`);
    restCheck("root", restRoot.h, `rest root h ${restRoot.h.toFixed(2)}pt`);
    const sum = { samples: 0, boxes: 0, worstDc: 0, worstInk: 0, worstColour: 1, worstRgb: 1, frameDx: 0, frameDy: 0, frameInk: 0, restOffset: rest, fails: 0 };
    // Each box's full ink on each side: its most over the run. Ink is compared as a share of it,
    // so a rasteriser's weight per glyph drops out and the fade, blur and clip are what count.
    // C6 looks swap a box's glyph mid-morph: its full ink is per glyph shown.
    const glyphKeyed = /^(reveal|lookalike|scramble|flap)$/.test(c.preset);
    const keyOf = (b: BoxCapture) => b.id.replace(/\0x\d+$/, "") + (glyphKeyed ? `\0${b.text}` : "");
    // A side's fullest frame per box, over the samples where both sides still draw boxes: the page
    // finishes a morph's last animation on the frame after its end, so at a sample on the end it
    // can still be boxed while the device is back to plain text.
    const atRest = (cap: Capture | undefined) => !!cap && cap.boxes.every((b) => b.id === "text");
    const full = (caps: Map<number, Capture>, other: Map<number, Capture>) => {
      const most = new Map<string, number>();
      for (const [t, cap] of caps)
        if (!atRest(other.get(t))) for (const b of cap.boxes) {
          const id = keyOf(b);
          if (b.png && b.id !== "text") most.set(id, Math.max(most.get(id) ?? 0, measure(img(b.png), cap.scale).mass));
        }
      return most;
    };
    const wFull = full(webCaps, devCaps), dFull = full(devCaps, webCaps);
    // C5: a look that turns boxes in 3D; each web box's largest projected extent, to tell turned.
    const threeD = /^(roll|reveal|flap)$/.test(c.preset) || !!c.options?.tilt;
    const extent = new Map<string, { w: number; h: number }>();
    for (const cap of webCaps.values())
      for (const b of cap.boxes) {
        const e = extent.get(b.id) ?? { w: 0, h: 0 };
        extent.set(b.id, { w: Math.max(e.w, b.frame.w), h: Math.max(e.h, b.frame.h) });
      }
    const squash = (b: BoxCapture) => {
      const e = extent.get(b.id);
      return e ? Math.min(b.frame.w / Math.max(e.w, 1e-6), b.frame.h / Math.max(e.h, 1e-6)) : 1;
    };
    // Each visible box's centroid offset (device − web, beyond the text's rest offset), per sample.
    const placed: { t: number; id: string; text: string; vx: number; vy: number; turned?: boolean; leaving?: boolean; wheel?: boolean }[] = [];
    // Boxes paired across a naming difference: which web box each device box stands for, over the
    // whole case. One-to-one throughout: the same boxes under the number's other plugin name.
    const renamed = { w: new Map<string, Set<string>>(), d: new Map<string, Set<string>>(), first: "" };
    // classic, odometer and trend all box a number's digits the same way (one per slot, the same
    // ids and count); natively the shared engine names them all "classic".
    const NUMBER_NAMES = /^(classic|odometer|trend)$/;
    const plugins = (id: string) => [...id.matchAll(/\0p([^\0]*)\0/g)].map((m) => m[1]!);
    const rename = (wb: { b: BoxCapture }, db: { b: BoxCapture }, how: string, t: number) => {
      const names = [...plugins(wb.b.id), ...plugins(db.b.id)];
      if (!names.every((n) => NUMBER_NAMES.test(n))) {
        if (!failures.some((f) => f.platform === platform && f.id === c.id && f.check === "identity-name"))
          failures.push({ platform, id: c.id, t, check: "identity-name", detail: `box ids differ (${how}): web ${JSON.stringify(wb.b.id)}, device ${JSON.stringify(db.b.id)}` });
        return;
      }
      const w = base(db.b.id), add = (m: Map<string, Set<string>>, k: string, v: string) => m.set(k, (m.get(k) ?? new Set()).add(v));
      add(renamed.w, wb.b.id, w);
      add(renamed.d, w, wb.b.id);
      renamed.first ||= `${how}: web ${JSON.stringify(wb.b.id)}, device ${JSON.stringify(db.b.id)}`;
    };
    const base = (id: string) => id.replace(/\0x\d+$/, "");
    for (const t of times) {
      const w = webCaps.get(t), d = devCaps.get(t);
      if (!w || !d) continue;
      sum.samples++;
      for (const b of d.boxes) if (!b.png) fail({ platform, id: c.id, t, check: "skipped", detail: `box ${b.id} has no image` });
      // visual.ts's measure: the whole frame's motion from its own rest, device against web.
      const wm = measure(img(w.png), scale), dm = measure(img(d.png), d.scale);
      const frame = {
        dx: dm.mass > 0.3 && wm.mass > 0.3 ? dm.cx - dr.cx - (wm.cx - wr.cx) : 0,
        dy: dm.mass > 0.3 && wm.mass > 0.3 ? dm.cy - dr.cy - (wm.cy - wr.cy) : 0,
        ink: dm.mass / dr.mass - wm.mass / wr.mass,
      };
      sum.frameDx = Math.max(sum.frameDx, Math.abs(frame.dx));
      sum.frameDy = Math.max(sum.frameDy, Math.abs(frame.dy));
      sum.frameInk = Math.max(sum.frameInk, Math.abs(frame.ink));
      // Boxes: by identity; then by text, phase and order.
      const wBoxes = w.boxes.map((b) => ({ b, m: measure(img(b.png), scale) }));
      const dBoxes = d.boxes.map((b) => ({ b, m: b.png ? measure(img(b.png), d.scale) : { mass: 0, cx: NaN, cy: NaN, edge: false } }));
      const pairs: [(typeof wBoxes)[number], (typeof dBoxes)[number]][] = [];
      const usedD = new Set<number>();
      const usedW = new Set<number>();
      // The engine renames a leaving box whose ID arrives again "id\0xN"; the web keeps "id" on both
      // (one marked exiting). So: the same ID less the rename, and the same side of leaving.
      const same = (wb: { b: BoxCapture }, db: { b: BoxCapture }, phase: boolean) =>
        base(db.b.id) === wb.b.id && (wb.b.id !== "text" || db.b.text === wb.b.text) && (!phase || (db.b.phase === 2) === (wb.b.phase === 2)) &&
        // roll mints a face per value from a counter, which the web's placeholder first value ("·")
        // advanced once more: the same number names different faces, so a face pairs by its text.
        (!/\0proll\0/.test(wb.b.id) || db.b.text === wb.b.text);
      for (const phase of [true, false])
        wBoxes.forEach((wb, i) => {
          if (usedW.has(i)) return;
          const j = dBoxes.findIndex((db, j) => !usedD.has(j) && same(wb, db, phase));
          if (j >= 0) { pairs.push([wb, dBoxes[j]!]); usedD.add(j); usedW.add(i); }
        });
      // The same box under another plugin's name ("\0podometer\05" on the web, "\0pclassic\05" natively):
      // paired, and the naming difference reported once per case.
      const unnamed = (id: string) => id.replace(/\0p[^\0]*\0/g, "\0p*\0");
      wBoxes.forEach((wb, i) => {
        if (usedW.has(i) || unnamed(wb.b.id) === wb.b.id) return;
        const j = dBoxes.findIndex((db, j) => !usedD.has(j) && unnamed(db.b.id) === unnamed(wb.b.id) && (!/\0proll\0/.test(wb.b.id) || db.b.text === wb.b.text));
        if (j < 0) return;
        pairs.push([wb, dBoxes[j]!]);
        usedD.add(j);
        usedW.add(i);
        rename(wb, dBoxes[j]!, "by plugin name", t);
      });
      const key = (b: BoxCapture) => `${b.text.replace(/\s/g, " ")}|${b.phase === 2 ? "x" : ""}`;
      const order = <T extends { b: BoxCapture }>(xs: T[]) => [...xs].sort((p, q) => p.b.frame.x - q.b.frame.x);
      const restW = order(wBoxes.filter((_, i) => !usedW.has(i)));
      const restD = order(dBoxes.filter((_, j) => !usedD.has(j)));
      const byText = new Set<unknown>();
      for (const wb of restW) {
        const j = restD.findIndex((db) => key(db.b) === key(wb.b));
        if (j >= 0) { pairs.push([wb, restD.splice(j, 1)[0]!]); byText.add(wb); }
      }
      // Last: the same place (each box's ink centroid within 3pt, after the rest offset) and phase. A
      // box whose minted id differs (a wheel's "\0podometer\014" against the engine's own count).
      for (const wb of restW) {
        if (byText.has(wb) || wb.m.mass < VISIBLE || wb.b.id === "text") continue;
        let best = -1, far = 3;
        restD.forEach((db, j) => {
          if ((db.b.phase === 2) !== (wb.b.phase === 2) || db.m.mass < VISIBLE || db.b.id === "text") return;
          const d = Math.hypot(db.m.cx - wb.m.cx - rest.x, db.m.cy - wb.m.cy - rest.y);
          if (d < far) { far = d; best = j; }
        });
        if (best < 0) continue;
        const db = restD.splice(best, 1)[0]!;
        pairs.push([wb, db]);
        rename(wb, db, "paired by place", t);
      }
      // A turning wheel (web: one column of every digit it passes, minted a fresh id per turn;
      // natively the piece of its digit under the engine's own count): by its column, within a
      // line. Its centroid moves with the platform's line pitch (wheel-pitch), so not by place.
      for (const wb of restW) {
        if (!wb.b.wheel || byText.has(wb) || pairs.some((p) => p[0] === wb) || wb.m.mass < VISIBLE) continue;
        let best = -1, far = 3;
        restD.forEach((db, j) => {
          if ((db.b.phase === 2) !== (wb.b.phase === 2) || db.m.mass < VISIBLE || db.b.id === "text") return;
          const dx = Math.abs(db.m.cx - wb.m.cx - rest.x), dy = Math.abs(db.m.cy - wb.m.cy - rest.y);
          if (dx < far && dy < wb.b.frame.h) { far = dx; best = j; }
        });
        if (best < 0) continue;
        const db = restD.splice(best, 1)[0]!;
        pairs.push([wb, db]);
        rename(wb, db, "a wheel by its column", t);
      }
      const row: Row = { platform, id: c.id, t, frame, boxes: [], text: { web: "", dev: "" }, root: { dw: d.root.w - w.root.w - restRoot.w, dh: d.root.h - w.root.h - restRoot.h } };
      const dxPx = Math.round(rest.x * scale), dyPx = Math.round(rest.y * scale);
      const edgeOn = new Set<unknown>();
      for (const [wb, db] of pairs) {
        if (wb.m.mass < VISIBLE && db.m.mass < VISIBLE) continue;
        if (platform === "android" && c.preset === "mask" && Math.min(wb.m.mass, db.m.mass) < VISIBLE && Math.max(wb.m.mass, db.m.mass) < 1.5) {
          edgeOn.add(wb);
          edgeOn.add(db);
          fail({ platform, id: c.id, t, check: "band-sliver", detail: `box ${wb.b.id} "${wb.b.text}" ${wb.m.mass.toFixed(2)} vs ${db.m.mass.toFixed(2)}pt² at its band's edge` });
          continue;
        }
        if (c.preset === "smoke" && Math.min(wb.m.mass, db.m.mass) < VISIBLE && wb.b.opacity < 0.15) {
          edgeOn.add(wb);
          edgeOn.add(db);
          fail({ platform, id: c.id, t, check: "blur-tail", detail: `box ${wb.b.id} "${wb.b.text}" faint (${wb.b.opacity.toFixed(2)}) and blurred: ${wb.m.mass.toFixed(2)} vs ${db.m.mass.toFixed(2)}pt²` });
          continue;
        }
        const sideways = c.options?.from === "left" || c.options?.from === "right";
        if (sideways && Math.min(wb.m.mass, db.m.mass) < 2 && Math.max(wb.m.mass, db.m.mass) < 3) {
          edgeOn.add(wb);
          edgeOn.add(db);
          fail({ platform, id: c.id, t, check: "sides-edge", detail: `box ${wb.b.id} "${wb.b.text}" a sliver at its edge: ${wb.m.mass.toFixed(2)} vs ${db.m.mass.toFixed(2)}pt² of ink` });
          continue;
        }
        if (threeD && Math.min(wb.b.frame.w, wb.b.frame.h) < 2.5) {
          edgeOn.add(wb);
          edgeOn.add(db);
          fail({ platform, id: c.id, t, check: "edge-on", detail: `box ${wb.b.id} "${wb.b.text}" ${wb.b.frame.w.toFixed(2)} × ${wb.b.frame.h.toFixed(2)}pt on the web` });
          continue;
        }
        sum.boxes++;
        const dc = wb.m.mass >= VISIBLE && db.m.mass >= VISIBLE ? Math.hypot(db.m.cx - wb.m.cx - rest.x, db.m.cy - wb.m.cy - rest.y) : Infinity;
        const wn = wb.m.mass / (wb.b.id === "text" ? wr.mass : wFull.get(keyOf(wb.b)) || wr.mass);
        const dn = db.m.mass / (db.b.id === "text" ? dr.mass : dFull.get(keyOf(db.b)) || dr.mass);
        const ink = Math.abs(dn - wn);
        const { rgb, chroma: colour } = colourMatch(img(wb.b.png), img(db.b.png), dxPx, dyPx);
        row.boxes.push({ id: wb.b.id, text: wb.b.text, dc, ink, colour, rgb });
        sum.worstRgb = Math.min(sum.worstRgb, rgb);
        sum.worstDc = Math.max(sum.worstDc, dc);
        sum.worstInk = Math.max(sum.worstInk, ink);
        sum.worstColour = Math.min(sum.worstColour, colour);
        // Cut off by either side's capture window (a slot's digit sliding a line out): the window
        // is the view's own box plus padding, and the views differ in height, so what's left differs.
        if (wb.m.edge || db.m.edge) {
          fail({ platform, id: c.id, t, check: "capture-edge", detail: `box ${wb.b.id} "${wb.b.text}" runs off the capture` });
          continue;
        }
        // Under 2% opacity a box is not on screen, as for the visible text: whether a rasteriser
        // rounds that last trace of ink to nothing differs (Chrome, CoreText), and isn't motion.
        if (!Number.isFinite(dc) && (wb.b.opacity < 0.02 || db.b.opacity < 0.02)) continue;
        if (!Number.isFinite(dc)) fail({ platform, id: c.id, t, check: "centroid", detail: `box ${wb.b.id} "${wb.b.text}" on screen on one side only` });
        else placed.push({ t, id: wb.b.id, text: wb.b.text, vx: db.m.cx - wb.m.cx - rest.x, vy: db.m.cy - wb.m.cy - rest.y, turned: threeD && squash(wb.b) < 0.9, leaving: wb.b.phase === 2, wheel: !!wb.b.wheel && wb.b.text.includes("\n") });
        if (ink > 0.05 && platform === "android" && /^(slot|mask|odometer|classic|trend)$/.test(c.preset) && ink <= 0.15 && (/\0p(classic|trend|odometer)\0/.test(wb.b.id) || /^(slot|mask)$/.test(c.preset)))
          fail({ platform, id: c.id, t, check: "slot-band", detail: `box ${wb.b.id} "${wb.b.text}" ink ${(ink * 100).toFixed(1)} points of its full ink off` });
        else if (ink > 0.05 && c.preset === "smoke" && ink <= 0.29)
          fail({ platform, id: c.id, t, check: "blur-tail", detail: `box ${wb.b.id} "${wb.b.text}" ink ${(ink * 100).toFixed(1)} points of its full ink off` });
        else if (ink > 0.05 && atRest(d) !== atRest(w))
          fail({ platform, id: c.id, t, check: "end-frame", detail: `box ${wb.b.id} "${wb.b.text}" ink ${(ink * 100).toFixed(1)} points of its full ink off, one side at rest` });
        else if (ink > 0.05 && (c.options?.from === "left" || c.options?.from === "right") && ink <= 0.21)
          fail({ platform, id: c.id, t, check: "sides-edge", detail: `box ${wb.b.id} "${wb.b.text}" ink ${(ink * 100).toFixed(1)} points of its full ink off` });
        else if (ink > 0.05 && c.id.startsWith("interrupt-flap") && ink <= 0.25 && c.script.some((x) => "change" in x && x.t > 0 && t >= x.t && t <= x.t + 400))
          fail({ platform, id: c.id, t, check: "add-lens", detail: `box ${wb.b.id} "${wb.b.text}" ink ${(ink * 100).toFixed(1)} points of its full ink off` });
        else if (ink > 0.125 && /^(reveal|flap)$/.test(c.preset) && ink <= 0.2)
          fail({ platform, id: c.id, t, check: "chain-frame", detail: `box ${wb.b.id} "${wb.b.text}" ink ${(ink * 100).toFixed(1)} points of its full ink off` });
        else if (ink > 0.05 && threeD && ink <= 0.125)
          fail({ platform, id: c.id, t, check: "layer-ink", detail: `box ${wb.b.id} "${wb.b.text}" ink ${(ink * 100).toFixed(1)} points of its full ink off` });
        else if (ink > 0.05 && /^(slot|mask)$/.test(c.preset) && Math.min(wn, dn) < 0.9 && ink <= (allowance(platform, c.id, "band-edge")?.limit ?? 0))
          fail({ platform, id: c.id, t, check: "band-edge", detail: `box ${wb.b.id} "${wb.b.text}" ink ${(ink * 100).toFixed(1)} points of its full ink off (${(wn * 100).toFixed(1)}% shown on the web, ${(dn * 100).toFixed(1)}% on device)` });
        else if (ink > 0.05) fail({ platform, id: c.id, t, check: "ink", detail: `box ${wb.b.id} "${wb.b.text}" ink ${(ink * 100).toFixed(1)} points of its full ink off` });
        if (colour < 0.95) fail({ platform, id: c.id, t, check: "colour", detail: `box ${wb.b.id} "${wb.b.text}" chroma: ${(colour * 100).toFixed(1)}% of ink pixels within 24/255` });
        if (rgb < 0.95) fail({ platform, id: c.id, t, check: "colour-rgb", detail: `box ${wb.b.id} "${wb.b.text}" rgb: ${(rgb * 100).toFixed(1)}% of ink pixels within 24/255` });
      }
      // A box on one side only, on screen: identity differs.
      const lone = (xs: { b: BoxCapture; m: Measure }[], used: (x: { b: BoxCapture }) => boolean, side: string) =>
        xs.filter((x) => !used(x) && x.m.mass >= VISIBLE).forEach((x) => fail({ platform, id: c.id, t, check: "identity", detail: `${side} box ${x.b.id} "${x.b.text}" has no counterpart` }));
      const pairedW = new Set(pairs.map((p) => p[0])), pairedD = new Set(pairs.map((p) => p[1]));
      const wheel = wBoxes.some((x) => x.b.wheel && x.m.mass >= VISIBLE) || dBoxes.some((x) => x.m.mass >= VISIBLE && /odometer/.test(c.preset) && x.b.phase !== 1);
      // Wholly at rest on one side and boxed on the other: identity is compared through text only.
      const boxedBoth = !w.boxes.some((b) => b.id === "text") && !d.boxes.some((b) => b.id === "text");
      if (boxedBoth) {
        lone(wBoxes, (x) => pairedW.has(x as any), "web");
        lone(dBoxes, (x) => pairedD.has(x as any), "device");
      }
      // Visible text: every visible box's characters, either side.
      row.text = {
        web: graphemes(wBoxes.filter((x) => x.m.mass >= VISIBLE && x.b.opacity > 0.02 && !edgeOn.has(x)).map((x) => x.b.text).join("")),
        dev: graphemes(dBoxes.filter((x) => x.m.mass >= VISIBLE && x.b.opacity > 0.02 && !edgeOn.has(x)).map((x) => x.b.text).join("")),
      };
      if (row.text.web !== row.text.dev) {
        const f = { platform, id: c.id, t, check: "text", detail: `visible text web "${row.text.web}" device "${row.text.dev}"` };
        if (wheel) fail(f);
        else failures.push(f);
      }
      const snap = 0.5 + 1 / d.scale;
      if ((Math.abs(row.root.dw) > 0.5 || Math.abs(row.root.dh) > 0.5) && Math.abs(row.root.dw) <= snap && Math.abs(row.root.dh) <= snap)
        fail({ platform, id: c.id, t, check: "root-snap", detail: `root bounds off by ${row.root.dw.toFixed(2)} × ${row.root.dh.toFixed(2)}pt beyond rest` });
      else if (Math.abs(row.root.dw) > 0.5 || Math.abs(row.root.dh) > 0.5)
        failures.push({ platform, id: c.id, t, check: "root", detail: `root bounds off by ${row.root.dw.toFixed(2)} × ${row.root.dh.toFixed(2)}pt beyond rest` });
      rows.push(row);
    }
    // A box clipped to a slot band: a number's digits, or every box under slot and mask.
    const slotted = (id: string) => /\0p(classic|trend|odometer)\0/.test(id) || /^(slot|mask)$/.test(c.preset);
    // Motion from each box's own rest: a box's static offset (glyph advances differ, so boxes along
    // a line sit a little apart even at rest) is its offset where it rests: at the first sample
    // for a box there from the start, else at its last. The static offset is checked on its own.
    const byBox = new Map<string, typeof placed>();
    for (const p of placed) byBox.set(p.id, [...(byBox.get(p.id) ?? []), p]);
    sum.worstDc = 0;
    for (const [id, ps] of byBox) {
      // There from the start: its first sample. Arriving with the last change and still drawn
      // 300ms after it: its last. Neither (it arrived and left again, interrupted): no rest of its
      // own, the text's rest offset (0 here) stands.
      const settledFrom = Math.max(...c.script.filter((x) => "change" in x).map((x) => x.t)) + 300;
      const last = ps[ps.length - 1]!;
      const still = ps[0]!.t === times[0] ? ps[0]! : last.t >= settledFrom ? last : { ...last, vx: 0, vy: 0 };
      const off = Math.hypot(still.vx, still.vy);
      if (off > 0.5) {
        const a = allowance(platform, c.id, "box-rest");
        const f = { platform, id: c.id, t: still.t, check: "box-rest", detail: `box ${id} "${still.text}" rests ${off.toFixed(2)}pt off` };
        // smoke: a leaving letter's last sample is still blurred (blur-tail), so its "rest" is too.
        const blurred = allowance(platform, c.id, "blur-tail");
        if (a && off <= a.limit) fail(f);
        else if (blurred && off <= blurred.limit) fail({ ...f, check: "blur-tail" });
        else failures.push(f);
      }
      for (const p of ps) {
        const dc = Math.hypot(p.vx - still.vx, p.vy - still.vy);
        sum.worstDc = Math.max(sum.worstDc, dc);
        if (dc <= 0.5) continue;
        const f = { platform, id: c.id, t: p.t, check: "centroid", detail: `box ${id} "${p.text}" centroid off ${dc.toFixed(2)}pt from its rest offset` };
        // Known, each within its measured size: else a plain failure.
        const known = (check: string) => {
          const a = allowance(platform, c.id, check);
          return a && dc <= (a.limit < 0 ? 0.5 - a.limit / scale : a.limit) && (check !== "slot-band" || slotted(id)) ? check : null;
        };
        const cut = c.script.filter((x) => "change" in x).map((x) => x.t).slice(1);
        const justCut = cut.some((at) => p.t >= at && p.t <= at + 400);
        const why = known("pixel-snap") ?? known("slot-band") ?? known("scaled-rest") ?? (p.turned ? known("turn-rest") : null) ?? (justCut ? known("turn-interp") : null) ?? known("blur-tail") ?? (p.leaving ? known("leaving-rest") : null) ?? (p.wheel ? known("wheel-pitch") : null);
        if (why) fail({ ...f, check: why });
        else failures.push(f);
      }
    }
    // Renamed boxes: reported only if the pairing isn't one-to-one over the case.
    const split = [...renamed.w, ...renamed.d].filter(([, v]) => v.size > 1);
    if (split.length)
      failures.push({ platform, id: c.id, t: times[0]!, check: "identity-name", detail: `renamed boxes don't match one to one: ${split.map(([k, v]) => `${JSON.stringify(k)} ↔ ${[...v].map((x) => JSON.stringify(x)).join(" / ")}`).join("; ")}` });
    else if (renamed.first) fail({ platform, id: c.id, t: times[0]!, check: "number-name", detail: `the same boxes under another number plugin's name (${renamed.first}); one to one over the case` });
    sum.fails = failures.length - before;
    summary[platform]![c.id] = sum;
  }
}

// ── Report ──
writeFileSync(
  join(out, "oracle.json"),
  JSON.stringify({ platforms, scales: Object.fromEntries(scales), cases: CASES, allow: ALLOW.map((a) => ({ ...a, cases: String(a.cases) })), summary, failures, allowed: [...allowedUsed].map(([reason, f]) => ({ reason, count: f.length })), rows }, null, 1),
);
const fmt = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : "∞");
for (const platform of platforms) {
  console.log(`\n${platform}  (case: samples, boxes | worst box centroid pt, ink, chroma, rgb | visual.ts frame dx, dy, ink | rest offset | failures)`);
  for (const [id, s] of Object.entries(summary[platform]!))
    console.log(
      `  ${id.padEnd(20)} ${String(s.samples).padStart(3)} ${String(s.boxes).padStart(4)} | ${fmt(s.worstDc).padStart(5)} ${(s.worstInk * 100).toFixed(1).padStart(5)}% ${(s.worstColour * 100).toFixed(1).padStart(5)}% ${(s.worstRgb * 100).toFixed(0).padStart(3)}% | ${fmt(s.frameDx)} ${fmt(s.frameDy)} ${(s.frameInk * 100).toFixed(0)}% | ${fmt(s.restOffset.x)},${fmt(s.restOffset.y)} | ${s.fails}`,
    );
}
const byCheck = new Map<string, number>();
for (const f of failures) byCheck.set(`${f.platform} ${f.check}`, (byCheck.get(`${f.platform} ${f.check}`) ?? 0) + 1);
console.log(`\nfailures: ${failures.length}`);
for (const [k, n] of [...byCheck].sort()) console.log(`  ${k}: ${n}`);
for (const f of failures.slice(0, 15)) console.log(`  ${f.platform} ${f.id} t=${f.t} ${f.check}: ${f.detail}`);
console.log(`allowed (known, with reasons):`);
for (const [reason, f] of allowedUsed) console.log(`  ${f.length}× ${reason}`);
console.log(`report: ${join(out, "oracle.json")}`);
process.exit(failures.length ? 1 : 0);
