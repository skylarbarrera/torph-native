// The testbench's "Run checks": every case's verify, then every case played on the scripted clock
// with the geometry checks torph's site runs in the browser (site/src/surfaces/testbench/verify-dom.ts),
// read from the native view itself: TextMorph's capture lists each box and each glyph's typographic
// box where it is drawn. A host script (tools/motion-compare/testbench-device.ts) launches the app
// into it and collects the results; tapped in the app, it shows them here.
//
// Per case and per change, on one virtual clock (seekScript), so nothing waits out a real morph:
//   rest   the settled view is one run of text that says the value (verifyAtRest)
//   bounds every glyph inside the view, 2pt of slack (verifyItemsInBounds)
//   size   the view as tall as its lines (verifyContainerSizeMatch)
//   align  each line against the view's edge or centre, 4pt (verifyAlignment)
//   lines  `minLines` lines for a multi-line value (verifyMultiline)
//   jump   from rest, the first frame redraws the old text glyph for glyph, 0.5pt; mid-morph
//          (spam), every box that carries on holds its place across the change, 2pt (verifyNoJump)
//   join   a millisecond before the end, the boxes sit where the settled text puts its glyphs,
//          0.5pt (trackJoin / snapAtJoin)
//   tabular every digit the same advance, 0.5pt (verifyTabularDigits)
//   ink    from rest, the first frame's pixels against the rest frame's (the host decodes them)
//   frames on the live clock, a few cases: frames over max(2× median, 34ms) (FrameMonitor)
import { useEffect, useRef, useState } from 'react';
import { PixelRatio, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type TextStyle } from 'react-native';
import { TextMorph, type TextMorphHandle } from 'react-native-torph-native';
import { engineSegmentation } from 'react-native-torph-native/additions';
import { CASES, NUMBER_CASES, type Result } from '@torph/test-cases';
import type { RunConfig } from './run-config';
import { EASINGS, SPEEDS, failColor, hairline, ink, morphText, muted, passColor, s as kit } from './kit';

// ── The corpus, as one list ──

type Align = 'left' | 'center' | 'right';
export type PlanCase = {
  key: string;
  mode: 'text' | 'numbers';
  index: number;
  label: string;
  tags: string[];
  values: (string | number)[];
  align: Align;
  minLines?: number;
  cursors?: (number | undefined)[];
  tabular: boolean;
  locale: string;
  decimals?: number;
};

export function corpus(): PlanCase[] {
  return [
    ...CASES.map((c, index): PlanCase => ({
      key: `text:${index}`,
      mode: 'text',
      index,
      label: c.label,
      tags: c.tags,
      values: c.values,
      align: c.align ?? 'left',
      minLines: c.minLines,
      tabular: false,
      locale: 'en',
    })),
    ...NUMBER_CASES.map((c, index): PlanCase => ({
      key: `numbers:${index}`,
      mode: 'numbers',
      index,
      label: c.label,
      tags: c.tags,
      values: c.values,
      align: c.align ?? 'left',
      cursors: c.cursors,
      tabular: !!c.tabular,
      locale: c.locale ?? 'en',
      decimals: c.decimals,
    })),
  ];
}

/** What TextMorph shows for a value: numbers formatted, strings as they are. */
export const shownValue = (c: PlanCase, i: number) => {
  const v = c.values[i]!;
  return typeof v === 'number' ? v.toLocaleString(c.locale, { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals }) : v;
};

/** The device's share: the first `limit`, `only` matches, then every `shards`th from `shard`. */
export function planFor(config: Pick<RunConfig, 'shard' | 'shards' | 'only' | 'limit'>): PlanCase[] {
  let all = corpus();
  if (config.limit) all = all.slice(0, config.limit);
  if (config.only?.length) all = all.filter((c) => config.only!.some((o) => c.label.toLowerCase().includes(o.toLowerCase())));
  return all.filter((_, i) => i % Math.max(1, config.shards) === config.shard);
}

