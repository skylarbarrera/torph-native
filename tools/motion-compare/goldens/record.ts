#!/usr/bin/env bun
/**
 * Golden recorder: runs upstream torph's own TypeScript (happy-dom, as its tests do) on a
 * virtual clock and writes, per plugin, the ordered trace of everything torph asks of the
 * platform: element.animate calls, cancels and seeks, box text writes, box add/remove,
 * accessibility text, and timers. See README.md next to this file.
 *
 *   bun tools/motion-compare/goldens/record.ts [torphDir] [--plugin a,b] [--check]
 *
 * Each case runs in its own child process (`--child`), so torph's module-level state
 * (plugin ID counters, caches) starts fresh: a case's IDs don't depend on which ran before.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { cpus, homedir } from "node:os";
import { join, resolve } from "node:path";

export const PINNED = "c4c2359669224593597d5987d4be106fe6646f6b";
const HERE = import.meta.dir;
const FIXTURES = join(HERE, "fixtures");

// ---------------------------------------------------------------------------------------
// Corpus
// ---------------------------------------------------------------------------------------

/** Every change lands at a fixed virtual time; t=0 is the first (static) render. */
type Change = { t: number; value: string };
type CaseSpec = {
  label: string;
  changes: Change[];
  /** Options passed to the plugin factory; omitted means `name()`. */
  pluginOptions?: Record<string, unknown>;
};

const D = 400; // torph's default duration, which every case uses.
const T1 = 100; // the change under test
const MID = T1 + 0.4 * D; // an interruption, 40% into the first change's duration

const two = (label: string, a: string, b: string, o?: CaseSpec["pluginOptions"]): CaseSpec => ({
  label,
  pluginOptions: o,
  changes: [
    { t: 0, value: a },
    { t: T1, value: b },
  ],
});
const interrupt = (
  a: string,
  b: string,
  c: string,
  at = MID,
  o?: CaseSpec["pluginOptions"],
): CaseSpec => ({
  label: `interrupt: ${JSON.stringify(a)} → ${JSON.stringify(b)} → ${JSON.stringify(c)} at t=${at}`,
  pluginOptions: o,
  changes: [
    { t: 0, value: a },
    { t: T1, value: b },
    { t: at, value: c },
  ],
});
const change = (a: string, b: string, o?: CaseSpec["pluginOptions"], note = "") =>
  two(`${JSON.stringify(a)} → ${JSON.stringify(b)}${note}`, a, b, o);

export const CORPUS: Record<string, CaseSpec[]> = {
  classic: [
    change("hello world", "hello there"),
    change("$1,234", "$1,299"),
    change("Copy", "Copied"),
    interrupt("hello world", "hello there", "goodbye"),
  ],
  words: [
    change("hello world", "hello there"),
    change("Monday", "Tuesday"),
    interrupt("one two three", "one 2 three", "1 two three"),
  ],
  caseless: [
    change("hello world", "Hello World", undefined, " (case only)"),
    change("SAVE", "save", undefined, " (case only)"),
    change("Save draft", "SAVED"),
    interrupt("hello", "HELLO", "Hello"),
  ],
  tokens: [
    change("getUserName", "getUserEmail"),
    change("src/app/page.tsx", "src/lib/page.ts"),
    change("XMLHttpRequest", "XMLHttpResponse"),
    interrupt("fetchUserData", "fetchUserProfile", "loadUserProfile"),
  ],
  ripple: [
    change("hello world", "hello there"),
    change("abcdef", "abcXef"),
    interrupt("ripple", "rippled", "tipple"),
  ],
  inflate: [
    change("cat", "dog"),
    change("hello", "hello world"),
    interrupt("one", "three", "two"),
  ],
  stamp: [
    change("draft", "approved"),
    change("Status: draft", "Status: sent"),
    interrupt("draft", "approved", "rejected"),
  ],
  typewriter: [
    change("hello", "help me"),
    change("abc", ""),
    interrupt("hello world", "hello there", "hi"),
  ],
  rows: [
    change("alpha\nbeta\ngamma", "gamma\nalpha\nbeta", undefined, " (reorder)"),
    change("alpha\nbeta", "alpha\nbeta\ndelta", undefined, " (row added)"),
    change("one\ntwo\nthree", "one\nthree", undefined, " (row removed)"),
    interrupt("a\nb\nc", "c\nb\na", "b\na\nc"),
  ],
  countup: [
    change("$100", "$1,250"),
    change("42", "7"),
    change("3.5%", "12.25%"),
    interrupt("0", "1,000", "250", T1 + 300),
  ],
  mask: [
    change("hello world", "hello there"),
    change("hello world", "hello there", { tilt: 30 }, " tilt 30"),
    change("hello world", "hello there", { from: "left" }, " from left"),
    change("hello world", "hello there", { from: "right" }, " from right"),
    change("one\ntwo", "one\nthree", { cascade: "line" }, " cascade line"),
    interrupt("hello world", "hello there", "goodbye"),
    interrupt("hello world", "hello there", "goodbye", MID, { tilt: 30 }),
  ],
  roll: [
    change("Monday", "Tuesday"),
    change("Monday", "Tuesday", { direction: "down" }, " down"),
    interrupt("Monday", "Tuesday", "Wednesday"),
  ],
  reveal: [
    change("1234", "5678"),
    change("secret", "public"),
    interrupt("1234", "5678", "9012"),
  ],
  lookalike: [
    change("Hello", "Help!"),
    change("S0LID", "50L1D"),
    change("ok", "okay"),
    interrupt("Hello", "Help!", "Jello"),
  ],
  scramble: [
    change("hello", "world"),
    change("ab", "abcd"),
    interrupt("hello", "world", "help"),
  ],
  flap: [
    change("NYC", "LAX"),
    change("GATE 12", "GATE 7"),
    interrupt("NYC", "LAX", "SFO"),
  ],
  smoke: [
    change("fire", "smoke"),
    change("hello world", "hello"),
    interrupt("fire", "smoke", "ash"),
    change("smoke signals", "fire", { rise: 2 }, " rise 2"),
    change("one\ntwo", "one\nthree"),
  ],
  squash: [
    change("red blue", "blue red"),
    change("cat", "cart"),
    interrupt("red blue", "blue red", "red"),
    change("one two", "two one", { stretch: 0.3, hop: "8px" }, " stretch 0.3 hop 8px"),
    change("a", "abcdefghijk"),
    interrupt("red blue", "blue red", "blue", MID),
  ],
  neon: [
    change("OPEN", "CLOSED"),
    change("BAR", "BAR & GRILL"),
    interrupt("OPEN", "CLOSED", "OPEN"),
  ],
  glitch: [
    change("online", "offline"),
    change("ok", "error 404"),
    interrupt("online", "offline", "unknown"),
  ],
  redline: [
    change("the quick brown fox", "the slow brown dog"),
    change(
      "alpha beta\ngamma delta\nepsilon",
      "alpha beta\ngamma omega\nzeta\nepsilon",
      undefined,
      " (multi-line)",
    ),
    // Mid-linger: the first change's removed words are still struck through in the line.
    interrupt("one two\nthree four", "one 2\nthree four", "one 2\nfour", T1 + 1.0 * D),
    interrupt("the quick brown fox", "the slow brown dog", "a slow dog"),
  ],
};

