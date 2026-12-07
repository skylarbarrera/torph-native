// Web Animations sampling of recorded `element.animate` calls: the reference the
// goldens comparator holds the engine's keyframe effects (C1) to.
//
// Follows Web Animations Level 1: timing phases and fill, effect easing over the
// whole iteration, computed keyframe offsets (missing ones spaced evenly),
// property-specific keyframes with neutral (underlying-value) keyframes added at
// 0 and 1, interval selection incl. the multiple-0/multiple-1 rules, per-interval
// easing, and composite replace/add. One iteration, forwards, playback rate 1.

export type Easing = (t: number) => number;

// A cubic-bézier solved to the browser's precision (Newton, then bisection).
function bezier(x1: number, y1: number, x2: number, y2: number): Easing {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const x = (t: number) => ((ax * t + bx) * t + cx) * t;
  const y = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (p: number) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    let t = p;
    for (let i = 0; i < 8; i++) {
      const e = x(t) - p;
      if (Math.abs(e) < 1e-12) return y(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-9) break;
      t -= e / d;
    }
    let lo = 0, hi = 1;
    t = p;
    for (let i = 0; i < 80; i++) {
      const v = x(t);
      if (Math.abs(v - p) < 1e-14) break;
      if (v < p) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return y(t);
  };
}

const NAMED: Record<string, [number, number, number, number]> = {
  ease: [0.25, 0.1, 0.25, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
};

export function parseEasing(name: string | undefined): Easing {
  const s = (name ?? "linear").trim().toLowerCase();
  if (s === "linear") return (t) => t;
  if (NAMED[s]) return bezier(...NAMED[s]!);
  // C1: steps(n[, position]), without the before flag (glitch's and neon's hard cuts).
  const st = s.match(/^steps\(\s*(\d+)\s*(?:,\s*([a-z-]+)\s*)?\)$/);
  if (st) {
    const n = Number(st[1]), at = st[2] ?? "end";
    const start = at === "jump-start" || at === "start", both = at === "jump-both";
    const jumps = start || at === "jump-end" || at === "end" ? n : at === "jump-none" ? n - 1 : both ? n + 1 : NaN;
    if (!(n >= 1 && jumps >= 1)) throw new Error(`unsupported easing ${name}`);
    return (x) => {
      let step = Math.floor(x * n);
      if (start || both) step += 1;
      if (x >= 0 && step < 0) step = 0;
      if (x <= 1 && step > jumps) step = jumps;
      return step / jumps;
    };
  }
  const m = s.match(/^cubic-bezier\(([^)]*)\)$/);
  if (m) {
    const v = m[1]!.split(",").map(Number);
    if (v.length === 4 && v.every(Number.isFinite)) return bezier(v[0]!, v[1]!, v[2]!, v[3]!);
  }
  throw new Error(`unsupported easing ${name}`);
}

/** Web Animations "compute missing keyframe offsets". */
export function computedOffsets(given: (number | undefined | null)[]): number[] {
  const out = given.map((o) => (o == null ? NaN : o));
  if (!out.length) return out;
  if (Number.isNaN(out[out.length - 1]!)) out[out.length - 1] = 1;
  if (out.length > 1 && Number.isNaN(out[0]!)) out[0] = 0;
  for (let i = 1; i < out.length; i++) {
    if (!Number.isNaN(out[i]!)) continue;
    let next = i;
    while (Number.isNaN(out[next]!)) next++;
    const a = out[i - 1]!, b = out[next]!;
    for (let j = i; j < next; j++) out[j] = a + ((b - a) * (j - i + 1)) / (next - i + 1);
    i = next;
  }
  return out;
}

export type Fill = "none" | "backwards" | "forwards" | "both" | "auto";
export type Timing = { delay?: number; duration: number; easing?: string; fill?: Fill; composite?: "replace" | "add" | "accumulate" };