/** Every case's verify against the engine, in one go (pure: no view). */
export function runVerify() {
  const start = Date.now();
  const api = engineSegmentation();
  const run = (verify: () => Result): Result => {
    try {
      return verify();
    } catch (e) {
      return { pass: false, detail: `threw: ${(e as Error).message}` };
    }
  };
  const results = [
    ...CASES.map((c) => ({ mode: 'text', label: c.label, ...run(() => c.verify(api)) })),
    ...NUMBER_CASES.map((c) => ({ mode: 'numbers', label: c.label, ...run(() => c.verify(api)) })),
  ];
  return { results, ms: Date.now() - start };
}

// ── What a capture holds ──

type Rect = { x: number; y: number; w: number; h: number };
type Glyph = Rect & { text: string };
type Box = { id: string; text: string; phase: number; opacity: number; frame: Rect; glyphs?: Glyph[]; png?: string };
export type Capture = { scale: number; root: Rect; padding: number; png: string; boxes: Box[] };

const blank = (t: string) => /^[\s\u00A0\u200B\u202F]*$/.test(t);
const visible = (glyphs: Glyph[]) => glyphs.filter((g) => !blank(g.text) && g.w > 0);
/** Lines first, then along them; half a line of tolerance (verify-dom's glyphsIn). */
const reading = (glyphs: Glyph[]) => [...glyphs].sort((a, b) => (Math.abs(a.y - b.y) > a.h / 2 ? a.y - b.y : a.x - b.x));
const rootOf = (c: Capture) => ({ left: c.padding, top: c.padding, right: c.padding + c.root.w, bottom: c.padding + c.root.h, w: c.root.w, h: c.root.h });
const f = (n: number) => n.toFixed(2);

/** The settled text's glyphs, or null while boxes are drawn (or the capture has no glyph boxes). */
function restGlyphs(c: Capture): Glyph[] | null {
  if (c.boxes.length !== 1 || c.boxes[0]!.id !== 'text') return null;
  return c.boxes[0]!.glyphs ? visible(c.boxes[0]!.glyphs) : null;
}
const hasGlyphs = (c: Capture) => c.boxes.every((b) => b.glyphs !== undefined);

/** Glyphs grouped into visual lines (verify-dom's getVisualLines). */
function linesOf(glyphs: Glyph[]): Glyph[][] {
  const lines: Glyph[][] = [];
  let top = -Infinity;
  for (const g of reading(glyphs)) {
    if (!lines.length || Math.abs(g.y - top) > g.h / 2) {
      lines.push([]);
      top = g.y;
    }
    lines[lines.length - 1]!.push(g);
  }
  return lines;
}

/** The most any glyph moved between two lists read in the same order, or why they can't be compared. */
function displacement(before: Glyph[], after: Glyph[]): { worst: number; at: string } | string {
  const was = before.map((g) => g.text).join('');
  const now = after.map((g) => g.text).join('');
  if (was !== now) return `shows "${now}" where the text read "${was}"`;
  let worst = 0;
  let at = '';
  before.forEach((g, i) => {
    const dx = after[i]!.x - g.x;
    const dy = after[i]!.y - g.y;
    const d = Math.max(Math.abs(dx), Math.abs(dy));
    if (d > worst) {
      worst = d;
      at = `"${g.text}" Δ${f(dx)},${f(dy)}`;
    }
  });
  return { worst, at };
}

type Check = { pass: boolean; detail: string; metric?: number };
type Checks = Record<string, Check[]>;

function rest(c: Capture, expected: string): Check {
  const drawn = c.boxes.map((b) => b.text).join('');
  if (expected === '') return c.boxes.every((b) => b.text === '') ? { pass: true, detail: 'empty' } : { pass: false, detail: `draws "${drawn}" for an empty value` };
  if (c.boxes.length !== 1 || c.boxes[0]!.id !== 'text') return { pass: false, detail: `${c.boxes.length} boxes left after settling` };
  if (drawn !== expected) return { pass: false, detail: `draws "${drawn}" but the value is "${expected}"` };
  const glyphs = c.boxes[0]!.glyphs;
  if (glyphs) {
    const said = visible(glyphs).map((g) => g.text).join('');
    const want = Array.from(expected).filter((ch) => !blank(ch)).join('');
    if (said !== want) return { pass: false, detail: `glyphs read "${said}", the value "${want}"` };
  }
  return { pass: true, detail: 'one run of plain text' };
}

