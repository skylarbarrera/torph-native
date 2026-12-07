#!/usr/bin/env bun
// Goldens comparator: the C++ engine against upstream torph's recorded fixtures.
//
//   bun tools/motion-compare/goldens/compare.ts [--plugin classic,inflate] [--case text] [--engine dir] [--grid ms] [--verbose]
//   --override <list>: drive the engine with another plugin list (a check that the comparator catches it)
//
// For each case, the engine replays the fixture's changes on the recorder's fake
// measure (torph_goldens_driver), and every box's pose (visual centre, width,
// opacity, scale) is compared with upstream's, reconstructed from the recorded
// `element.animate` calls (waapi.ts) over the recorder's flow layout, at every
// recorded event time and on a fixed grid. Boxes match by text, leaving or not,
// and order (IDs differ). Structure is exact: which boxes are on screen, when
// the morph is active, and for keyframe effects (C1) the count per change,
// delays, durations, easings, fills and computed offsets.
//
// Interruptions (a later change, or a tween's step): the recorder's happy-dom reads an
// interrupted box's pose as its resting one, so the engine runs with resting poses handed on
// (restpose). After
// the interruption, a mismatch on a box restarted by the engine's tween path
// (classic hooks, which carry the on-screen pose on) is waived and counted.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { keyframeList, computedOffsets, REST, samplePose, setEmPx, type Pose, type Timing } from "./waapi";
let emPx = 16;

const here = dirname(new URL(import.meta.url).pathname);
const repo = resolve(here, "../../..");
const args = process.argv.slice(2);
const flag = (name: string, fallback?: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const plugins = (flag("plugin", "classic,inflate,caseless,tokens,ripple,rows,countup") as string).split(",");
const only = flag("case");
const grid = Number(flag("grid", "5"));
const engineDir = resolve(flag("engine", join(repo, "packages/torph-native/cpp/engine")) as string);
const MORPH_EASE = "cubic-bezier(0.19, 1, 0.22, 1)";
const TOL = { px: 0.1, opacity: 0.01, scale: 0.01, time: 1e-6, deg: 0.05, blur: 0.05 };

// ── Driver ──
// The shared build of the library's engine, or one of its own for another engine checkout.
const build = join(repo, "tools/motion-compare/out", flag("engine") ? "goldens-engine-build" : "engine-build");
const driver = join(build, "torph_goldens_driver");
for (const argv of [
  ["-S", engineDir, "-B", build, "-DTORPH_ENGINE_TESTS=ON", "-DCMAKE_BUILD_TYPE=Release"],
  ["--build", build, "--target", "torph_goldens_driver", "-j", "4"],
]) {
  const r = spawnSync("cmake", argv, { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr || r.stdout);
}

const hex = (s: string) => (s ? Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, "0")).join("") : "-");
const unhex = (h: string) => (h === "-" ? "" : String.fromCharCode(...(h.match(/.{4}/g) ?? []).map((c) => parseInt(c, 16))));
const show = (s: string) => JSON.stringify(s);

// "inflate({\"overshoot\":0.3})" → "inflate?overshoot=0.3"
function member(call: string): string {
  const m = call.match(/^([\w-]+)\((.*)\)$/s);
  if (!m) throw new Error(`unknown plugin call ${call}`);
  const opts = m[2]!.trim() ? (JSON.parse(m[2]!) as Record<string, unknown>) : {};
  const pairs = Object.entries(opts).map(([k, v]) => `${encodeURIComponent(k)}=${Array.isArray(v) ? v.map((x) => encodeURIComponent(String(x))).join(",") : encodeURIComponent(String(v))}`);
  return pairs.length ? `${m[1]}?${pairs.join("&")}` : m[1]!;
}

type Target = { el: number; role: string; id?: string; kind?: string; text?: string; exiting?: boolean };
type Event = { t: number; type: string; target?: Target; [k: string]: unknown };
type Case = { label: string; plugins: string[]; changes: { t: number; value: string }[]; trace: Event[]; end: { t: number } };
type Fixture = { plugin: string; options: { duration: number }; measure: { advancePx: number; lineHeightPx: number; fontSizePx: number }; cases: Case[] };