export const PLUGINS = Object.keys(CORPUS);

// ---------------------------------------------------------------------------------------
// Deterministic platform: fixed metrics, virtual clock, seeded random
// ---------------------------------------------------------------------------------------

/** The text measure stub: every UTF-16 unit one fixed advance, every line one fixed height. */
export const MEASURE = {
  advancePx: 10,
  lineHeightPx: 20,
  fontSizePx: 16,
  rootOrigin: { x: 0, y: 0 },
  /** happy-dom has no canvas: no ligature shaping, no slot ink, so slot clips are 0. */
  canvas: null,
};

/** rAF callbacks run on this grid; a callback registered at t runs at the first frame strictly after t. */
const FRAME_MS = 16;
/** A case that hasn't come to rest by now is cut off and marked `truncated`. */
const MAX_MS = 20000;

const MORPH_OPTIONS = { duration: D, respectReducedMotion: false } as const;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** JSON-safe, byte-stable copy: undefined dropped, non-finite numbers spelled out, -0 as 0. */
function clean(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (typeof value === "number") {
    if (Number.isNaN(value)) return "NaN";
    if (value === Infinity) return "Infinity";
    if (value === -Infinity) return "-Infinity";
    return Object.is(value, -0) ? 0 : value;
  }
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => clean(v) ?? null);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    const c = clean(v);
    if (c !== undefined) out[k] = c;
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// Child: record one case
// ---------------------------------------------------------------------------------------