function bounds(c: Capture, glyphs: Glyph[]): Check {
  const r = rootOf(c);
  const tol = 2;
  const out = glyphs.filter((g) => g.x < r.left - tol || g.x + g.w > r.right + tol || g.y < r.top - tol || g.y + g.h > r.bottom + tol);
  if (!out.length) return { pass: true, detail: 'all glyphs within bounds' };
  const g = out[0]!;
  return { pass: false, detail: `${out.length} out of bounds, "${g.text}" at ${f(g.x - r.left)},${f(g.y - r.top)} ${f(g.w)}×${f(g.h)} in ${f(r.w)}×${f(r.h)}` };
}

function size(c: Capture, glyphs: Glyph[]): Check {
  if (!glyphs.length) return { pass: true, detail: 'no glyphs' };
  const r = rootOf(c);
  const top = Math.min(...glyphs.map((g) => g.y));
  const bottom = Math.max(...glyphs.map((g) => g.y + g.h));
  const off = r.h - (bottom - top);
  return Math.abs(off) <= 2 && Math.abs(top - r.top) <= 2
    ? { pass: true, detail: `view ${f(r.h)}pt for ${f(bottom - top)}pt of lines`, metric: Math.abs(off) }
    : { pass: false, detail: `stale size: view ${f(r.h)}pt tall, lines ${f(bottom - top)}pt from ${f(top - r.top)}`, metric: Math.abs(off) };
}

function align(c: Capture, glyphs: Glyph[], how: Align): Check {
  const r = rootOf(c);
  const lines = linesOf(glyphs);
  if (!lines.length) return { pass: true, detail: 'no lines to check' };
  const tol = 4;
  let worst = 0;
  const failures: string[] = [];
  lines.forEach((line, i) => {
    const left = Math.min(...line.map((g) => g.x));
    const right = Math.max(...line.map((g) => g.x + g.w));
    const gap = how === 'left' ? left - r.left : how === 'right' ? r.right - right : (left + right) / 2 - (r.left + r.right) / 2;
    worst = Math.max(worst, Math.abs(gap));
    if (Math.abs(gap) > tol) failures.push(`line ${i + 1} not ${how}-aligned (${f(gap)}pt, line ${f(right - left)} in ${f(r.w)})`);
  });
  return failures.length ? { pass: false, detail: failures.join(', '), metric: worst } : { pass: true, detail: `${how}-aligned (${lines.length} lines, ${f(worst)}pt)`, metric: worst };
}

function tabular(glyphs: Glyph[]): Check {
  const digits = glyphs.filter((g) => /^\d$/.test(g.text));
  if (digits.length < 2) return { pass: true, detail: `${digits.length} digits` };
  const widths = digits.map((g) => g.w);
  const spread = Math.max(...widths) - Math.min(...widths);
  return spread <= 0.5
    ? { pass: true, detail: `${digits.length} digits share a ${f(Math.max(...widths))}pt column`, metric: spread }
    : { pass: false, detail: `digit widths vary by ${f(spread)}pt — not tabular`, metric: spread };
}

/** From rest: the first frame shows exactly the old glyphs where they were (verifyNoJumpFromRest). */
function jumpFromRest(before: Glyph[], after: Capture): Check {
  const shown = reading(visible(after.boxes.filter((b) => b.opacity > 0.05).flatMap((b) => b.glyphs ?? [])));
  const d = displacement(reading(before), shown);
  if (typeof d === 'string') return { pass: false, detail: `the first frame ${d}` };
  return { pass: d.worst <= 0.5, detail: `from plain text to boxes the most any glyph moved was ${f(d.worst)}pt${d.at ? ` (${d.at})` : ''}`, metric: d.worst };
}