// ── Engine ──
type EFrame = { id: string; text: string; leaving: boolean; cx: number; cy: number; w: number; opacity: number; scale: number; caret: number; rx: number; ry: number; sides: number; persp: number; ox: number; oy: number; oz: number; blur: number; ma: number; mb: number; mc: number; md: number; glow: number; glowA: number; split: number; clipT: number; clipB: number };
// C5: a linear part that is only a uniform scale is compared as the scale (either side may carry it either way).
function folded<T extends EFrame>(f: T): T {
  if (Math.abs(f.mb) < 1e-12 && Math.abs(f.mc) < 1e-12 && Math.abs(f.ma - f.md) < 1e-12 && f.ma !== 1)
    return { ...f, scale: f.scale * f.ma, w: f.w * f.ma, ma: 1, md: 1 };
  return f;
}
type EEffect = { id: string; text: string; leaving: boolean; delay: number; duration: number; easing: string; fill: string; composite: string; offsets: number[]; props: number };
const FILLS = ["none", "backwards", "forwards", "both"];

function runEngine(fx: Fixture, c: Case, times: number[], restPose: boolean) {
  const seg = new Map<string, string[]>();
  const text = c.changes.map((x) => x.value).join("");
  const currency = Array.from(new Set(text.match(/\p{Sc}/gu) ?? [])).join("");
  let lines: string[] = [];
  for (let round = 0; round < 8; round++) {
    const input = [
      `plugins ${flag("override") ?? c.plugins.map(member).join("|")}`,
      `duration ${fx.options.duration}`,
      `measure ${fx.measure.advancePx} ${fx.measure.lineHeightPx} ${fx.measure.fontSizePx}`,
      `restpose ${restPose ? 1 : 0}`,
      `currency ${hex(currency)}`,
      `seg ${seg.size} ${[...seg].map(([k, v]) => {
        const [t, w] = JSON.parse(k) as [string, boolean];
        return `${hex(t)} ${w ? 1 : 0} ${v.length} ${v.map(hex).join(" ")}`;
      }).join(" ")}`,
      `changes ${c.changes.length} ${c.changes.map((x) => `${x.t} ${hex(x.value)}`).join(" ")}`,
      `times ${times.length} ${times.join(" ")}`,
      "end",
    ].join("\n");
    const r = spawnSync(driver, [], { input, encoding: "utf8", maxBuffer: 1 << 28 });
    if (r.status !== 0) throw new Error(`driver: ${r.stderr}`);
    lines = r.stdout.trim().split("\n");
    const missing = lines.filter((l) => l.startsWith("missing "));
    if (!missing.length) break;
    for (const m of missing) {
      const [, h, w] = m.split(" ");
      const t = unhex(h!);
      const segmenter = new Intl.Segmenter(undefined, { granularity: w === "1" ? "word" : "grapheme" });
      seg.set(JSON.stringify([t, w === "1"]), Array.from(segmenter.segment(t), (s) => s.segment));
    }
  }
  const frames = new Map<number, { active: boolean; root: [number, number]; boxes: EFrame[] }>();
  const effects = new Map<number, EEffect[]>();
  // A tween's start per change, in order: "a11y <text>", "timer <ms>".
  const tweens = new Map<number, string[]>();
  let change = 0;
  for (const line of lines) {
    const p = line.split(" ");
    if (p[0] === "change" || p[0] === "step") {
      change = Number(p[1]);
      effects.set(change, effects.get(change) ?? []);
      if (p[0] === "change") tweens.set(change, []);
    } else if (p[0] === "a11y") {
      tweens.get(change)!.push(`a11y ${show(unhex(p[1]!))}`);
    } else if (p[0] === "timer") {
      tweens.get(change)!.push(`timer ${r6(Number(p[1]))}`);
    } else if (p[0] === "effect") {
      const n = Number(p[10]);
      effects.get(change)!.push({
        id: unhex(p[1]!), text: unhex(p[2]!), leaving: p[3] === "2", delay: Number(p[4]), duration: Number(p[5]),
        easing: unhex(p[6]!), fill: FILLS[Number(p[7])]!, composite: p[8] === "1" ? "add" : "replace",
        props: Number(p[9]), offsets: p.slice(11, 11 + n).map(Number),
      });
    } else if (p[0] === "frame") {
      const boxes: EFrame[] = [];
      for (let i = 0, at = 6; i < Number(p[5]); i++, at += 26)
        boxes.push(folded({ id: unhex(p[at]!), text: unhex(p[at + 1]!), leaving: p[at + 2] === "2", cx: Number(p[at + 3]), cy: Number(p[at + 4]), w: Number(p[at + 5]), opacity: Number(p[at + 6]), scale: Number(p[at + 7]), caret: Number(p[at + 8]), rx: Number(p[at + 9]), ry: Number(p[at + 10]), sides: Number(p[at + 11]), persp: Number(p[at + 12]), ox: Number(p[at + 13]), oy: Number(p[at + 14]), oz: Number(p[at + 15]), blur: Number(p[at + 16]), ma: Number(p[at + 17]), mb: Number(p[at + 18]), mc: Number(p[at + 19]), md: Number(p[at + 20]), glow: Number(p[at + 21]), glowA: Number(p[at + 22]), split: Number(p[at + 23]), clipT: Number(p[at + 24]), clipB: Number(p[at + 25]) }));
      frames.set(Number(p[1]), { active: p[2] === "1", root: [Number(p[3]), Number(p[4])], boxes });
    } else throw new Error(`driver said: ${line}`);
  }
  return { frames, effects, tweens };
}