async function recordCase(torph: string, plugin: string, index: number) {
  const SRC = join(torph, "packages/torph/src");
  const spec = CORPUS[plugin]![index]!;
  const realSetImmediate = globalThis.setImmediate;
  const drain = () => new Promise<void>((r) => realSetImmediate(() => r()));
  process.on("unhandledRejection", () => {});

  // --- happy-dom, as torph's own tests use it ---------------------------------------------
  const happy = await import(join(torph, "packages/torph/node_modules/happy-dom/lib/index.js"));
  const win = new happy.Window({ url: "http://localhost/", width: 1024, height: 768 });
  const g = globalThis as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(win)) {
    if (key in g || key === "undefined" || key === "NaN") continue;
    const desc = Object.getOwnPropertyDescriptor(win, key)!;
    Object.defineProperty(g, key, { ...desc, configurable: true });
  }
  const define = (key: string, value: unknown) =>
    Object.defineProperty(g, key, { value, configurable: true, writable: true });
  define("window", win);
  define("document", win.document);
  define("getComputedStyle", win.getComputedStyle.bind(win));
  define("matchMedia", win.matchMedia.bind(win));
  const CSSObj = (win as any).CSS;
  // Chrome accepts every easing torph builds (linear(), cubic-bezier, steps); happy-dom accepts none.
  const supports = CSSObj.supports.bind(CSSObj);
  CSSObj.supports = (a: string, b?: string) =>
    a === "transition-timing-function" && b !== undefined ? true : supports(a, b);
  define("CSS", CSSObj);

  const W = win as any;
  const ATTR = {
    ROOT: "torph-root",
    ITEM: "torph-item",
    ID: "torph-id",
    KIND: "torph-kind",
    SLOT: "torph-slot",
    EXITING: "torph-exiting",
    LINGER: "torph-lingering",
    SR: "torph-sr",
    TEXT: "torph-text",
  };

  // --- trace --------------------------------------------------------------------------------
  let now = 0;
  const trace: Record<string, unknown>[] = [];
  let root: HTMLElement | null = null;
  const handles = new WeakMap<object, number>();
  let nextHandle = 1;
  const handle = (n: object) => {
    let h = handles.get(n);
    if (!h) handles.set(n, (h = nextHandle++));
    return h;
  };

  const role = (el: Element): string => {
    if (el === root) return "root";
    if (el.hasAttribute(ATTR.SR)) return "sr";
    if (el.hasAttribute(ATTR.TEXT)) return "text";
    if (el.hasAttribute(ATTR.ITEM)) return el.tagName === "BR" ? "break" : "box";
    if (el.parentElement?.hasAttribute(ATTR.ITEM)) return "mover";
    return "other";
  };
  const describe = (node: Node): Record<string, unknown> => {
    if (node.nodeType !== 1) return { el: handle(node), role: "textnode", text: node.textContent };
    const el = node as Element;
    const r = role(el);
    const box = r === "mover" ? el.parentElement! : el;
    return {
      el: handle(el),
      role: r,
      id: r === "box" || r === "break" || r === "mover" ? box.getAttribute(ATTR.ID) : undefined,
      kind: box.getAttribute(ATTR.KIND) ?? undefined,
      text: r === "root" ? undefined : el.textContent,
      exiting: box.hasAttribute(ATTR.EXITING) || undefined,
      lingering: box.hasAttribute(ATTR.LINGER) || undefined,
    };
  };

  let rng = mulberry32(1);
  let draws = 0;
  let drawsFlushed = 0;
  Math.random = () => {
    draws++;
    return rng();
  };

  let observer: MutationObserver | null = null;
  const delivered: MutationRecord[] = [];
  const STYLE_ATTRS = new Set(["style", ATTR.EXITING, ATTR.LINGER, ATTR.SLOT, ATTR.KIND, "dir", ATTR.ROOT]);

  /** Turns pending DOM mutations (and random draws) into events, ahead of whatever is recorded next. */
  function flush() {
    if (draws !== drawsFlushed) {
      trace.push({ t: now, type: "rng", draws });
      drawsFlushed = draws;
    }
    if (!observer || !root) return;
    // happy-dom delivers records to the callback in a microtask; those come first.
    const records = [...delivered.splice(0), ...observer.takeRecords()];
    if (!records.length) return;
    // Root children: one status per node, in first-seen order.
    const seen = new Map<Node, { firstRemoved: boolean }>();
    const out: Record<string, unknown>[] = [];
    const texts = new Map<Element, number>();
    const attrs = new Map<string, number>();
    let a11y = -1;
    let order = false;
    for (const r of records) {
      const target = r.target as Node;
      if (r.type === "childList" && target === root) {
        order = true;
        for (const n of Array.from(r.removedNodes))
          if (!seen.has(n)) seen.set(n, { firstRemoved: true }), out.push({ node: n });
        for (const n of Array.from(r.addedNodes))
          if (!seen.has(n)) seen.set(n, { firstRemoved: false }), out.push({ node: n });
        continue;
      }
      const el = (target.nodeType === 1 ? target : target.parentElement) as Element | null;
      if (!el || !root.contains(el)) continue;
      if (r.type === "attributes") {
        if (!STYLE_ATTRS.has(r.attributeName!)) continue;
        const key = `${handle(el)}\u0000${r.attributeName}`;
        if (!attrs.has(key)) {
          attrs.set(key, out.length);
          out.push({ attr: el, name: r.attributeName });
        }
        continue;
      }
      // Text: inside the sr node, or a box / its mover.
      const sr = el.closest(`[${ATTR.SR}]`);
      if (sr) {
        if (a11y < 0) {
          a11y = out.length;
          out.push({ a11y: sr });
        }
        continue;
      }
      if (el === root) continue;
      const owner = el.closest(`[${ATTR.ITEM}] > *`) ?? el.closest(`[${ATTR.ITEM}]`) ?? el;
      if (!texts.has(owner)) {
        texts.set(owner, out.length);
        out.push({ text: owner });
      }
    }
    for (const o of out) {
      if (o.node) {
        const n = o.node as Node;
        const connected = n.parentNode === root;
        const status = seen.get(n)!.firstRemoved
          ? connected
            ? "move"
            : "remove"
          : connected
            ? "add"
            : "transient";
        if (status === "move") continue; // the order event says where it went
        trace.push({ t: now, type: status, target: describe(n) });
      } else if (o.attr) {
        const el = o.attr as Element;
        trace.push({
          t: now,
          type: o.name === "style" ? "style" : "attr",
          target: describe(el),
          name: o.name === "style" ? undefined : o.name,
          value: el.getAttribute(o.name as string),
        });
      } else if (o.a11y) {
        trace.push({ t: now, type: "a11y", text: (o.a11y as Element).textContent });
      } else if (o.text) {
        const el = o.text as Element;
        trace.push({ t: now, type: "text", target: describe(el) });
      }
    }
    if (order)
      trace.push({
        t: now,
        type: "order",
        children: Array.from(root.childNodes, (n) => describe(n).el),
      });
  }
  const emit = (event: Record<string, unknown>) => {
    flush();
    trace.push({ t: now, ...event });
  };

  /** Torph's own calls only: happy-dom's internals use timers too. */
  const fromTorph = () => {
    const stack = new Error().stack ?? "";
    const line = stack.split("\n").find((l) => l.includes(SRC));
    if (!line) return null;
    const m = /packages\/torph\/src\/([^:)]+)/.exec(line);
    return m ? m[1] : "?";
  };

  // --- virtual clock ----------------------------------------------------------------------------
  type Task = { due: number; seq: number; fn: () => void; id: number; interval?: number; traced: boolean };
  let seq = 0;
  let nextTimer = 1;
  const timers = new Map<number, Task>();
  const frames = new Map<number, { fn: FrameRequestCallback; at: number; seq: number }>();
  const anims = new Set<FakeAnimation>();

  const setTimeoutV = (fn: (...a: unknown[]) => void, delay = 0, ...args: unknown[]) => {
    const id = nextTimer++;
    const ms = Math.max(0, Number(delay) || 0);
    const site = fromTorph();
    timers.set(id, { due: now + ms, seq: seq++, fn: () => fn(...args), id, traced: !!site });
    if (site) emit({ type: "timer", id, delay: ms, site });
    return id;
  };
  const setIntervalV = (fn: (...a: unknown[]) => void, delay = 0, ...args: unknown[]) => {
    const id = setTimeoutV(fn, delay, ...args);
    timers.get(id)!.interval = Math.max(1, Number(delay) || 0);
    return id;
  };
  const clearTimeoutV = (id?: number) => {
    const task = id === undefined ? undefined : timers.get(id);
    if (!task) return;
    timers.delete(id!);
    if (task.traced) emit({ type: "timer-clear", id });
  };
  const rafV = (fn: FrameRequestCallback) => {
    const id = nextTimer++;
    const at = (Math.floor(now / FRAME_MS) + 1) * FRAME_MS;
    frames.set(id, { fn, at, seq: seq++ });
    const site = fromTorph();
    if (site) emit({ type: "raf", id, at, site });
    return id;
  };
  const cafV = (id: number) => void frames.delete(id);
  for (const target of [g, W]) {
    target.setTimeout = setTimeoutV;
    target.clearTimeout = clearTimeoutV;
    target.setInterval = setIntervalV;
    target.clearInterval = clearTimeoutV;
    target.requestAnimationFrame = rafV;
    target.cancelAnimationFrame = cafV;
  }
  const perf = { now: () => now, timeOrigin: 0 };
  Object.defineProperty(g, "performance", { value: perf, configurable: true, writable: true });
  W.performance = perf;
  Date.now = () => now;

  // --- Web Animations, on the virtual clock -------------------------------------------------------
  let nextAnim = 1;
  const EMPTY_TIMING = {
    delay: 0,
    endDelay: 0,
    fill: "auto",
    iterationStart: 0,
    iterations: 1,
    duration: "auto",
    direction: "normal",
    easing: "linear",
  };

  /** As Chrome's getKeyframes() reports them. */
  function computeKeyframes(input: unknown) {
    let list: Record<string, unknown>[];
    if (Array.isArray(input)) list = input.map((f) => ({ ...(f as object) }));
    else if (input && typeof input === "object") {
      const obj = input as Record<string, unknown>;
      const arrays = Object.values(obj).filter(Array.isArray) as unknown[][];
      if (!arrays.length) list = [{ ...obj }];
      else {
        // Property-indexed: each list spread evenly over 0..1, merged by offset.
        const at = new Map<number, Record<string, unknown>>();
        for (const [k, v] of Object.entries(obj)) {
          if (k === "offset" || k === "easing" || k === "composite") continue;
          const values = Array.isArray(v) ? v : [v];
          values.forEach((value, i) => {
            const off = values.length === 1 ? 1 : i / (values.length - 1);
            if (!at.has(off)) at.set(off, { offset: off });
            at.get(off)![k] = value;
          });
        }
        list = [...at.keys()].sort((a, b) => a - b).map((k) => at.get(k)!);
      }
      // A lone keyframe without an offset is the end of the animation.
      if (list.length === 1 && list[0]!.offset === undefined) list[0]!.offset = 1;
    } else list = [];
    const offsets = list.map((f) => (typeof f.offset === "number" ? f.offset : null));
    const computed = [...offsets] as (number | null)[];
    if (computed.length > 1 && computed[0] === null) computed[0] = 0;
    if (computed.length > 0 && computed[computed.length - 1] === null) computed[computed.length - 1] = 1;
    for (let i = 0; i < computed.length; ) {
      if (computed[i] !== null) { i++; continue; }
      let j = i;
      while (computed[j] === null) j++;
      const a = computed[i - 1]!;
      const b = computed[j]!;
      for (let k = i; k < j; k++) computed[k] = a + ((b - a) * (k - i + 1)) / (j - i + 1);
      i = j;
    }
    return list.map((f, i) => {
      const out: Record<string, unknown> = {
        offset: offsets[i],
        easing: (f.easing as string) ?? "linear",
        composite: (f.composite as string) ?? "auto",
        computedOffset: computed[i],
      };
      for (const [k, v] of Object.entries(f)) {
        if (k === "offset" || k === "easing" || k === "composite") continue;
        out[k] = String(v);
      }
      return out;
    });
  }

  class FakeEffect {
    target: Element;
    composite: string;
    private keyframes: unknown;
    timing: typeof EMPTY_TIMING;
    constructor(target: Element, keyframes: unknown, options: unknown) {
      this.target = target;
      this.keyframes = keyframes;
      const o = (typeof options === "number" ? { duration: options } : (options ?? {})) as Record<string, unknown>;
      this.composite = (o.composite as string) ?? "replace";
      this.timing = { ...EMPTY_TIMING };
      for (const k of Object.keys(EMPTY_TIMING)) if (o[k] !== undefined) (this.timing as any)[k] = o[k];
    }
    get duration() {
      return typeof this.timing.duration === "number" ? this.timing.duration : 0;
    }
    get activeDuration() {
      const it = Number(this.timing.iterations);
      return it === 0 ? 0 : this.duration * it;
    }
    get endTime() {
      return Math.max(0, this.timing.delay + this.activeDuration + this.timing.endDelay);
    }
    getKeyframes() {
      return computeKeyframes(this.keyframes);
    }
    getTiming() {
      return { ...this.timing };
    }
    getComputedTiming() {
      return {
        ...this.timing,
        duration: this.duration,
        activeDuration: this.activeDuration,
        endTime: this.endTime,
        localTime: null,
        progress: null,
        currentIteration: null,
      };
    }
    updateTiming(t: Record<string, unknown>) {
      Object.assign(this.timing, t);
    }
  }

  class FakeAnimation {
    n = nextAnim++;
    effect: FakeEffect;
    id = "";
    startTime: number | null;
    private held: number | null = null;
    playbackRate = 1;
    playState: "running" | "paused" | "finished" | "idle" = "running";
    pending = false;
    replaceState = "active";
    timeline = null;
    onfinish: ((e: unknown) => void) | null = null;
    oncancel: ((e: unknown) => void) | null = null;
    onremove: ((e: unknown) => void) | null = null;
    private listeners: { type: string; fn: (e: unknown) => void }[] = [];
    finished!: Promise<FakeAnimation>;
    private settle!: { resolve: (a: FakeAnimation) => void; reject: (e: unknown) => void; done: boolean };
    ready: Promise<FakeAnimation>;
    seq = seq++;
    constructor(target: Element, keyframes: unknown, options: unknown) {
      this.effect = new FakeEffect(target, keyframes, options);
      this.startTime = now;
      this.fresh();
      this.ready = Promise.resolve(this);
      anims.add(this);
    }
    private fresh() {
      let resolve!: (a: FakeAnimation) => void;
      let reject!: (e: unknown) => void;
      this.finished = new Promise<FakeAnimation>((a, b) => ((resolve = a), (reject = b)));
      this.finished.catch(() => {});
      this.settle = { resolve, reject, done: false };
    }
    get currentTime(): number | null {
      if (this.playState === "idle") return null;
      if (this.held !== null) return this.held;
      return (now - this.startTime!) * this.playbackRate;
    }
    set currentTime(value: number | null) {
      if (value === null) return;
      emit({ type: "seek", anim: this.n, currentTime: value });
      if (this.playState === "paused" || this.playState === "idle") this.held = value;
      else this.startTime = now - value / this.playbackRate;
      if (this.playState === "finished" && value < this.effect.endTime) {
        this.playState = "running";
        this.fresh();
      }
    }
    /** Virtual time it finishes, or null if it never will from here. */
    finishAt(): number | null {
      if (this.playState !== "running" || this.playbackRate <= 0) return null;
      const end = this.effect.endTime;
      if (!Number.isFinite(end)) return null;
      return this.startTime! + end / this.playbackRate;
    }
    /** In effect, as getAnimations() counts it. */
    relevant() {
      if (this.playState === "running" || this.playState === "paused") return true;
      const fill = this.effect.timing.fill;
      return this.playState === "finished" && (fill === "forwards" || fill === "both");
    }
    complete() {
      this.playState = "finished";
      this.held = this.effect.endTime;
      emit({ type: "finish", anim: this.n });
      this.settle.done = true;
      this.settle.resolve(this);
      const event = { type: "finish", target: this, currentTime: this.held, timelineTime: now };
      this.onfinish?.(event);
      for (const l of this.listeners.filter((l) => l.type === "finish")) l.fn(event);
    }
    cancel() {
      if (this.playState === "idle") return;
      emit({ type: "cancel", anim: this.n });
      this.playState = "idle";
      this.held = null;
      if (!this.settle.done) this.settle.reject(new DOMException("The user aborted a request.", "AbortError"));
      this.fresh();
      const event = { type: "cancel", target: this, currentTime: null, timelineTime: now };
      this.oncancel?.(event);
      for (const l of this.listeners.filter((l) => l.type === "cancel")) l.fn(event);
    }
    finish() {
      if (this.playState === "idle" || this.playState === "finished") return;
      this.startTime = now - this.effect.endTime / this.playbackRate;
      this.complete();
    }
    pause() {
      if (this.playState === "idle") return;
      this.held = this.currentTime;
      this.playState = "paused";
      emit({ type: "pause", anim: this.n });
    }
    play() {
      const ct = this.playState === "idle" ? 0 : (this.currentTime ?? 0);
      if (this.playState === "finished" || this.playState === "idle") this.fresh();
      this.playState = "running";
      this.held = null;
      this.startTime = now - ct / this.playbackRate;
      emit({ type: "play", anim: this.n });
    }
    reverse() {
      emit({ type: "reverse", anim: this.n });
      this.updatePlaybackRate(-this.playbackRate);
    }
    updatePlaybackRate(rate: number) {
      const ct = this.currentTime;
      this.playbackRate = rate;
      emit({ type: "rate", anim: this.n, rate });
      if (ct !== null && this.held === null) this.startTime = now - ct / rate;
    }
    commitStyles() {}
    persist() {}
    addEventListener(type: string, fn: (e: unknown) => void) {
      this.listeners.push({ type, fn });
    }
    removeEventListener(type: string, fn: (e: unknown) => void) {
      this.listeners = this.listeners.filter((l) => l.type !== type || l.fn !== fn);
    }
  }

  W.Element.prototype.animate = function (this: Element, keyframes: unknown, options: unknown) {
    const anim = new FakeAnimation(this, keyframes, options);
    emit({
      type: "animate",
      anim: anim.n,
      target: describe(this),
      keyframes: clean(keyframes),
      options: clean(typeof options === "number" ? { duration: options } : (options ?? {})),
    });
    return anim;
  };
  const relevantUnder = (scope: (el: Element) => boolean) =>
    [...anims].filter((a) => a.relevant() && scope(a.effect.target)).sort((a, b) => a.seq - b.seq);
  W.Element.prototype.getAnimations = function (this: Element, options?: { subtree?: boolean }) {
    return relevantUnder((t) => t === this || (!!options?.subtree && this.contains(t)));
  };
  W.Document.prototype.getAnimations = function (this: Document) {
    return relevantUnder((t) => t.isConnected && t.ownerDocument === this);
  };
  if (W.ShadowRoot)
    W.ShadowRoot.prototype.getAnimations = function (this: ShadowRoot) {
      return relevantUnder((t) => this.contains(t));
    };

  // --- layout: fixed advance per character, fixed line height ------------------------------------------
  const ADV = MEASURE.advancePx;
  const LH = MEASURE.lineHeightPx;
  type Rect = { x: number; y: number; w: number; h: number };
  const px = (v: string) => parseFloat(v);
  /** A text element's own lines, split at its <br>s. */
  const linesOf = (el: Element) => {
    const lines = [0];
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType === 3) lines[lines.length - 1]! += (n as Text).data.length;
      else if ((n as Element).tagName === "BR") lines.push(0);
    }
    return lines;
  };
  const natural = (el: HTMLElement) => {
    if (el.hasAttribute(ATTR.TEXT)) {
      const lines = linesOf(el);
      return { w: Math.max(...lines) * ADV, h: lines.length * LH, lines };
    }
    if (el.tagName === "BR") return { w: 0, h: LH, lines: [0, 0] };
    return { w: (el.textContent ?? "").length * ADV, h: LH, lines: [(el.textContent ?? "").length] };
  };
  /** Every child of the root, laid out as one nowrap line box per value line. */
  function flow(r: HTMLElement) {
    const rects = new Map<Element, Rect>();
    let x = 0;
    let line = 0;
    let widest = 0;
    for (const child of Array.from(r.children) as HTMLElement[]) {
      if (child.hasAttribute(ATTR.SR)) continue;
      const n = natural(child);
      if (child.style.position === "absolute") {
        rects.set(child, {
          x: px(child.style.left) || 0,
          y: px(child.style.top) || 0,
          w: Number.isNaN(px(child.style.width)) ? n.w : px(child.style.width),
          h: Number.isNaN(px(child.style.height)) ? n.h : px(child.style.height),
        });
        continue;
      }
      if (child.tagName === "BR") {
        rects.set(child, { x, y: line * LH, w: 0, h: LH });
        widest = Math.max(widest, x);
        line++;
        x = 0;
        continue;
      }
      if (child.hasAttribute(ATTR.TEXT)) {
        rects.set(child, { x, y: line * LH, w: n.w, h: n.h });
        const last = n.lines.length - 1;
        widest = Math.max(widest, x + n.lines[0]! * ADV, n.w);
        if (last > 0) {
          line += last;
          x = n.lines[last]! * ADV;
        } else x += n.w;
        continue;
      }
      const w = Number.isNaN(px(child.style.width)) ? n.w : px(child.style.width);
      rects.set(child, { x, y: line * LH, w, h: LH });
      x += w;
      widest = Math.max(widest, x);
    }
    return { rects, width: widest, height: (line + 1) * LH };
  }
  function rootRect(r: HTMLElement): Rect {
    const f = flow(r);
    const w = px(r.style.width);
    const h = px(r.style.height);
    return {
      x: MEASURE.rootOrigin.x,
      y: MEASURE.rootOrigin.y,
      w: Number.isNaN(w) ? f.width : w,
      h: Number.isNaN(h) ? f.height : h,
    };
  }
  function rectOf(el: Element): Rect {
    if (!root || !root.contains(el)) return { x: 0, y: 0, w: 0, h: 0 };
    const o = MEASURE.rootOrigin;
    if (el === root) return rootRect(root);
    // The text's probe points: where their left/top put them.
    if (el.tagName === "I") {
      let x = 0;
      let y = 0;
      let at: Element | null = el;
      while (at && at.tagName === "I") {
        x += px((at as HTMLElement).style.left) || 0;
        y += px((at as HTMLElement).style.top) || 0;
        at = at.parentElement;
      }
      const base = at ? rectOf(at) : { x: o.x, y: o.y };
      return { x: base.x + x, y: base.y + y, w: 0, h: 0 };
    }
    let child: Element = el;
    while (child.parentElement && child.parentElement !== root) child = child.parentElement;
    const r = flow(root).rects.get(child);
    if (!r) return { x: o.x, y: o.y, w: 0, h: 0 };
    return { x: o.x + r.x, y: o.y + r.y, w: r.w, h: r.h };
  }
  const domRect = (r: Rect) => new W.DOMRect(r.x, r.y, r.w, r.h);
  W.Element.prototype.getBoundingClientRect = function (this: Element) {
    return domRect(rectOf(this));
  };
  W.Range.prototype.getBoundingClientRect = function (this: Range) {
    const node = this.startContainer;
    const parent = node.nodeType === 3 ? node.parentElement : (node as Element);
    if (!parent) return domRect({ x: 0, y: 0, w: 0, h: 0 });
    const base = rectOf(parent);
    let line = 0;
    if (parent.hasAttribute(ATTR.TEXT))
      for (let n = node.previousSibling; n; n = n.previousSibling)
        if ((n as Element).tagName === "BR") line++;
    return domRect({
      x: base.x + this.startOffset * ADV,
      y: base.y + line * LH,
      w: (this.endOffset - this.startOffset) * ADV,
      h: LH,
    });
  };
  const offsetProp = (name: string, get: (el: HTMLElement) => unknown) =>
    Object.defineProperty(W.HTMLElement.prototype, name, { configurable: true, get() { return get(this); } });
  offsetProp("offsetParent", (el) => (el === root ? el.ownerDocument.body : root && root.contains(el) ? root : null));
  offsetProp("offsetLeft", (el) => rectOf(el).x - (el === root ? 0 : MEASURE.rootOrigin.x));
  offsetProp("offsetTop", (el) => rectOf(el).y - (el === root ? 0 : MEASURE.rootOrigin.y));
  offsetProp("offsetWidth", (el) => rectOf(el).w);
  offsetProp("offsetHeight", (el) => rectOf(el).h);
  offsetProp("clientLeft", () => 0);
  offsetProp("clientTop", () => 0);

  // --- torph ------------------------------------------------------------------------------------------
  const { TextMorph } = await import(join(SRC, "lib/text-morph/index.ts"));
  const { classic } = await import(join(SRC, "lib/text-morph/plugins/index.ts"));
  const factory =
    plugin === "classic" ? classic : (await import(join(SRC, `plugins/${plugin}/index.ts`)))[plugin];
  if (typeof factory !== "function") throw new Error(`plugins/${plugin} exports no ${plugin}()`);
  const pluginOptions = spec.pluginOptions ?? {};
  const instance = spec.pluginOptions ? factory(spec.pluginOptions) : factory();

  const element = document.createElement("span");
  element.style.cssText = `font-size: ${MEASURE.fontSizePx}px; line-height: ${MEASURE.lineHeightPx}px`;
  document.body.appendChild(element);
  root = element;
  observer = new W.MutationObserver((records: MutationRecord[]) => void delivered.push(...records));
  observer!.observe(element, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  });
  const morph = new TextMorph({
    element,
    ...MORPH_OPTIONS,
    plugins: [instance],
    onAnimationStart: () => emit({ type: "morph-start" }),
    onAnimationComplete: () => emit({ type: "morph-complete" }),
    onAnimationCancel: () => emit({ type: "morph-cancel" }),
  });
  flush();

  // The driver's changes, as tasks on the same clock (ahead of timers due at the same time).
  const changes = spec.changes.map((c) => ({ ...c, seq: -1 - seq++ }));

  // --- run --------------------------------------------------------------------------------------------
  let truncated = false;
  await drain();
  flush();
  for (;;) {
    // The earliest thing due: a change, a timer, an animation finishing, then a frame.
    type Next = { at: number; rank: number; seq: number; run: () => void };
    let next: Next | null = null;
    const offer = (n: Next) => {
      if (!next || n.at < next.at || (n.at === next.at && (n.rank < next.rank || (n.rank === next.rank && n.seq < next.seq))))
        next = n;
    };
    for (const c of changes)
      offer({
        at: c.t,
        rank: 0,
        seq: c.seq,
        run: () => {
          changes.splice(changes.indexOf(c), 1);
          emit({ type: "update", value: c.value });
          morph.update(c.value);
        },
      });
    for (const task of timers.values())
      offer({
        at: task.due,
        rank: 1,
        seq: task.seq,
        run: () => {
          if (task.interval) {
            task.due += task.interval;
            task.seq = seq++;
          } else timers.delete(task.id);
          if (task.traced) emit({ type: "timer-fire", id: task.id });
          task.fn();
        },
      });
    for (const a of anims) {
      const at = a.finishAt();
      if (at === null) continue;
      offer({ at: Math.max(at, now), rank: 2, seq: a.seq, run: () => a.complete() });
    }
    if (frames.size) {
      const at = Math.min(...[...frames.values()].map((f) => f.at));
      offer({
        at,
        rank: 3,
        seq: 0,
        run: () => {
          const due = [...frames.entries()].filter(([, f]) => f.at <= at).sort((a, b) => a[1].seq - b[1].seq);
          for (const [id] of due) frames.delete(id);
          for (const [, f] of due) f.fn(now);
        },
      });
    }
    const chosen = next as Next | null;
    if (!chosen) break;
    if (chosen.at > MAX_MS) {
      truncated = true;
      break;
    }
    now = Math.max(now, chosen.at);
    chosen.run();
    flush();
    await drain();
    flush();
    // Finished animations that don't fill are gone; keep the set small.
    for (const a of anims) if (!a.relevant() && a.playState !== "running") anims.delete(a);
  }
  flush();
  const sr = element.querySelector(`[${ATTR.SR}]`);
  return clean({
    label: spec.label,
    plugins: [`${plugin}(${spec.pluginOptions ? JSON.stringify(pluginOptions) : ""})`],
    pluginOptions,
    changes: spec.changes,
    random: { draws },
    truncated: truncated || undefined,
    trace,
    end: {
      t: now,
      a11y: sr?.textContent ?? null,
      children: Array.from(element.childNodes, (n) => describe(n)),
      text: element.textContent,
    },
  });
}