/** Mid-morph: every box on both sides of the change holds its place (verifyNoJump, by torph-id). */
function jumpMidMorph(before: Capture, after: Capture): Check {
  const was = new Map(before.boxes.map((b) => [b.id, b.frame]));
  let worst = 0;
  const jumps: string[] = [];
  for (const b of after.boxes) {
    const old = was.get(b.id);
    if (!old) continue;
    const d = Math.max(Math.abs(b.frame.x - old.x), Math.abs(b.frame.y - old.y));
    worst = Math.max(worst, d);
    if (d > 2) jumps.push(`"${b.text}"${b.phase === 2 ? '(exit)' : ''} Δ${f(b.frame.x - old.x)},${f(b.frame.y - old.y)}`);
  }
  const ids = (c: Capture) => c.boxes.map((b) => `${b.id === 'text' ? 'text' : JSON.stringify(b.text)}@${f(b.frame.x)},${f(b.frame.y)} ${f(b.frame.w)}×${f(b.frame.h)}`).join(' ');
  return jumps.length ? { pass: false, detail: `${jumps.join('; ')} [before: ${ids(before)} | after: ${ids(after)}]`, metric: worst } : { pass: true, detail: `no frame-0 jump (${f(worst)}pt)`, metric: worst };
}

/** A millisecond before the end, the staying boxes' glyphs sit where the settled text draws them. */
function join(end: Capture, settled: Glyph[]): Check {
  const staying = reading(visible(end.boxes.filter((b) => b.phase !== 2).flatMap((b) => b.glyphs ?? [])));
  const d = displacement(staying, reading(settled));
  if (typeof d === 'string') return { pass: false, detail: `at the join, the boxes ${d}` };
  return { pass: d.worst <= 0.5, detail: `boxes joined back into text; glyphs moved ${f(d.worst)}pt at most`, metric: d.worst };
}

/** Each check over every change: the worst first. */
function summarise(checks: Checks): Record<string, Check> {
  const out: Record<string, Check> = {};
  for (const [name, list] of Object.entries(checks)) {
    if (!list.length) continue;
    const failed = list.filter((c) => !c.pass);
    const metric = list.reduce((m, c) => Math.max(m, c.metric ?? 0), 0);
    const worst = list.reduce((w, c) => ((c.metric ?? 0) >= (w.metric ?? 0) ? c : w), list[0]!);
    out[name] = failed.length
      ? { pass: false, detail: `${failed.length}/${list.length} fail: ${failed[0]!.detail}`, metric }
      : { pass: true, detail: list.length > 1 ? `${list.length}× · worst: ${worst.detail}` : worst.detail, metric };
  }
  return out;
}

// ── The script ──

const DURATION = SPEEDS.default;
const SETTLE_GAP = 200;
const SPAM_GAP = 150;
const PADDING = 8;
const isSpam = (c: PlanCase) => c.tags.includes('spam');

type Event = { t: number; change?: number; sample?: 'rest' | 'end' };
/** A case's script: rest at 0, each change (sampled before and after), a sample just before each end, rest last. */
function scriptOf(c: PlanCase): Event[] {
  const gap = isSpam(c) ? SPAM_GAP : DURATION + SETTLE_GAP;
  const events: Event[] = [{ t: 0, sample: 'rest' }];
  let t = 100;
  for (let k = 1; k < c.values.length; k++) {
    events.push({ t, change: k });
    if (!isSpam(c)) events.push({ t: t + DURATION - 1, sample: 'end' });
    t += gap;
  }
  const last = events.filter((e) => e.change !== undefined).pop();
  if (last) events.push({ t: last.t + DURATION + SETTLE_GAP, sample: 'rest' });
  return events;
}

export type CaseResult = {
  key: string;
  mode: string;
  label: string;
  shard: number;
  platform: string;
  perScreen: number;
  changes: number;
  pass: boolean;
  checks: Record<string, Check>;
  /** rest → first frame pairs, base64 PNG composites, for the host's pixel check. */
  ink?: { step: number; rest: string; first: string; scale: number }[];
  ms: number;
  error?: string;
};