/** Iteration progress after the effect's easing, or null when the effect has no say at `local` ms after it started. */
export function progress(timing: Timing, local: number): number | null {
  const delay = timing.delay ?? 0, duration = timing.duration;
  const fill = timing.fill ?? "none";
  let p: number;
  if (local < delay) {
    if (fill !== "backwards" && fill !== "both") return null;
    p = 0;
  } else if (local >= delay + duration) {
    if (fill !== "forwards" && fill !== "both") return null;
    p = 1;
  } else p = (local - delay) / duration;
  return parseEasing(timing.easing)(p);
}

/** One property's keyframe: its value (absent: neutral), computed offset and the easing to the next. */
export type PropertyKey<V> = { offset: number; value?: V; easing?: string };

/**
 * A property's value at transformed progress `p`, over `underlying`, from its
 * property-specific keyframes (in order, offsets computed).
 */
export function sampleProperty<V>(
  keys: PropertyKey<V>[],
  p: number,
  underlying: V,
  composite: "replace" | "add",
  lerp: (a: V, b: V, t: number) => V,
  add: (under: V, v: V) => V,
): V {
  type K = { offset: number; value: V; easing?: string };
  const ks: K[] = keys
    .filter((k) => k.value !== undefined)
    .map((k) => ({ offset: k.offset, value: composite === "add" ? add(underlying, k.value as V) : (k.value as V), easing: k.easing }));
  if (!ks.length) return underlying;
  if (!ks.some((k) => k.offset === 0)) ks.unshift({ offset: 0, value: underlying });
  if (!ks.some((k) => k.offset === 1)) ks.push({ offset: 1, value: underlying });
  const zeros = ks.filter((k) => k.offset === 0).length, ones = ks.filter((k) => k.offset === 1).length;
  if (p < 0 && zeros > 1) return ks[0]!.value;
  if (p >= 1 && ones > 1) return ks[ks.length - 1]!.value;
  let s = 0;
  for (let i = 0; i < ks.length; i++) if (ks[i]!.offset <= p && ks[i]!.offset < 1) s = i;
  if (s + 1 >= ks.length) return ks[s]!.value;
  const a = ks[s]!, b = ks[s + 1]!;
  const span = b.offset - a.offset;
  const dist = parseEasing(a.easing)(span === 0 ? 1 : (p - a.offset) / span);
  return lerp(a.value, b.value, dist);
}

// ── The CSS values torph animates on a box ──

/**
 * tx, ty: the `transform`'s translation; ts: its scale (`translate(…) scale(…)`, so the
 * translation isn't scaled); scale: the `scale` property (applied before `transform`, so it
 * scales the translation too); opacity.
 */
export type Pose = {
  tx: number; ty: number; ts: number; scale: number; opacity: number; caret: number;
  // C10: translateX(calc(n% + …)): a share of the box's width, added to tx once the box is known.
  txw: number;
  // C5: rotateX / rotateY (degrees) and the perspective (px; 0 none) they're seen through.
  rx: number; ry: number; persp: number;
  // C10: mask's sideways clip-path inset(0 0 0 0) (1) over the slot's.
  sides: number;
  // transform-origin as written, the last one set (C5's turn origin).
  origin: string;
  // C5: a transform list's 2D linear part (CSS matrix(a, b, c, d)) about `origin`, when it rotates,
  // skews or scales unevenly (smoke, squash); its uniform scale is in it too, and ts is then 1.
  lin: [number, number, number, number];
  // filter: blur(…), px.
  blur: number;
  // C8, text-shadow: neon's glow (its inner shadow's blur radius, px, and alpha: 0 for `none`)
  // and glitch's split (its first shadow's x offset, px).
  glow: number; glowA: number; split: number;
  // clip-path inset's top and bottom, shares of the box (glitch's bands).
  clipT: number; clipB: number;
};
export const REST: Pose = { tx: 0, ty: 0, ts: 1, scale: 1, opacity: 1, caret: 0, txw: 0, rx: 0, ry: 0, persp: 0, sides: 0, origin: "", lin: [1, 0, 0, 1], blur: 0, glow: 0, glowA: 0, split: 0, clipT: 0, clipB: 0 };
/** The root's font size, for em lengths in transforms (the recorder's root: 16px). */
let emPx = 16;
export function setEmPx(px: number) {
  emPx = px;
}
const length = (v: string, unit: string | undefined) => Number(v) * (unit === "em" ? emPx : 1);
/** tx, ty, ts, txw, rx, ry, persp. */
type Transform = [number, number, number, number, number, number, number];
const NUM = "(-?[\\d.e+-]+)";