// ---------------------------------------------------------------------------------------
// Parent: fan out, assemble, write or check
// ---------------------------------------------------------------------------------------

function git(torph: string, ...args: string[]) {
  const r = spawnSync("git", ["-C", torph, ...args], { encoding: "utf8" });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim() };
}

async function runChild(torph: string, plugin: string, index: number): Promise<unknown> {
  const proc = Bun.spawn(["bun", import.meta.path, "--child", torph, plugin, String(index)], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(`${plugin}#${index} exited ${code}\n${err}`);
  return JSON.parse(out);
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === "--child") {
    const [, torph, plugin, index] = argv;
    const result = await recordCase(torph!, plugin!, Number(index));
    process.stdout.write(JSON.stringify(result));
    process.exit(0);
  }
  const flag = (name: string) => {
    const i = argv.indexOf(name);
    if (i < 0) return undefined;
    const v = argv[i + 1];
    argv.splice(i, 2);
    return v;
  };
  const check = argv.includes("--check");
  if (check) argv.splice(argv.indexOf("--check"), 1);
  const only = flag("--plugin")?.split(",");
  let torph = resolve((argv[0] ?? join(homedir(), "src/torph")).replace(/^~(?=\/)/, homedir()));
  if (!existsSync(join(torph, "packages/torph/src/lib/text-morph/index.ts")))
    throw new Error(`${torph} is not a torph checkout`);
  // Real path: children tell torph's own calls apart by the source path in the stack.
  torph = realpathSync(torph);
  if (!existsSync(join(torph, "packages/torph/node_modules/happy-dom")))
    throw new Error(`happy-dom missing: run \`pnpm install\` in ${torph}`);

  const head = git(torph, "rev-parse", "HEAD").out;
  const same = git(torph, "diff", "--quiet", PINNED, "--", "packages/torph/src").ok;
  if (!same)
    console.warn(
      `warning: ${torph} packages/torph/src differs from pinned ${PINNED.slice(0, 7)} (HEAD ${head.slice(0, 7)}, working tree included); fixtures will say so`,
    );

  const plugins = only ?? PLUGINS;
  for (const p of plugins) if (!CORPUS[p]) throw new Error(`no corpus for ${p}`);
  const jobs = plugins.flatMap((p) => CORPUS[p]!.map((_, i) => ({ p, i })));
  const results = new Map<string, unknown>();
  let cursor = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(8, cpus().length)) }, async () => {
    while (cursor < jobs.length) {
      const { p, i } = jobs[cursor++]!;
      results.set(`${p}#${i}`, await runChild(torph, p, i));
    }
  });
  await Promise.all(workers);

  mkdirSync(FIXTURES, { recursive: true });
  let differ = 0;
  for (const p of plugins) {
    const fixture = {
      commit: same ? PINNED : head,
      ...(same ? {} : { sourceDiffersFromPinned: PINNED }),
      plugin: p,
      options: MORPH_OPTIONS,
      measure: MEASURE,
      clock: {
        frameMs: FRAME_MS,
        maxMs: MAX_MS,
        order: "change, timer, animation finish, frame; then registration order",
      },
      random: { algorithm: "mulberry32", seed: 1 },
      cases: CORPUS[p]!.map((_, i) => results.get(`${p}#${i}`)),
    };
    const text = `${JSON.stringify(fixture, null, 2)}\n`;
    const path = join(FIXTURES, `${p}.json`);
    if (check) {
      const old = existsSync(path) ? readFileSync(path, "utf8") : "";
      if (old !== text) {
        differ++;
        console.error(`differs: ${path}`);
      }
    } else writeFileSync(path, text);
    const counts = fixture.cases.map((c: any) => c.trace.length);
    console.log(`${p.padEnd(11)} ${String(fixture.cases.length).padStart(2)} cases  events ${counts.join(",")}`);
  }
  if (check) {
    console.log(differ ? `${differ} fixture(s) differ` : "all fixtures byte-identical");
    process.exit(differ ? 1 : 0);
  }
}

await main();