/** Every check for one case, from its captures in script order. */
function evaluate(c: PlanCase, shots: { t: number; step: number; kind: 'pre' | 'post' | 'rest' | 'end'; capture: Capture }[]): Pick<CaseResult, 'checks' | 'pass' | 'ink'> {
  const checks: Checks = { rest: [], bounds: [], size: [], align: [], lines: [], jump: [], join: [], tabular: [] };
  const ink: NonNullable<CaseResult['ink']> = [];
  const skipped: string[] = [];
  let lastRest: { glyphs: Glyph[] | null; capture: Capture } | null = null;
  let lastEnd: Capture | null = null;
  for (const shot of shots) {
    const cap = shot.capture;
    if (!hasGlyphs(cap)) skipped.push(shot.kind);
    if (shot.kind === 'rest' || shot.kind === 'pre') {
      const settled = shot.kind === 'rest' || cap.boxes.length === 0 || (cap.boxes.length === 1 && cap.boxes[0]!.id === 'text');
      if (!settled) {
        // A change lands mid-morph (spam): the boxes before it, for the jump check.
        lastRest = { glyphs: null, capture: cap };
        continue;
      }
      const expected = shownValue(c, shot.step);
      checks.rest!.push(rest(cap, expected));
      const glyphs = restGlyphs(cap);
      if (glyphs) {
        checks.bounds!.push(bounds(cap, glyphs));
        checks.size!.push(size(cap, glyphs));
        checks.align!.push(align(cap, glyphs, c.align));
        if (c.minLines && expected.includes('\n')) {
          const n = linesOf(glyphs).length;
          checks.lines!.push(n >= c.minLines ? { pass: true, detail: `${n} lines` } : { pass: false, detail: `expected ${c.minLines}+ lines, got ${n}` });
        }
        if (c.tabular) checks.tabular!.push(tabular(glyphs));
        if (lastEnd) checks.join!.push(join(lastEnd, glyphs));
      }
      lastEnd = null;
      lastRest = { glyphs, capture: cap };
    } else if (shot.kind === 'post') {
      if (lastRest?.glyphs) {
        checks.jump!.push(jumpFromRest(lastRest.glyphs, cap));
        ink.push({ step: shot.step, rest: lastRest.capture.png, first: cap.png, scale: cap.scale });
      } else if (lastRest) checks.jump!.push(jumpMidMorph(lastRest.capture, cap));
      // A first frame still at rest (a change to the value shown: nothing morphs) is a rest for the
      // next change; else the next compares box by box. ("text" is also a word's own box id: the
      // label in "text\n1,234", which a rest's whole-text box must not be matched with.)
      lastRest = { glyphs: restGlyphs(cap), capture: cap };
    } else {
      lastEnd = cap;
      const staying = visible(cap.boxes.filter((b) => b.phase !== 2).flatMap((b) => b.glyphs ?? []));
      if (staying.length) checks.bounds!.push(bounds(cap, staying));
    }
  }
  const summary = summarise(checks);
  if (skipped.length) summary.glyphs = { pass: true, detail: `skipped: ${skipped.length} captures carry no glyph boxes (bounds, size, align, lines, jump, join, tabular need them)` };
  return { checks: summary, pass: Object.values(summary).every((x) => x.pass), ink };
}

// ── Running ──

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Lets a prop change commit, lay out and draw. */
const settle = async () => {
  await frame();
  await frame();
  await wait(60);
};

/** Lines a value may take at the stage's width: its reserve on screen. */
const linesFor = (text: string, width: number) =>
  text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil((Array.from(line).length * 17.5) / width)), 0);

type Slot = { c: PlanCase; step: number; top: number; height: number };