/**
 * The transforms torph writes: `none`, `translate(x[, y])`, `translateX(…)` / `translateY(…)`
 * (lengths or `calc(n% + m em)`), `scale(s)`, `perspective(…)`, `rotateX(…deg)`, `rotateY(…deg)`,
 * as a list in that spirit; happy-dom's unread "" is `none`.
 */
export function parseTransform(v: string): Transform {
  let s = v.trim();
  const out: Transform = [0, 0, 1, 0, 0, 0, 0];
  if (s === "none" || s === "") return out;
  const len = (x: string) => {
    const c = x.trim().match(/^calc\(\s*(-?[\d.e+-]+)%\s*\+\s*(-?[\d.e+-]+)(px|em)\s*\)$/);
    if (c) return { px: length(c[2]!, c[3]), w: Number(c[1]) / 100 };
    // glitch's shove: calc(Xpx + Yem).
    const l2 = x.trim().match(/^calc\(\s*(-?[\d.e+-]+)(px|em)\s*\+\s*(-?[\d.e+-]+)(px|em)\s*\)$/);
    if (l2) return { px: length(l2[1]!, l2[2]) + length(l2[3]!, l2[4]), w: 0 };
    const l = x.trim().match(/^(-?[\d.e+-]+)(px|em)?$/);
    if (l) return { px: length(l[1]!, l[2]), w: 0 };
    return calcLength(x, v);
  };
  while (s) {
    const f = s.match(/^([a-zA-Z]+)\(((?:[^()]|\([^()]*\))*)\)\s*/);
    if (!f) throw new Error(`unsupported transform ${v}`);
    const [name, arg] = [f[1]!, f[2]!];
    const parts = arg.split(/,(?![^(]*\))/);
    switch (name) {
      case "translate": {
        const a = len(parts[0]!), b = parts[1] === undefined ? { px: 0, w: 0 } : len(parts[1]);
        out[0] += a.px; out[3] += a.w; out[1] += b.px;
        break;
      }
      case "translateX": { const a = len(arg); out[0] += a.px; out[3] += a.w; break; }
      case "translateY": out[1] += len(arg).px; break;
      case "scale": out[2] *= Number(arg); break;
      case "perspective": out[6] = len(arg).px; break;
      case "rotateX": out[4] += parseFloat(arg); break;
      case "rotateY": out[5] += parseFloat(arg); break;
      default: throw new Error(`unsupported transform ${v}`);
    }
    s = s.slice(f[0].length);
  }
  return out;
}
export const parseTranslate = (v: string): [number, number] => parseTransform(v).slice(0, 2) as [number, number];

/**
 * A `calc()` of lengths torph writes (smoke, squash): sums and differences of px, em and %
 * terms, each optionally multiplied by plain numbers ("calc(0px - 0.6em * 0.7)").
 */