// ── Upstream, from the trace ──
// A box's visual centre, width, opacity and scale, about its centre (transform-origin): the
// `scale` property scales the transform's translation, the transform's own scale doesn't;
// a mover's transform applies inside its box's.
// C5/C10: the turn (rx, ry, its perspective and origin) is compared as values, not projected: a
// translation inside a lens (mask's) is its pre-projection offset on both sides.
function visual(rect: { x: number; y: number; w: number; h: number }, box: Pose, mover: Pose) {
  const s = box.scale * box.ts * mover.scale * mover.ts;
  const k = box.scale; // what the box's translation is scaled by
  const inner = box.scale * box.ts * mover.scale; // the mover's translation, inside the box's scales
  const turning = mover.rx || mover.ry ? mover : box;
  const origin = originOf(turning.origin, rect);
  // C5: a 2D linear part (smoke, squash) turns the box's centre about its origin.
  const [la, lb, lc, ld] = box.lin;
  if (la !== 1 || lb || lc || ld !== 1) {
    if (box.scale !== 1 || mover !== REST) throw new Error("a transform list's matrix beside a scale or mover");
    const o = originOf(box.origin, rect);
    const vx = rect.w / 2 - o[0], vy = rect.h / 2 - o[1];
    return folded({
      id: "", text: "", leaving: false,
      cx: rect.x + o[0] + la * vx + lc * vy + box.tx, cy: rect.y + o[1] + lb * vx + ld * vy + box.ty,
      w: rect.w, opacity: box.opacity, scale: 1, caret: box.caret, rx: 0, ry: 0, sides: box.sides, persp: 0,
      ox: 0, oy: 0, oz: 0, blur: box.blur, ma: la, mb: lb, mc: lc, md: ld,
      glow: box.glow, glowA: box.glowA, split: box.split, clipT: box.clipT, clipB: box.clipB,
    });
  }
  return {
    cx: rect.x + rect.w / 2 + k * (box.tx + box.txw * rect.w) + inner * (mover.tx + mover.txw * rect.w),
    cy: rect.y + rect.h / 2 + k * box.ty + inner * mover.ty,
    w: s * rect.w, opacity: box.opacity * mover.opacity, scale: s, caret: box.caret,
    rx: box.rx + mover.rx, ry: box.ry + mover.ry, sides: Math.max(box.sides, mover.sides), persp: turning.persp,
    ox: origin[0], oy: origin[1], oz: origin[2], blur: box.blur + mover.blur, ma: 1, mb: 0, mc: 0, md: 1,
    glow: box.glow, glowA: box.glowA, split: box.split, clipT: box.clipT, clipB: box.clipB,
  };
}
// CSS transform-origin as written ("50% 0", "100% 50%", "50% 50% -0.6em"; empty: centre), in px from the box's corner.
function originOf(v: string, rect: { w: number; h: number }): [number, number, number] {
  const parts = v.trim() ? v.trim().split(/\s+/) : ["50%", "50%"];
  const one = (x: string | undefined, size: number) => {
    if (x === undefined) return size / 2;
    if (x.endsWith("%")) return (parseFloat(x) / 100) * size;
    if (x.endsWith("em")) return parseFloat(x) * emPx;
    return parseFloat(x);
  };
  return [one(parts[0], rect.w), one(parts[1], rect.h), parts[2] === undefined ? 0 : one(parts[2], 0)];
}
type Anim = { el: number; keyframes: unknown; timing: Timing; start: number; cancelled: number };
function parseStyle(v: string) {
  const out: Record<string, string> = {};
  for (const part of v.split(";")) {
    const i = part.indexOf(":");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function upstream(fx: Fixture, c: Case) {
  const els = new Map<number, { role: string; id?: string; text: string; exiting: boolean; style: Record<string, string> }>();
  const anims = new Map<number, Anim>();
  const moverBox = new Map<number, number>();
  let children: number[] = [];
  const inDom = new Set<number>();
  let active = false;
  let i = 0;
  const see = (t?: Target) => {
    if (!t) return;
    const e = els.get(t.el) ?? { role: t.role, text: "", exiting: false, style: {} };
    e.role = t.role;
    e.id = t.id;
    if (t.text !== undefined) e.text = t.text;
    e.exiting = !!t.exiting;
    els.set(t.el, e);
  };
  const advance = (until: number) => {
    for (; i < c.trace.length && c.trace[i]!.t <= until + 1e-9; i++) {
      const e = c.trace[i]!;
      see(e.target);
      switch (e.type) {
        case "add": inDom.add(e.target!.el); break;
        case "remove": inDom.delete(e.target!.el); break;
        case "order": children = e.children as number[]; break;
        case "style": els.get(e.target!.el)!.style = parseStyle(String(e.value)); break;
        case "morph-start": active = true; break;
        case "morph-complete": case "morph-cancel": active = e.type === "morph-cancel"; break;
        case "animate": {
          const o = e.options as Record<string, unknown>;
          anims.set(e.anim as number, {
            el: e.target!.el, keyframes: e.keyframes, start: e.t, cancelled: Infinity,
            timing: { duration: Number(o.duration), delay: Number(o.delay ?? 0), easing: o.easing as string | undefined, fill: o.fill as Timing["fill"], composite: o.composite as Timing["composite"] },
          });
          if (e.target!.role === "mover" && !moverBox.has(e.target!.el)) {
            const box = children.find((k) => inDom.has(k) && els.get(k)?.role === "box" && els.get(k)?.id === e.target!.id && els.get(k)?.exiting === !!e.target!.exiting);
            if (box !== undefined) moverBox.set(e.target!.el, box);
          }
          break;
        }
        case "cancel": anims.get(e.anim as number)!.cancelled = e.t; break;
      }
    }
  };
  const poseOf = (el: number, under: Pose, t: number) => {
    let pose = under;
    for (const a of anims.values()) if (a.el === el && a.cancelled > t) pose = samplePose(a.keyframes, a.timing, t - a.start, pose);
    return pose;
  };
  const end = (a: Anim) => (a.cancelled < Infinity ? a.cancelled : a.start + (a.timing.delay ?? 0) + a.timing.duration);
  const at = (t: number) => {
    advance(t);
    const boxes: (EFrame & { el: number })[] = [];
    let x = 0, y = 0;
    for (const k of children) {
      const e = els.get(k);
      if (!e || !inDom.has(k) || e.role === "sr" || e.role === "other") continue;
      if (e.role === "break") { x = 0; y += fx.measure.lineHeightPx; continue; }
      const absolute = e.style.position === "absolute";
      const w = parseFloat(e.style.width ?? "") || e.text.length * fx.measure.advancePx;
      const rect = absolute
        ? { x: parseFloat(e.style.left ?? "0"), y: parseFloat(e.style.top ?? "0"), w, h: parseFloat(e.style.height ?? "") || fx.measure.lineHeightPx }
        : { x, y, w, h: fx.measure.lineHeightPx };
      if (!absolute) x += w;
      if (e.role !== "box") continue;
      // An empty value's placeholder (a zero-width space keeping the line): no box of its own.
      if (e.text === "\u200b") continue;
      // flap's tile: an inline clip-path inset(0) is the sideways clip too (C10).
      const tile = /^inset\(0(px)?\)$/.test((e.style["clip-path"] ?? "").trim()) ? 1 : 0;
      const under: Pose = { ...REST, opacity: e.style.opacity !== undefined ? parseFloat(e.style.opacity) : 1, sides: tile };
      const box = poseOf(k, under, t);
      let mover = REST;
      for (const [m, b] of moverBox) if (b === k) mover = poseOf(m, REST, t);
      boxes.push({ ...visual(rect, box, mover), el: k, id: e.id ?? "", text: e.text, leaving: e.exiting });
    }
    // happy-dom removes a leaving digit's box at once (waitLeaving finds no animations on it), while
    // its mover still slides out: in a browser the box stays for its own animation. Drawn where the
    // box was until the mover's motion ends.
    for (const [m, b] of moverBox) {
      const e = els.get(b);
      if (!e || inDom.has(b) || !e.exiting || e.style.position !== "absolute") continue;
      const mine = [...anims.values()].filter((a) => a.el === m);
      if (!mine.length || Math.max(...mine.map(end)) <= t) continue;
      const rect = { x: parseFloat(e.style.left ?? "0"), y: parseFloat(e.style.top ?? "0"), w: parseFloat(e.style.width ?? "") || e.text.length * fx.measure.advancePx, h: parseFloat(e.style.height ?? "") || fx.measure.lineHeightPx };
      const box = poseOf(b, { ...REST, opacity: e.style.opacity !== undefined ? parseFloat(e.style.opacity) : 1 }, t);
      boxes.push({ ...visual(rect, box, poseOf(m, REST, t)), el: b, id: e.id ?? "", text: e.text, leaving: true });
    }
    // The root's own transform (stamp's shake): every root animation with a transform, stacked.
    let root = REST;
    for (const a of anims.values()) if (els.get(a.el)?.role === "root" && a.cancelled > t) root = samplePose(a.keyframes, a.timing, t - a.start, root);
    return { active, boxes, root: [root.tx, root.ty] as [number, number] };
  };
  // Keyframe effects (not the classic two-keyframe transform/opacity calls), per change. One
  // cancelled at the very time it was made never renders (torph copying a split word's motion onto
  // letters that leave at once, squash): it is set aside, and counted.
  const effects = new Map<number, string[]>();
  const born = new Map<number, number>();
  const instant = new Set<number>();
  for (const e of c.trace) {
    if (e.type === "animate") born.set(e.anim as number, e.t);
    else if (e.type === "cancel" && born.get(e.anim as number) === e.t) instant.add(e.anim as number);
  }
  let instants = 0;
  for (const e of c.trace) {
    if (e.type !== "animate" || !e.target || !["box", "mover", "root"].includes(e.target.role)) continue;
    if (instant.has(e.anim as number)) { instants++; continue; }
    const list = keyframeList(e.keyframes);
    // The root's own size transition isn't an effect; its transform (stamp's shake) is.
    if (e.target.role === "root" && !list.some((k) => "transform" in k)) continue;
    // transformOrigin is animateFrom's companion to transform, not a property of its own.
    // computedOffset comes with keyframes read back by getKeyframes() (a split word's motion copied
    // onto its letters): timing, not a property.
    const props = new Set(list.flatMap((k) => Object.keys(k).filter((p) => !["offset", "easing", "composite", "computedOffset"].includes(p)).map((p) => (p === "transformOrigin" ? "transform" : p))));
    if (classicShaped(list.length, props.size, props.has("scale"))) continue;
    const o = e.options as Record<string, unknown>;
    (effects.get(e.t) ?? effects.set(e.t, []).get(e.t)!).push(record(e.target.role === "root" ? "(root)" : e.target.text ?? "", !!e.target.exiting, Number(o.delay ?? 0), Number(o.duration), (o.easing as string) ?? "linear", (o.fill as string) ?? "none", (o.composite as string) ?? "replace", computedOffsets(list.map((k) => k.offset as number | undefined))));
  }
  // A tween's start (C7): after the change, the reader hears the destination and then each step's
  // timer is set, with no motion between. Otherwise the change renders at once.
  const tweens = new Map<number, string[]>();
  for (const ch of c.changes.slice(1)) {
    const i = c.trace.findIndex((e) => e.type === "update" && e.t === ch.t && e.value === ch.value);
    const seq: string[] = [];
    let tween = false;
    for (let k = i + 1; k < c.trace.length && c.trace[k]!.t === ch.t; k++) {
      const e = c.trace[k]!;
      if (e.type === "a11y" && !seq.length) seq.push(`a11y ${show(String(e.text))}`);
      else if (e.type === "timer" && seq.length && String(e.site).startsWith("lib/text-morph/index.ts")) {
        tween = true;
        seq.push(`timer ${r6(Number(e.delay))}`);
      } else if (["animate", "timer-fire", "update"].includes(e.type) || (e.type === "timer" && !tween)) break;
    }
    tweens.set(ch.t, tween ? seq : []);
  }
  return { at, effects, tweens, instants };
}

// Classic's own calls (the engine's tween path, which reports no effects) animate one property
// in at most two keyframes; the same shape is set aside on both sides.
const classicShaped = (keyframes: number, props: number, scaleProperty: boolean) => keyframes <= 2 && props <= 1 && !scaleProperty;
const bitCount = (n: number) => n.toString(2).replace(/0/g, "").length;
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const record = (text: string, leaving: boolean, delay: number, duration: number, easing: string, fill: string, composite: string, offsets: number[]) =>
  `${show(text)} ${leaving ? "leaving" : "staying"} delay ${r6(delay)} duration ${r6(duration)} ${easing} fill ${fill} ${composite} offsets ${offsets.map(r6).join(",")}`;

// ── Compare ──
let failed = 0, total = 0;
for (const name of plugins) {
  const file = join(here, "fixtures", `${name}.json`);
  if (!existsSync(file)) throw new Error(`no fixture ${file}`);
  const fx = JSON.parse(readFileSync(file, "utf8")) as Fixture;
  setEmPx(fx.measure.fontSizePx);
  emPx = fx.measure.fontSizePx;
  for (const c of fx.cases) {
    if (only && !c.label.includes(only)) continue;
    total++;
    const start = c.changes[1]?.t ?? 0;
    const interruptions = c.changes.slice(2).map((x) => x.t);
    const ti = interruptions[0] ?? Infinity;
    const times = new Set<number>();
    for (const e of c.trace) if (e.t >= start) times.add(e.t);
    for (let t = start; t <= c.end.t + 4 * grid; t += grid) times.add(t);
    const sorted = [...times].sort((a, b) => a - b);
    // Resting poses handed on, as happy-dom reads them (no effect on a first change from rest;
    // a countup's every step interrupts the last).
    const eng = runEngine(fx, c, sorted, true);
    const up = upstream(fx, c);
    const problems: string[] = [];
    let values = 0, waived = 0, structural = 0, invisible = 0;
    // Effects started per change.
    for (const ch of c.changes.slice(1)) {
      const want = (up.effects.get(ch.t) ?? []).sort();
      // The engine names the morph's own ease "morph": upstream's default, as the fixtures set none.
      const got = (eng.effects.get(ch.t) ?? []).filter((e) => !classicShaped(e.offsets.length, bitCount(e.props), (e.props & 2) !== 0)).map((e) => record(e.id === "\u0000root" ? "(root)" : e.text, e.leaving, e.delay, e.duration, e.easing === "morph" ? MORPH_EASE : e.easing, e.fill, e.composite, e.offsets)).sort();
      structural += Math.max(want.length, got.length);
      const missing = want.filter((w) => !got.includes(w)), extra = got.filter((g) => !want.includes(g));
      if (missing.length || extra.length || want.length !== got.length)
        problems.push(`t=${ch.t} effects: upstream ${want.length}, engine ${got.length}${missing[0] ? `; upstream has ${missing[0]}` : ""}${extra[0] ? `; engine has ${extra[0]}` : ""}`);
    }
    // C7: the tween's start, exactly: the destination to the reader, then every step's timer.
    for (const ch of c.changes.slice(1)) {
      const want = up.tweens.get(ch.t) ?? [], got = eng.tweens.get(ch.t) ?? [];
      structural++;
      if (want.join("|") !== got.join("|")) problems.push(`t=${ch.t} tween start: upstream [${want.slice(0, 3).join(", ")}${want.length > 3 ? ", …" : ""}] (${want.length}), engine [${got.slice(0, 3).join(", ")}${got.length > 3 ? ", …" : ""}] (${got.length})`);
    }
    const restarted = new Set<string>(); // engine IDs a tween hook restarted at an interruption
    let before = new Set<string>();
    for (const t of sorted) {
      const u = up.at(t);
      const e = eng.frames.get(t)!;
      if (interruptions.includes(t)) {
        const started = new Set((eng.effects.get(t) ?? []).map((x) => x.id));
        for (const id of before) if (!started.has(id)) restarted.add(id);
      }
      before = new Set(e.boxes.map((b) => b.id));
      structural++;
      if (u.active !== e.active) problems.push(`t=${t} active: upstream ${u.active}, engine ${e.active}`);
      values++;
      if (!(Math.abs(u.root[0] - e.root[0]) <= TOL.px && Math.abs(u.root[1] - e.root[1]) <= TOL.px))
        problems.push(`t=${t} root offset: upstream ${r6(u.root[0])},${r6(u.root[1])} engine ${r6(e.root[0])},${r6(e.root[1])}`);
      if (flag("dump") && Math.abs(Number(flag("dump")) - t) < 0.01) console.log(`  @${t} upstream`, JSON.stringify(u.boxes.map(({ el, ...b }) => b)), "\n  engine", JSON.stringify(e.boxes));
      if (!u.boxes.length) continue;
      const key = (b: { text: string; leaving: boolean }) => `${show(b.text)} ${b.leaving ? "leaving" : "staying"}`;
      const groups = new Map<string, { u: EFrame[]; e: EFrame[] }>();
      for (const b of u.boxes) (groups.get(key(b)) ?? groups.set(key(b), { u: [], e: [] }).get(key(b))!).u.push(b);
      for (const b of e.boxes) (groups.get(key(b)) ?? groups.set(key(b), { u: [], e: [] }).get(key(b))!).e.push(b);
      for (const [k, g] of groups) {
        structural++;
        // A leaving box already fully transparent on one side may already be gone on the other (an
        // invisible difference in lifetime): only the excess, most transparent first, is set aside.
        const trim = (list: EFrame[], excess: number) => {
          const drop = list.filter((b) => b.leaving && b.opacity <= 0.001).sort((a, b) => a.opacity - b.opacity).slice(0, excess);
          invisible += drop.length;
          return list.filter((b) => !drop.includes(b));
        };
        if (g.u.length > g.e.length) g.u = trim(g.u, g.u.length - g.e.length);
        if (g.e.length > g.u.length) g.e = trim(g.e, g.e.length - g.u.length);
        if (g.u.length !== g.e.length) {
          problems.push(`t=${t} boxes ${k}: upstream ${g.u.length}, engine ${g.e.length}`);
          continue;
        }
        // Same text and side: paired by least total difference (their order can differ, e.g. two
        // leaving "3"s detached in a different order), up to 7 boxes; past that, in order.
        const cost = (a: EFrame, b: EFrame) => Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy) + Math.abs(a.w - b.w) + 10 * Math.abs(a.opacity - b.opacity) + 10 * Math.abs(a.scale - b.scale) + 0.1 * Math.abs(a.rx - b.rx) + 0.1 * Math.abs(a.ry - b.ry) + 10 * (Math.abs(a.ma - b.ma) + Math.abs(a.mb - b.mb) + Math.abs(a.mc - b.mc) + Math.abs(a.md - b.md));
        let order = g.e.map((_, n) => n);
        if (g.u.length > 1 && g.u.length <= 7) {
          let best = Infinity;
          const permute = (left: number[], chosen: number[], sum: number) => {
            if (sum >= best) return;
            if (!left.length) {
              best = sum;
              order = chosen;
              return;
            }
            for (const k of left) permute(left.filter((x) => x !== k), [...chosen, k], sum + cost(g.u[chosen.length]!, g.e[k]!));
          };
          permute(order, [], 0);
        }
        g.u.forEach((a, n) => {
          const b = g.e[order[n]!]!;
          const diffs: string[] = [];
          for (const [f, tol] of [["cx", TOL.px], ["cy", TOL.px], ["w", TOL.px], ["opacity", TOL.opacity], ["scale", TOL.scale], ["caret", TOL.opacity], ["rx", TOL.deg], ["ry", TOL.deg], ["sides", TOL.opacity], ["blur", TOL.blur], ["ma", TOL.scale], ["mb", TOL.scale], ["mc", TOL.scale], ["md", TOL.scale], ["glow", TOL.px], ["glowA", TOL.opacity], ["split", TOL.px], ["clipT", TOL.opacity], ["clipB", TOL.opacity]] as const)
            if (!(Math.abs(a[f] - b[f]) <= tol)) diffs.push(`${f} upstream ${r6(a[f])} engine ${r6(b[f])}`);
          // The lens matters only while turned (and visible).
          if ((Math.abs(a.rx) > TOL.deg || Math.abs(a.ry) > TOL.deg) && a.opacity > TOL.opacity)
            for (const [f, tol] of [["persp", TOL.px], ["ox", TOL.px], ["oy", TOL.px], ["oz", TOL.px]] as const)
              if (!(Math.abs(a[f] - b[f]) <= tol)) diffs.push(`${f} upstream ${r6(a[f])} engine ${r6(b[f])}`);
          values++;
          if (!diffs.length) return;
          if (t >= ti && restarted.has(b.id)) { waived++; return; }
          problems.push(`t=${t} ${k}#${n}: ${diffs.join(", ")}`);
        });
      }
    }
    const ok = problems.length === 0;
    if (!ok) failed++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name} ${c.label}: ${sorted.length} times, ${values} box poses, ${structural} structure checks${interruptions.length ? `, ${waived} pose-dependent waived` : ""}${invisible ? `, ${invisible} fully transparent leaving boxes present on one side only` : ""}${up.instants ? `, ${up.instants} effects cancelled as made set aside` : ""}${ok ? "" : `, ${problems.length} problems; first: ${problems[0]}`}`);
    console.log(`${ok ? "PASS" : "FAIL"} ${name} ${c.label}: ${sorted.length} times, ${values} box poses, ${structural} structure checks${interruptions.length ? `, ${waived} pose-dependent waived` : ""}${invisible ? `, ${invisible} fully transparent leaving boxes present on one side only` : ""}${ok ? "" : `, ${problems.length} problems; first: ${problems[0]}`}`);
    if (!ok && args.includes("--verbose")) for (const p of problems.slice(0, 40)) console.log(`    ${p}`);
  }
}
console.log(`goldens: ${total - failed}/${total} cases pass`);
process.exit(failed ? 1 : 0);