async function post(host: string | undefined, path: string, body: unknown) {
  if (!host) return;
  try {
    await fetch(host + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    // The host went away: results stay on screen.
  }
}

export type RunSummary = { verify: { pass: number; total: number; ms: number; failing: string[] }; cases: CaseResult[]; done: boolean; msPerCase?: number; status: string };

/** Mounts each screenful of cases, plays their scripts and reports. `config.host` undefined: in-app only. */
export function RunChecks({ config, onExit }: { config: Omit<RunConfig, 'host'> & { host?: string }; onExit?: () => void }) {
  const { width, height } = useWindowDimensions();
  const stage = width - 40 - 32;
  const [slots, setSlots] = useState<Slot[]>([]);
  const [live, setLive] = useState<Slot | null>(null);
  const [summary, setSummary] = useState<RunSummary>({ verify: { pass: 0, total: 0, ms: 0, failing: [] }, cases: [], done: false, status: 'Running verify…' });
  const morphs = useRef<(TextMorphHandle | null)[]>([]);
  const completed = useRef<(() => void) | null>(null);

  useEffect(() => {
    let alive = true;
    const { host } = config;
    const platform = Platform.OS;
    const update = (patch: Partial<RunSummary>) => alive && setSummary((s) => ({ ...s, ...patch }));
    (async () => {
      try {
        await post(host, '/run/hello', { platform, shard: config.shard, scale: PixelRatio.get(), width, height, perScreen: config.perScreen });
        const v = runVerify();
        const failing = v.results.filter((r) => !r.pass).map((r) => `${r.mode}: ${r.label}`);
        update({ verify: { pass: v.results.length - failing.length, total: v.results.length, ms: v.ms, failing } });
        await post(host, '/run/verify', { shard: config.shard, platform, ...v });

        const plan = planFor(config);
        const results: CaseResult[] = [];
        const started = Date.now();
        for (let at = 0; at < plan.length && alive; ) {
          // A screenful: up to perScreen cases, each with room for its tallest value.
          const batch: Slot[] = [];
          let top = 60;
          while (at < plan.length && batch.length < config.perScreen) {
            const c = plan[at]!;
            const lines = Math.max(...c.values.map((_, i) => linesFor(shownValue(c, i), stage)));
            const h = lines * 36 + 24;
            if (batch.length && top + h > height - 20) break;
            batch.push({ c, step: 0, top, height: h });
            top += h;
            at++;
          }
          update({ status: `Playing ${at}/${plan.length}: ${batch.map((b) => b.c.label).join(' · ')}` });
          const t0 = Date.now();
          const out = await runBatch(batch);
          const each = (Date.now() - t0) / batch.length;
          for (const r of out) {
            r.ms = each;
            results.push(r);
            await post(host, '/run/case', r);
            update({ cases: [...results] });
          }
        }
        const msPerCase = results.length ? (Date.now() - started) / results.length : 0;
        update({ msPerCase });

        // Dropped frames: a few cases on the live clock.
        for (const label of config.live) {
          if (!alive) break;
          const c = plan.find((p) => p.label === label);
          if (!c) continue;
          update({ status: `Live: ${label}` });
          const frames = await runLive(c);
          await post(host, '/run/frames', { key: c.key, label, shard: config.shard, ...frames });
          const r = results.find((x) => x.key === c.key);
          if (r) {
            r.checks.frames = frames;
            r.pass = r.pass && frames.pass;
            update({ cases: [...results] });
          }
        }
        update({ done: true, status: 'Done' });
        await post(host, '/run/done', { shard: config.shard, platform, cases: results.length, msPerCase });
      } catch (e) {
        update({ status: `error: ${String(e)}` });
        await post(host, '/run/error', { shard: config.shard, platform, error: String(e) });
      }
    })();

    async function runBatch(batch: Slot[]): Promise<CaseResult[]> {
      morphs.current = [];
      setSlots(batch.map((b) => ({ ...b })));
      await settle();
      await settle();
      await settle();
      const scripts = batch.map((b) => scriptOf(b.c));
      const steps = batch.map(() => 0);
      const shots: Parameters<typeof evaluate>[1][] = batch.map(() => []);
      const errors: (string | undefined)[] = batch.map(() => undefined);
      const capture = async (indices: number[], kind: (i: number) => 'pre' | 'post' | 'rest' | 'end', t: number) => {
        const got = await Promise.all(indices.map((i) => morphs.current[i]?.testing.capture(PADDING).catch((e: unknown) => String(e)) ?? Promise.resolve('unmounted')));
        got.forEach((json, k) => {
          const i = indices[k]!;
          try {
            const capture = JSON.parse(json) as Capture;
            // Each box's own image isn't read here; the composite only where the host compares pixels.
            capture.boxes.forEach((b) => delete b.png);
            if (kind(i) === 'end') capture.png = '';
            shots[i]!.push({ t, step: steps[i]!, kind: kind(i), capture });
          } catch {
            errors[i] = `capture at ${t}ms: ${json.slice(0, 120)}`;
          }
        });
      };
      const times = [...new Set(scripts.flat().map((e) => e.t))].sort((a, b) => a - b);
      for (const t of times) {
        if (!alive) break;
        morphs.current.forEach((m) => m?.testing.seekScript(t));
        await settle();
        const at = scripts.map((s) => s.filter((e) => e.t === t));
        const changing = at.map((e, i) => (e.some((x) => x.change !== undefined) ? i : -1)).filter((i) => i >= 0);
        const sampling = at.map((e, i) => (e.some((x) => x.sample) ? i : -1)).filter((i) => i >= 0);
        // Before the change: what it lands on (rest, or a morph mid-flight).
        const before = [...new Set([...changing, ...sampling])];
        if (before.length) await capture(before, (i) => (changing.includes(i) ? 'pre' : at[i]!.find((x) => x.sample)!.sample!), t);
        if (changing.length) {
          for (const i of changing) steps[i] = at[i]!.find((x) => x.change !== undefined)!.change!;
          setSlots((prev) => prev.map((s, i) => (changing.includes(i) ? { ...s, step: steps[i]! } : s)));
          await settle();
          await capture(changing, () => 'post', t);
        }
      }
      morphs.current.forEach((m) => m?.testing.seek(NaN));
      const out = batch.map((b, i): CaseResult => {
        const changes = b.c.values.length - 1;
        const base = { key: b.c.key, mode: b.c.mode, label: b.c.label, shard: config.shard, platform, perScreen: config.perScreen, changes, ms: 0 };
        if (errors[i]) return { ...base, pass: false, checks: {}, error: errors[i] };
        return { ...base, ...evaluate(b.c, shots[i]!) };
      });
      setSlots([]);
      await settle();
      return out;
    }

    async function runLive(c: PlanCase): Promise<Check & { frames: number; dropped: number; longest: number; median: number }> {
      setLive({ c, step: 0, top: 80, height: 0 });
      await settle();
      await settle();
      const intervals: number[] = [];
      for (let k = 1; k < c.values.length && alive; k++) {
        const done = new Promise<void>((r) => {
          completed.current = r;
          setTimeout(r, DURATION + 1000);
        });
        let last = 0;
        let running = true;
        const tick = (now: number) => {
          if (!running) return;
          if (last) intervals.push(now - last);
          last = now;
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        setLive((l) => (l ? { ...l, step: k } : l));
        await done;
        running = false;
        await wait(isSpam(c) ? 0 : 100);
      }
      setLive(null);
      await settle();
      if (!intervals.length) return { pass: true, detail: 'no frames', frames: 0, dropped: 0, longest: 0, median: 0 };
      const sorted = [...intervals].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)] ?? 16.67;
      const limit = Math.max(median * 2, 34);
      const dropped = intervals.filter((t) => t > limit).length;
      const longest = sorted[sorted.length - 1]!;
      const hz = Math.round(1000 / median);
      return {
        pass: dropped === 0,
        detail: `${intervals.length}f@${hz}Hz ${dropped} dropped, worst ${longest.toFixed(1)}ms (JS frame clock)`,
        metric: dropped,
        frames: intervals.length,
        dropped,
        longest,
        median,
      };
    }

    return () => {
      alive = false;
    };
    // One run per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const failing = summary.cases.filter((r) => !r.pass);
  const styleOf = (c: PlanCase): TextStyle[] => [morphText, { textAlign: c.align, width: stage }, c.tabular ? { fontVariant: ['tabular-nums'] } : {}];
  const playing = slots.length > 0 || live !== null;

  return (
    <View style={[StyleSheet.absoluteFill, r.page]}>
      {playing ? (
        <>
          {slots.map((slot, i) => (
            <View key={slot.c.key} style={[r.slot, { top: slot.top, width: stage }]} pointerEvents="none">
              <TextMorph
                ref={(h) => {
                  morphs.current[i] = h;
                }}
                duration={DURATION}
                ease={EASINGS.default}
                locale={slot.c.mode === 'numbers' ? slot.c.locale : undefined}
                decimals={slot.c.mode === 'numbers' ? slot.c.decimals : undefined}
                cursorIndex={slot.c.cursors?.[slot.step]}
                style={styleOf(slot.c)}
              >
                {slot.c.values[slot.step]!}
              </TextMorph>
            </View>
          ))}
          {live && (
            <View style={[r.slot, { top: live.top, width: stage }]} pointerEvents="none">
              <TextMorph
                duration={DURATION}
                ease={EASINGS.default}
                locale={live.c.mode === 'numbers' ? live.c.locale : undefined}
                decimals={live.c.mode === 'numbers' ? live.c.decimals : undefined}
                cursorIndex={live.c.cursors?.[live.step]}
                onAnimationComplete={() => completed.current?.()}
                style={styleOf(live.c)}
              >
                {live.c.values[live.step]!}
              </TextMorph>
            </View>
          )}
          <Text style={r.status} numberOfLines={2}>
            {summary.status}
          </Text>
        </>
      ) : (
        <ScrollView contentContainerStyle={r.content}>
          <Text style={kit.title}>Run checks</Text>
          <Text style={[r.line, { color: summary.verify.total && summary.verify.pass === summary.verify.total ? passColor : summary.verify.total ? failColor : muted }]}>
            verify {summary.verify.pass}/{summary.verify.total} ({summary.verify.ms} ms)
          </Text>
          <Text style={[r.line, { color: failing.length ? failColor : summary.cases.length ? passColor : muted }]}>
            geometry {summary.cases.length - failing.length}/{summary.cases.length} cases
            {summary.msPerCase ? ` · ${Math.round(summary.msPerCase)} ms/case · ${config.perScreen}/screen` : ''}
          </Text>
          <Text style={kit.description}>{summary.status}</Text>
          {summary.verify.failing.map((l) => (
            <Text key={l} style={r.fail}>
              verify FAIL {l}
            </Text>
          ))}
          {summary.cases.map((c) => (
            <View key={c.key} style={r.case}>
              <Text style={[r.line, { color: c.pass ? passColor : failColor }]}>
                {c.pass ? 'PASS' : 'FAIL'} {c.label}
              </Text>
              {!c.pass &&
                Object.entries(c.checks)
                  .filter(([, x]) => !x.pass)
                  .map(([name, x]) => (
                    <Text key={name} style={r.detail}>
                      {name}: {x.detail}
                    </Text>
                  ))}
              {c.error && <Text style={r.detail}>{c.error}</Text>}
            </View>
          ))}
          {summary.done && onExit && (
            <Pressable onPress={onExit} style={kit.primary}>
              <Text style={kit.primaryText}>Back to the testbench</Text>
            </Pressable>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const r = StyleSheet.create({
  page: { backgroundColor: '#FFFFFF', zIndex: 10 },
  slot: { position: 'absolute', left: 36 },
  status: { position: 'absolute', left: 20, right: 20, bottom: 24, fontSize: 11, color: muted },
  content: { paddingTop: 64, paddingBottom: 64, paddingHorizontal: 20, gap: 8 },
  line: { fontWeight: '600', fontSize: 14, color: ink },
  fail: { fontSize: 12, color: failColor },
  case: { paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: hairline },
  detail: { fontSize: 12, lineHeight: 16, color: muted },
});