export function calcLength(x: string, whole = x): { px: number; w: number } {
  const m = x.trim().match(/^calc\((.*)\)$/s);
  if (!m) throw new Error(`unsupported length ${x} in ${whole}`);
  const tokens = m[1]!.match(/-?[\d.]+(?:e[+-]?\d+)?(?:px|em|%)?|[+\-*/]/g);
  if (!tokens) throw new Error(`unsupported length ${x} in ${whole}`);
  let px = 0, w = 0, i = 0;
  // A term: a value, then any `* n` or `/ n`.
  const term = () => {
    const t = tokens[i++]!;
    const n = t.match(/^(-?[\d.]+(?:e[+-]?\d+)?)(px|em|%)?$/);
    if (!n) throw new Error(`unsupported calc ${x}`);
    let value = Number(n[1]), unit = n[2] ?? "";
    while (tokens[i] === "*" || tokens[i] === "/") {
      const op = tokens[i++]!, k = tokens[i++]!.match(/^(-?[\d.]+(?:e[+-]?\d+)?)(px|em|%)?$/);
      if (!k) throw new Error(`unsupported calc ${x}`);
      if (k[2] && op === "*" && !unit) { value *= Number(k[1]); unit = k[2]; continue; }
      if (k[2]) throw new Error(`unsupported calc ${x}`);
      value = op === "*" ? value * Number(k[1]) : value / Number(k[1]);
    }
    return { value, unit };
  };
  let sign = 1;
  while (i < tokens.length) {
    const { value, unit } = term();
    if (unit === "%") w += (sign * value) / 100;
    else if (unit === "em") px += sign * value * emPx;
    else if (unit === "px" || value === 0) px += sign * value;
    else throw new Error(`unitless ${value} in ${x}`);
    if (i >= tokens.length) break;
    const op = tokens[i++];
    if (op !== "+" && op !== "-") throw new Error(`unsupported calc ${x}`);
    sign = op === "+" ? 1 : -1;
  }
  return { px, w };
}

