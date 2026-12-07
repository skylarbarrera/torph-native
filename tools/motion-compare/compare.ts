#!/usr/bin/env bun
// Frame-accurate motion comparison: Torph on the web vs the shared C++ engine.
// See README.md. Exit code 1 when any compared pose is out of tolerance.
//
//   capture + compare:  bun tools/motion-compare/compare.ts --torph <checkout>
//   replay (no browser): bun tools/motion-compare/compare.ts --replay [cases dir]
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { chromium } from "playwright-core";

const PINNED = "0450bb445b52b8bf92dcc55d23277c6df8c84a08";
const here = dirname(new URL(import.meta.url).pathname);
const repo = resolve(here, "../..");
const engineDir = join(repo, "packages/torph-native/cpp/engine");

// ── Options ──
const args = process.argv.slice(2);
const flag = (name: string, fallback?: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const out = resolve(flag("out", join(repo, "tools/motion-compare/out")) as string);
// Replay: the engine against captures already on disk; no browser, no checkout.
const replay = args.includes("--replay") ? resolve(args[args.indexOf("--replay") + 1]?.startsWith("--") === false ? args[args.indexOf("--replay") + 1]! : join(out, "cases")) : null;
const torph = replay ? "" : resolve(flag("torph") ?? args.find((a) => !a.startsWith("--")) ?? "");
if (!replay && !existsSync(join(torph, "packages/torph/src/index.ts"))) {
  console.error(`usage: bun tools/motion-compare/compare.ts --torph <torph checkout> [--preset classic,slot,blur,wave] [--case text] [--out dir]
       bun tools/motion-compare/compare.ts --replay [cases dir] [--preset ...] [--case text]`);
  process.exit(2);
}
// Mask's variants are the engine's preset names with their options, as the native view takes them.
const presets = (flag("preset", "classic,slot,blur,wave,mask,mask?cascade=line,mask?letters=true,mask?from=auto,trend,mask|trend") as string).split(",");
const only = flag("case");
const chrome = flag("chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome") as string;
const font = flag("font", "16px -apple-system, Helvetica, Arial, sans-serif") as string;
// Tolerances: positions and widths in px, opacity in [0, 1], blur radius in px.
const TOL = { pos: Number(flag("tol-px", "0.1")), opacity: Number(flag("tol-opacity", "0.02")), blur: Number(flag("tol-blur", "0.15")), clip: Number(flag("tol-clip", "0.02")) };

// ── Upstream ──
const head = replay ? "replay" : spawnSync("git", ["-C", torph, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();
if (!replay && head !== PINNED) console.warn(`warning: torph checkout is ${head || "unknown"}, the engine is pinned to ${PINNED}`);

// ── Engine driver: built from the engine's own CMake ──
// Outside the package, so its CMake files never ship or reach the library's type check.
const build = join(here, "out/engine-build");
const driver = join(build, "torph_compare_driver");
function buildDriver() {
  const run = (cmd: string, argv: string[]) => {
    const r = spawnSync(cmd, argv, { stdio: "inherit" });
    if (r.status !== 0) throw new Error(`${cmd} ${argv.join(" ")} failed`);
  };
  run("cmake", ["-S", engineDir, "-B", build, "-DTORPH_ENGINE_TESTS=ON", "-DCMAKE_BUILD_TYPE=Release"]);
  run("cmake", ["--build", build, "--target", "torph_compare_driver", "-j", "4"]);
}
buildDriver();

// ── Torph, bundled for the browser from the checkout ──
const work = join(tmpdir(), "torph-motion-compare");
mkdirSync(work, { recursive: true });
const src = join(torph, "packages/torph/src");
if (!replay) writeFileSync(
  join(work, "entry.ts"),
  `import { TextMorph } from ${JSON.stringify(join(src, "index.ts"))};
import { blur } from ${JSON.stringify(join(src, "plugins/blur/index.ts"))};
import { slot } from ${JSON.stringify(join(src, "plugins/slot/index.ts"))};
import { wave } from ${JSON.stringify(join(src, "plugins/wave/index.ts"))};
import { mask } from ${JSON.stringify(join(src, "plugins/mask/index.ts"))};
import { trend } from ${JSON.stringify(join(src, "plugins/trend/index.ts"))};
(window as any).__torph = { TextMorph, blur, slot, wave, mask, trend };
`,
);
if (!replay) {
  const bundled = spawnSync("bun", ["build", join(work, "entry.ts"), "--outfile", join(work, "torph.js"), "--format", "esm", "--target", "browser"], { encoding: "utf8" });
  if (bundled.status !== 0) throw new Error(bundled.stderr);
}

// ── Cases: upstream's own corpus, as consecutive pairs of values ──
type Pair = { label: string; a: string; b: string };
const corpus = replay
  ? []
  : [
      ...(await import(join(torph, "packages/test-cases/src/cases.ts"))).CASES,
      ...(await import(join(torph, "packages/test-cases/src/number-cases.ts"))).NUMBER_CASES,
    ];
const pairs: Pair[] = [];
for (const c of corpus as { label: string; values: (string | number)[] }[]) {
  const values = c.values.map(String);
  for (let i = 1; i < values.length; i++) {
    const [a, b] = [values[i - 1]!, values[i]!];
    if (!a || !b || a === b) continue;
    if (only && !c.label.toLowerCase().includes(only.toLowerCase())) continue;
    pairs.push({ label: `${c.label} #${i}`, a, b });
  }
}

// ── UTF-16 hex, as the driver reads it ──
const hex = (s: string) => (s ? Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, "0")).join("") : "-");
const unhex = (h: string) => (h === "-" ? "" : String.fromCharCode(...(h.match(/.{4}/g) ?? []).map((x) => parseInt(x, 16))));

type Item = { id: string; br?: boolean; masked?: boolean; text?: string; exiting?: boolean; clipTop?: number; clipBottom?: number; x: number; y: number; w: number; h: number; cx: number; cy: number; opacity: number; blur: number };
type Web = { before: Item[]; letterBoxes: number[][]; after: Item[]; frames: { t: number; items: Item[] }[]; fontSize: number; lineHeight: number; slotTop: number; slotBottom: number; rtl: boolean };
type Pose = { id: string; phase: number; cx: number; cy: number; w: number; opacity: number; scale: number; blur: number; rotate: number; clipTop: number; clipBottom: number };

function driverInput(preset: string, p: Pair, web: Web, seg: Map<string, string[]>, currency: string, shaped: string, times: number[]) {
  const box = (i: Item) => `${i.x} ${i.y} ${i.w} ${i.h}`;
  const segs = [...seg].map(([k, pieces]) => {
    const [text, byWord] = JSON.parse(k) as [string, boolean];
    return `${hex(text)} ${byWord ? 1 : 0} ${pieces.length} ${pieces.map(hex).join(" ")}`;
  });
  const input = [
    `preset ${preset}`,
    `font ${web.fontSize} ${web.lineHeight} ${web.slotTop} ${web.slotBottom}`,
    `rtl ${web.rtl ? 1 : 0}`,
    `decimal ${hex(".")}`,
    `currency ${hex(currency)}`,
    `shaped ${hex(shaped)}`,
    // The capture's first value arrives from this placeholder (capture.js).
    `from ${hex("\u00B7")}`,
    `seg ${segs.length} ${segs.join(" ")}`,
    `a ${hex(p.a)} ${web.before.length} ${web.before.map(box).join(" ")}`,
    `letters ${web.letterBoxes.length} ${web.letterBoxes.map((u) => u.join(" ")).join(" ")}`,
    `b ${hex(p.b)} ${web.after.length} ${web.after.map(box).join(" ")}`,
    `times ${times.length} ${times.join(" ")}`,
    "end",
  ].join("\n");
  return input;
}
function runDriver(input: string) {
  const r = spawnSync(driver, [], { input, encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout.split("\n").filter(Boolean);
}

// Every case is kept: its driver input (replays the engine alone) and its capture.
//   tools/motion-compare/out/engine-build/torph_compare_driver < out/cases/<case>.in
type Saved = { preset: string; label: string; a: string; b: string; web: Web };
const casesDir = replay ?? join(out, "cases");
mkdirSync(casesDir, { recursive: true });
const slug = (preset: string, label: string) => `${preset.replace(/[^a-z0-9-]+/g, "_")}--${label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

type Worst = { metric: string; error: number; t: number; segment: string };
type Result = { preset: string; label: string; a: string; b: string; status: "pass" | "fail" | "skip"; note?: string; compared: number; worst: Worst[]; series: { t: number; web: Item[]; engine: Pose[] }[] };
const LIMITS: Record<string, number> = { x: TOL.pos, y: TOL.pos, width: TOL.pos, opacity: TOL.opacity, blur: TOL.blur, clip: TOL.clip };

/** One case: the engine's poses against the web's, frame by frame. */
function judge(preset: string, p: Pair, web: Web, lines: string[]): Result {
  const base = { preset, label: p.label, a: p.a, b: p.b };
  const mismatch = lines.find((l) => l.startsWith("mismatch") || l.startsWith("missing"));
  if (mismatch) return { ...base, status: "skip", note: mismatch, compared: 0, worst: [], series: [] };
  // IDs: web and engine segments correspond in order (matching is proven equal);
  // a split word's letters are "<word id>:<n>" on both sides.
  const ida = lines.find((l) => l.startsWith("ida "))!.split(" ").slice(2).map(unhex);
  const idb = lines.find((l) => l.startsWith("idb "))!.split(" ").slice(2).map(unhex);
  const toEngine = new Map<string, string>();
  web.before.forEach((it, i) => it.id && toEngine.set(it.id, ida[i]!));
  web.after.forEach((it, i) => it.id && toEngine.set(it.id, idb[i]!));
  const mapId = (id: string) => {
    if (toEngine.has(id)) return toEngine.get(id)!;
    const m = /^(.*):(\d+)$/.exec(id);
    if (m && toEngine.has(m[1]!)) return `${toEngine.get(m[1]!)}:${m[2]}`;
    return undefined;
  };
  const worst = new Map<string, Worst>();
  const note = (metric: string, error: number, t: number, segment: string) => {
    const w = worst.get(metric);
    if (!w || error > w.error) worst.set(metric, { metric, error, t, segment });
  };
  let compared = 0;
  const series: Result["series"] = [];
  const unmatched = new Set<string>();
  for (const line of lines.filter((l) => l.startsWith("frame "))) {
    const parts = line.split(" ");
    const t = Number(parts[1]);
    const n = Number(parts[2]);
    const engine: Pose[] = [];
    for (let k = 0; k < n; k++) {
      const o = 3 + k * 11;
      engine.push({ id: unhex(parts[o]!), phase: Number(parts[o + 1]), cx: Number(parts[o + 2]), cy: Number(parts[o + 3]), w: Number(parts[o + 4]), opacity: Number(parts[o + 5]), scale: Number(parts[o + 6]), blur: Number(parts[o + 7]), rotate: Number(parts[o + 8]), clipTop: Number(parts[o + 9]), clipBottom: Number(parts[o + 10]) });
    }
    // A box wholly outside its slot's clip is out of sight on the web: nothing to compare.
    const webItems = web.frames.find((f) => f.t === t)!.items.filter((i) => !i.br && i.w > 0 && !i.masked);
    const byId = new Map(engine.map((e) => [e.id, e]));
    for (const wi of webItems) {
      // A box joined on both sides (a run, a ligature) has the same ID on both: torph's construction.
      const id = mapId(wi.id) ?? (byId.has(wi.id) ? wi.id : undefined);
      const e = id ? byId.get(id) : undefined;
      // Invisible on both sides (faded out, or clipped away whole): nothing to compare.
      const webClip = (wi.clipTop ?? 0) + (wi.clipBottom ?? 0);
      const webSeen = wi.opacity > TOL.opacity && webClip < 1 - TOL.clip;
      if (!e) {
        if (webSeen) unmatched.add(wi.text ?? wi.id);
        continue;
      }
      if (!webSeen && (e.opacity <= TOL.opacity || e.clipTop + e.clipBottom >= 1 - TOL.clip)) continue;
      compared++;
      note("x", Math.abs(wi.cx - e.cx), t, wi.text ?? "");
      note("y", Math.abs(wi.cy - e.cy), t, wi.text ?? "");
      // A rotated box's bounding width is not its own (wave tilts letters).
      if (Math.abs(e.rotate) < 0.01) note("width", Math.abs(wi.w - e.w), t, wi.text ?? "");
      note("opacity", Math.abs(wi.opacity - e.opacity), t, wi.text ?? "");
      note("blur", Math.abs(wi.blur - e.blur), t, wi.text ?? "");
      note("clip", Math.max(Math.abs((wi.clipTop ?? 0) - e.clipTop), Math.abs((wi.clipBottom ?? 0) - e.clipBottom)), t, wi.text ?? "");
    }
    series.push({ t, web: webItems, engine });
  }
  const list = [...worst.values()];
  const fail = list.some((w) => w.error > LIMITS[w.metric]!) || unmatched.size > 0;
  return {
    ...base, status: fail ? "fail" : "pass", compared,
    note: unmatched.size ? `visible on the web with no engine segment: ${[...unmatched].join(", ")}` : undefined,
    worst: list, series,
  };
}

const results: Result[] = [];
if (replay) {
  // ── Replay: every saved case the filters keep, through the freshly built driver ──
  for (const file of readdirSync(casesDir).filter((f) => f.endsWith(".json")).sort()) {
    const saved = JSON.parse(readFileSync(join(casesDir, file), "utf8")) as Saved;
    if (!presets.includes(saved.preset)) continue;
    if (only && !saved.label.toLowerCase().includes(only.toLowerCase())) continue;
    const input = readFileSync(join(casesDir, file.replace(/\.json$/, ".in")), "utf8");
    results.push(judge(saved.preset, saved, saved.web, runDriver(input)));
  }
} else {
  // ── Capture: Torph in headless Chrome, every animation seeked to each time ──
  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  const page = await browser.newPage({ viewport: { width: 900, height: 400 }, deviceScaleFactor: 1 });
  await page.setContent("<!doctype html><html><body></body></html>");
  await page.addScriptTag({ content: readFileSync(join(work, "torph.js"), "utf8"), type: "module" });
  await page.addScriptTag({ content: readFileSync(join(here, "capture.js"), "utf8") });
  await page.waitForFunction(() => (window as any).__torph && (window as any).__capture);
  for (const preset of presets) {
    // Springs run longer: blur and wave are sampled every 30ms to 1.5s, the rest every 15ms to 480ms.
    // Mask waits out its head start and stagger: every 15ms to 720ms.
    const times =
      preset === "blur" || preset === "wave"
        ? Array.from({ length: 51 }, (_, i) => i * 30)
        : preset.startsWith("mask")
          ? Array.from({ length: 49 }, (_, i) => i * 15)
          : Array.from({ length: 33 }, (_, i) => i * 15);
    for (const p of pairs) {
      const web = (await page.evaluate((o) => (window as any).__capture(o), { a: p.a, b: p.b, preset, times, font })) as Web;
      const currency = (await page.evaluate((t) => (window as any).__currency(t), p.a + p.b)) as string;
      const shaped = (await page.evaluate((t) => (window as any).__shaped(t), p.a + p.b)) as string;
      // The engine asks for any segmentation it needs and was not given; the browser answers.
      const seg = new Map<string, string[]>();
      let input = "";
      let lines: string[] = [];
      for (let round = 0; round < 8; round++) {
        input = driverInput(preset, p, web, seg, currency, shaped, times);
        lines = runDriver(input);
        const missing = lines.filter((l) => l.startsWith("missing "));
        if (!missing.length) break;
        for (const m of missing) {
          const [, h, w] = m.split(" ");
          const text = unhex(h!);
          seg.set(JSON.stringify([text, w === "1"]), (await page.evaluate(([t, bw]) => (window as any).__segment(t, bw), [text, w === "1"] as const)) as string[]);
        }
      }
      writeFileSync(join(casesDir, `${slug(preset, p.label)}.in`), input + "\n");
      writeFileSync(join(casesDir, `${slug(preset, p.label)}.json`), JSON.stringify({ preset, ...p, web } satisfies Saved));
      results.push(judge(preset, p, web, lines));
    }
  }
  await browser.close();
}

// ── Report ──
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "report.json"), JSON.stringify({ pinned: PINNED, torph: head, tolerances: TOL, font, results: results.map(({ series, ...r }) => r) }, null, 2));
writeFileSync(join(out, "series.json"), JSON.stringify(results.map((r) => ({ preset: r.preset, label: r.label, series: r.series }))));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const fmt = (n: number) => (n < 0.005 ? "0" : n.toFixed(2));
const rows = results
  .map((r) => {
    const cell = (m: string) => {
      const w = r.worst.find((x) => x.metric === m);
      return w ? `<td class="${w.error > LIMITS[m]! ? "bad" : ""}" title="t=${w.t}ms ${esc(w.segment)}">${fmt(w.error)}</td>` : "<td>–</td>";
    };
    return `<tr class="${r.status}"><td>${r.preset}</td><td>${esc(r.label)}</td><td><code>${esc(r.a)}</code> → <code>${esc(r.b)}</code></td><td>${r.status}</td><td>${r.compared}</td>${["x", "y", "width", "opacity", "blur", "clip"].map(cell).join("")}<td>${esc(r.note ?? "")}</td></tr>`;
  })
  .join("\n");
const shown = presets.filter((p) => results.some((r) => r.preset === p));
const summary = shown
  .map((p) => {
    const rs = results.filter((r) => r.preset === p);
    return `<li><b>${p}</b>: ${rs.filter((r) => r.status === "pass").length} pass, ${rs.filter((r) => r.status === "fail").length} fail, ${rs.filter((r) => r.status === "skip").length} skipped of ${rs.length}</li>`;
  })
  .join("");
writeFileSync(
  join(out, "report.html"),
  `<!doctype html><meta charset="utf-8"><title>Motion comparison</title>
<style>body{font:13px -apple-system,sans-serif;margin:24px;color:#211d1d}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #e1e1e0;padding:4px 8px;text-align:left;vertical-align:top}th{background:#fafaf9}tr.fail td:nth-child(4){color:#8a1f1f;font-weight:600}tr.skip{color:#999}td.bad{background:#fdeeee;color:#8a1f1f;font-weight:600}code{font-size:12px}</style>
<h1>Torph web vs native engine: motion</h1>
<p>Torph ${esc(head)} (engine pinned ${PINNED}). Font <code>${esc(font)}</code>. Tolerance ±${TOL.pos}px position/width, ±${TOL.opacity} opacity, ±${TOL.blur}px blur, ±${TOL.clip} clip. Cells show the worst error over all frames and segments; hover for when and where.</p>
<ul>${summary}</ul>
<table><tr><th>Preset</th><th>Case</th><th>Change</th><th>Result</th><th>Poses</th><th>x</th><th>y</th><th>width</th><th>opacity</th><th>blur</th><th>clip</th><th>Note</th></tr>${rows}</table>`,
);
const failed = results.filter((r) => r.status !== "pass").length;
if (!results.length) console.log(`no cases${replay ? ` in ${casesDir}` : ""} match`);
for (const p of shown) {
  const rs = results.filter((r) => r.preset === p);
  console.log(`${p}: ${rs.filter((r) => r.status === "pass").length}/${rs.length} pass, ${rs.filter((r) => r.status === "skip").length} skipped`);
}
console.log(`report: ${join(out, "report.html")}`);
process.exit(failed || !results.length ? 1 : 0);