// ── C5: transform lists, as CSS Transforms 2 interpolates them ──
// A function: translate (px), scale, rotate and skewX (degrees), or a whole matrix.
export type Fn = { kind: "translate" | "scale" | "rotate" | "skewX" | "matrix"; v: number[] };
export type Affine = [number, number, number, number, number, number];
const ID: Affine = [1, 0, 0, 1, 0, 0];
const mul = (m: Affine, n: Affine): Affine => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const rad = (deg: number) => (deg * Math.PI) / 180;
export function matrixOf(f: Fn): Affine {
  switch (f.kind) {
    case "translate": return [1, 0, 0, 1, f.v[0]!, f.v[1]!];
    case "scale": return [f.v[0]!, 0, 0, f.v[1]!, 0, 0];
    case "rotate": return [Math.cos(rad(f.v[0]!)), Math.sin(rad(f.v[0]!)), -Math.sin(rad(f.v[0]!)), Math.cos(rad(f.v[0]!)), 0, 0];
    case "skewX": return [1, 0, Math.tan(rad(f.v[0]!)), 1, 0, 0];
    case "matrix": return f.v.slice(0, 6) as Affine;
  }
}
const product = (list: Fn[], from = 0) => list.slice(from).reduce((m, f) => mul(m, matrixOf(f)), ID);
const identityOf = (f: Fn): Fn => ({ kind: f.kind, v: f.kind === "scale" ? [1, 1] : f.kind === "matrix" ? [...ID] : [0, 0] });
// Chrome's 2D decomposition (translate, rotate, an xy shear, scale) and its recomposition.
function decompose(m: Affine) {
  let [m11, m12, m21, m22] = m;
  const det = m11 * m22 - m12 * m21;
  if (det === 0) return null;
  let sx = 1, sy = 1;
  if (det < 0) { if (m11 < m22) sx = -1; else sy = -1; }
  sx *= Math.sqrt(m11 * m11 + m12 * m12);
  m11 /= sx; m12 /= sx;
  const shear = m11 * m21 + m12 * m22;
  m21 -= m11 * shear; m22 -= m12 * shear;
  sy *= Math.sqrt(m21 * m21 + m22 * m22);
  return { tx: m[4], ty: m[5], sx, sy, skew: shear / sy, angle: Math.atan2(m12, m11) };
}
function blendMatrices(a: Affine, b: Affine, t: number): Affine {
  const x = decompose(a), y = decompose(b);
  if (!x || !y) return t < 0.5 ? a : b;
  if (Math.abs(x.angle - y.angle) > Math.PI) { if (x.angle > y.angle) x.angle -= 2 * Math.PI; else y.angle -= 2 * Math.PI; }
  const l = (p: number, q: number) => p + (q - p) * t;
  let m: Affine = [1, 0, 0, 1, l(x.tx, y.tx), l(x.ty, y.ty)];
  const angle = l(x.angle, y.angle), skew = l(x.skew, y.skew);
  m = mul(m, [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0]);
  if (skew) m = mul(m, [1, 0, skew, 1, 0, 0]);
  return mul(m, [l(x.sx, y.sx), 0, 0, l(x.sy, y.sy), 0, 0]);
}
export function blendLists(a: Fn[], b: Fn[], t: number): Affine {
  a = [...a]; b = [...b];
  while (a.length < b.length) a.push(identityOf(b[a.length]!));
  while (b.length < a.length) b.push(identityOf(a[b.length]!));
  let m = ID;
  for (let i = 0; i < a.length; i++) {
    if (a[i]!.kind !== b[i]!.kind || a[i]!.kind === "matrix") return mul(m, blendMatrices(product(a, i), product(b, i), t));
    m = mul(m, matrixOf({ kind: a[i]!.kind, v: a[i]!.v.map((x, k) => x + ((b[i]!.v[k] ?? 0) - x) * t) }));
  }
  return m;
}
/** A transform as a function list, or null when it isn't a 2D one this models (perspective, rotateX/Y, % lengths). */
export function parseFns(v: string): Fn[] | null {
  let s = v.trim();
  const out: Fn[] = [];
  if (s === "none" || s === "") return out;
  const len = (x: string) => {
    const l = x.trim().match(/^(-?[\d.e+-]+)(px|em)?$/);
    const r = l ? { px: length(l[1]!, l[2]), w: 0 } : calcLength(x, v);
    if (r.w) throw unmodelled;
    return r.px;
  };
  const deg = (x: string) => {
    const d = x.trim().match(/^(-?[\d.e+-]+)deg$/);
    if (!d) throw new Error(`unsupported angle ${x} in ${v}`);
    return Number(d[1]);
  };
  try {
    return walk();
  } catch (e) {
    if (e === unmodelled) return null;
    throw e;
  }
  function walk() {
  while (s) {
    const f = s.match(/^([a-zA-Z]+)\(((?:[^()]|\([^()]*\))*)\)\s*/);
    if (!f) throw new Error(`unsupported transform ${v}`);
    const [name, arg] = [f[1]!, f[2]!];
    const parts = arg.split(/,(?![^(]*\))/);
    switch (name) {
      case "translate": out.push({ kind: "translate", v: [len(parts[0]!), parts[1] === undefined ? 0 : len(parts[1])] }); break;
      case "translateX": out.push({ kind: "translate", v: [len(arg), 0] }); break;
      case "translateY": out.push({ kind: "translate", v: [0, len(arg)] }); break;
      case "scale": out.push({ kind: "scale", v: [Number(parts[0]), Number(parts[1] ?? parts[0])] }); break;
      case "rotate": out.push({ kind: "rotate", v: [deg(arg), 0] }); break;
      case "skewX": out.push({ kind: "skewX", v: [deg(arg), 0] }); break;
      case "matrix": out.push({ kind: "matrix", v: parts.map(Number) }); break;
      default: return null;
    }
    s = s.slice(f[0].length);
  }
  return out;
  }
}
const unmodelled = new Error("unmodelled transform");
/** Whether a list needs the matrix model: it turns, skews, or scales unevenly. */
export const fancy = (fns: Fn[] | null) =>
  !!fns && fns.some((f) => f.kind === "rotate" || f.kind === "skewX" || f.kind === "matrix" || (f.kind === "scale" && f.v[0] !== f.v[1]));

/**
 * The text-shadows torph writes: `none`; neon's glow "0 0 Aem c, 0 0 Bem c" (A, its inner blur, in
 * px; alpha 1); glitch's split "Xem 0 a, -Xem 0 b" (X in px).
 */
export function parseShadow(v: string): [number, number, number] {
  const s = v.trim();
  if (s === "none" || s === "") return [0, 0, 0];
  const parts = s.split(/,(?![^(]*\))/).map((x) => x.trim().split(/\s+/));
  const len = (x: string) => {
    const l = x.match(/^(-?[\d.e+-]+)(px|em)?$/);
    if (!l) throw new Error(`unsupported shadow ${v}`);
    return length(l[1]!, l[2]);
  };
  const first = parts[0]!;
  const [x, y] = [len(first[0]!), len(first[1]!)];
  const blur = first.length > 3 ? len(first[2]!) : 0;
  if (x === 0 && y === 0 && blur > 0) return [blur, 1, 0];
  if (y === 0 && blur === 0) return [0, 0, x];
  throw new Error(`unsupported shadow ${v}`);
}

/** A clip-path inset(t r b l) (or none): its top and bottom as shares, and whether it clips the sides (left and right 0). */
export function parseInset(v: string): { top: number; bottom: number; sides: number } {
  const m = v.trim().match(/^inset\(([^)]*)\)$/);
  if (!m) return { top: 0, bottom: 0, sides: 0 };
  const parts = m[1]!.trim().split(/\s+/);
  const [t, r, b, l] = [parts[0], parts[1] ?? parts[0], parts[2] ?? parts[0], parts[3] ?? parts[1] ?? parts[0]];
  const share = (x: string | undefined) => (x!.endsWith("%") ? parseFloat(x!) / 100 : parseFloat(x!) === 0 ? 0 : NaN);
  const sides = share(r) === 0 && share(l) === 0 ? 1 : 0;
  return { top: share(t), bottom: share(b), sides };
}

/** Recorded keyframes in either form, as a list of keyframes. */
export function keyframeList(recorded: unknown): Record<string, unknown>[] {
  if (Array.isArray(recorded)) return recorded as Record<string, unknown>[];
  const obj = recorded as Record<string, unknown>;
  const lists = Object.entries(obj).filter(([, v]) => Array.isArray(v));
  if (!lists.length) return [obj];
  const n = Math.max(...lists.map(([, v]) => (v as unknown[]).length));
  return Array.from({ length: n }, (_, i) => {
    const k: Record<string, unknown> = {};
    for (const [p, v] of Object.entries(obj)) {
      if (Array.isArray(v)) {
        if (i < v.length) k[p] = v[i];
      } else if (p !== "offset") k[p] = v;
    }
    if (Array.isArray(obj.offset)) k.offset = (obj.offset as number[])[i];
    return k;
  });
}

/** A recorded animation's pose over `under` at `local` ms after it started (transform, scale, opacity). */
export function samplePose(keyframes: unknown, timing: Timing, local: number, under: Pose): Pose {
  const p = progress(timing, local);
  if (p === null) return under;
  const list = keyframeList(keyframes);
  const offsets = computedOffsets(list.map((k) => k.offset as number | undefined));
  const composite = timing.composite === "add" ? "add" : "replace";
  const keys = <V>(prop: string, parse: (v: unknown) => V): PropertyKey<V>[] =>
    list.map((k, i) => ({ offset: offsets[i]!, value: prop in k ? parse(k[prop]) : undefined, easing: k.easing as string | undefined }));
  const num = (v: unknown) => Number(v);
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  // Function lists interpolate function by function, a missing one as its identity. C5: a list
  // that turns, skews or scales unevenly (or its partner in an interval) goes by CSS Transforms 2's
  // list interpolation instead (blendLists), into a matrix.
  type TV = { t: Transform; fns: Fn[] | null; lin: [number, number, number, number] };
  const plain = (t: Transform): TV => ({ t, fns: null, lin: [1, 0, 0, 1] });
  const listOf = (x: TV): Fn[] => {
    if (x.fns) return x.fns;
    if (x.t[3] || x.t[4] || x.t[5] || x.t[6]) throw new Error("transform list beside a 3D or % one");
    const l: Fn[] = [];
    if (x.t[0] || x.t[1]) l.push({ kind: "translate", v: [x.t[0], x.t[1]] });
    const [a, b, c, d] = x.lin;
    if (a !== 1 || b || c || d !== 1) l.push({ kind: "matrix", v: [a, b, c, d, 0, 0] });
    if (x.t[2] !== 1) l.push({ kind: "scale", v: [x.t[2], x.t[2]] });
    return l;
  };
  const isFancy = (x: TV) => fancy(x.fns) || x.lin[0] !== 1 || !!x.lin[1] || !!x.lin[2] || x.lin[3] !== 1;
  const fromAffine = (m: Affine): TV => ({ t: [m[4], m[5], 1, 0, 0, 0, 0], fns: null, lin: [m[0], m[1], m[2], m[3]] });
  const tv = sampleProperty<TV>(
    keys("transform", (v) => {
      const fns = parseFns(String(v));
      if (fancy(fns)) return { ...fromAffine(product(fns!)), fns };
      return { t: parseTransform(String(v)), fns: null, lin: [1, 0, 0, 1] };
    }),
    p,
    { t: [under.tx, under.ty, under.ts, under.txw, under.rx, under.ry, under.persp], fns: null, lin: under.lin },
    composite,
    (a, b, t) => {
      if (isFancy(a) || isFancy(b)) return fromAffine(blendLists(listOf(a), listOf(b), t));
      return plain([lerp(a.t[0], b.t[0], t), lerp(a.t[1], b.t[1], t), lerp(a.t[2], b.t[2], t), lerp(a.t[3], b.t[3], t), lerp(a.t[4], b.t[4], t), lerp(a.t[5], b.t[5], t), a.t[6] && b.t[6] ? lerp(a.t[6], b.t[6], t) : a.t[6] || b.t[6]]);
    },
    (uu, vv) => {
      if (isFancy(uu) || isFancy(vv)) throw new Error("additive transform list");
      const u = uu.t, v = vv.t;
      return plain([u[0] + u[2] * v[0], u[1] + u[2] * v[1], u[2] * v[2], u[3] + v[3], u[4] + v[4], u[5] + v[5], v[6] || u[6]]);
    },
  );
  // C8: text-shadow as [glow px, glow alpha, split px]; `none` pads to transparent shadows.
  const shadow = sampleProperty<[number, number, number]>(
    keys("textShadow", (v) => parseShadow(String(v))),
    p,
    [under.glow, under.glowA, under.split],
    composite,
    (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)],
    (u, v) => [u[0] + v[0], u[1] + v[1], u[2] + v[2]],
  );
  // clip-path inset's top and bottom, interpolated; its sides (inset 0 left and right) discrete.
  const band = sampleProperty<[number, number]>(
    keys("clipPath", (v) => { const c = parseInset(String(v)); return [c.top, c.bottom]; }),
    p,
    [under.clipT, under.clipB],
    "replace",
    (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)],
    (_u, v) => v,
  );
  const [tx, ty, ts, txw, rx, ry, persp] = tv.t;
  const blurOf = (v: unknown) => {
    const s = String(v).trim();
    if (s === "none" || s === "") return 0;
    const b = s.match(/^blur\((-?[\d.e+-]+)(px|em)\)$/);
    if (!b) throw new Error(`unsupported filter ${s}`);
    return length(b[1]!, b[2]);
  };
  // Discrete: the origin and the sideways clip hold from the keyframe in effect.
  const discrete = <V>(prop: string, parse: (v: unknown) => V, under: V) =>
    sampleProperty<V>(keys(prop, parse), p, under, "replace", (a, b, t) => (t < 0.5 ? a : b), (_u, v) => v);
  return {
    tx,
    ty,
    ts,
    txw,
    rx,
    ry,
    persp,
    origin: discrete("transformOrigin", (v) => String(v), under.origin),
    lin: tv.lin,
    blur: sampleProperty(keys("filter", blurOf), p, under.blur, composite, lerp, (u, v) => u + v),
    sides: discrete("clipPath", (v) => parseInset(String(v)).sides, under.sides),
    glow: shadow[0],
    glowA: shadow[1],
    split: shadow[2],
    clipT: band[0],
    clipB: band[1],
    scale: sampleProperty(keys("scale", num), p, under.scale, composite, lerp, (u, v) => u * v),
    opacity: sampleProperty(keys("opacity", num), p, under.opacity, composite, lerp, (u, v) => u + v),
    // typewriter's caret: its box-shadow, none (0) to the 0.06em bar (1), interpolated.
    caret: sampleProperty(keys("boxShadow", (v) => (String(v).trim() === "none" ? 0 : 1)), p, under.caret, composite, lerp, (u, v) => u + v),
  };
}
