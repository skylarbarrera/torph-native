#!/usr/bin/env bun
// Visual comparison: what Torph draws on the web against what the native renderers draw,
// frame by frame at the same times, on a real emulator or simulator. See README.md.
//
//   bun tools/motion-compare/visual.ts --torph <checkout> --android emulator-5590 [--ios <sim udid>]
//
// The example app finds this harness at localhost:8098 on launch and opens its Lab screen,
// which holds each morph at each time (TextMorph seek) and posts back the screen (snapshot).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { chromium } from "playwright-core";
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
  console.error("usage: bun tools/motion-compare/visual.ts --torph <checkout> [--android <serial>] [--ios <udid>] [--case text] [--out dir]");
  process.exit(2);
}
const androidSerial = flag("android");
const iosSim = flag("ios");
const only = flag("case");
const out = resolve(flag("out", join(repo, "tools/motion-compare/out/visual")) as string);
const chrome = flag("chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome") as string;
const PORT = 8098;
const APP = "torphnative.example";
const ANDROID_HOME = process.env.ANDROID_HOME ?? join(process.env.HOME!, "Library/Android/sdk");
const adb = join(ANDROID_HOME, "platform-tools/adb");

// ── Cases ──
type Preset = "classic" | "blur" | "slot" | "wave" | "mask" | "trend" | "odometer";
type Case = {
  id: string;
  a: string;
  b: string;
  preset: Preset;
  times: number[];
  font: { family: string; size: number; weight?: number; lineHeight?: number };
  padding: number;
};
const steps = (to: number, every: number) => Array.from({ length: Math.floor(to / every) + 1 }, (_, i) => i * every);
const SN = (size: number, weight = 500) => ({ family: "SN Pro", size, weight });
const INTER = (size: number, weight = 400) => ({ family: "Inter", size, weight });
// Each one a look the site uses, in the font the site sets it in.
const CASES: Case[] = [
  { id: "copy-blur", a: "Copy", b: "Copied", preset: "blur", times: steps(1200, 60), font: SN(16), padding: 24 },
  { id: "copied-blur", a: "Copied", b: "Copy", preset: "blur", times: steps(1200, 60), font: SN(16), padding: 24 },
  { id: "action-classic", a: "Processing Transaction", b: "Transaction Safe", preset: "classic", times: steps(600, 40), font: SN(16), padding: 24 },
  { id: "amount-classic", a: "$1,234.56", b: "$12,345.67", preset: "classic", times: steps(600, 40), font: SN(36, 600), padding: 40 },
  { id: "greeting-classic", a: "Hello", b: "Bonjour", preset: "classic", times: steps(600, 40), font: SN(16), padding: 24 },
  { id: "rtl-classic", a: "שלום עולם", b: "שלום חברים", preset: "classic", times: steps(600, 40), font: INTER(20), padding: 32 },
  { id: "words-slot", a: "hello world", b: "world hello", preset: "slot", times: steps(600, 40), font: INTER(20), padding: 24 },
  { id: "copy-wave", a: "Copy Address", b: "Address Copied", preset: "wave", times: steps(1500, 75), font: SN(20, 600), padding: 32 },
  // The rewrite card's tone and a headline: words in from below their line, out above it.
  { id: "tone-mask", a: "Direct", b: "Friendly", preset: "mask", times: steps(720, 40), font: SN(16), padding: 24 },
  // The delta badge: the changed digits flash green (rising), then fade back over 2.5 durations.
  { id: "delta-trend", a: "+2.4%", b: "+11.2%", preset: "trend", times: steps(1000, 100), font: SN(20, 600), padding: 24 },
  // Wheels turning through the digits between, up and down; a place gained.
  { id: "earned-odometer", a: "$1,204.42", b: "$1,207.95", preset: "odometer", times: steps(600, 40), font: SN(36, 600), padding: 40 },
  { id: "down-odometer", a: "$1,207.95", b: "$1,203.18", preset: "odometer", times: steps(600, 40), font: SN(36, 600), padding: 40 },
  { id: "grow-odometer", a: "$987", b: "$1,002", preset: "odometer", times: steps(600, 40), font: SN(36, 600), padding: 40 },
  { id: "headline-mask", a: "Ship text that moves", b: "Ship words that land", preset: "mask", times: steps(720, 40), font: INTER(20), padding: 32 },
  // At rest only: does each weight draw the same face? (b = a, so nothing moves.)
  // A run the change leaves alone moves as one box, and counts as one in the letters' stagger.
  { id: "runs-blur", a: "the quick brown fox", b: "the slow brown fox", preset: "blur", times: steps(1200, 60), font: SN(16), padding: 24 },
  { id: "rtl-rest", a: "שלום עולם", b: "שלום עולם", preset: "classic", times: [0], font: INTER(20), padding: 32 },
  ...[400, 500, 600].map((w): Case => ({ id: `weight-${w}`, a: "Copied", b: "Copied", preset: "classic", times: [0], font: SN(16, w), padding: 24 })),
].filter((c) => !only || c.id.includes(only));

// ── Fonts: the files the app ships, so both sides draw the same outlines ──
const fontDir = join(repo, "apps/react-native-example/android/app/src/main/res/font");
const FACES: { family: string; weight: number; file: string }[] = [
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

// ── Frames on disk: out/frames/<platform>/<case>/<t>.png ──
rmSync(join(out, "frames"), { recursive: true, force: true });
const framePath = (platform: string, id: string, t: number) => join(out, "frames", platform, id, `${t}.png`);
const save = (platform: string, id: string, t: number, png: Buffer) => {
  mkdirSync(dirname(framePath(platform, id, t)), { recursive: true });
  writeFileSync(framePath(platform, id, t), png);
};

// ── The harness server the app talks to ──
const scales = new Map<string, number>();
const done = new Map<string, () => void>();
const finished = (platform: string) => new Promise<void>((r) => done.set(platform, r));
const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/ping") return new Response("ok");
    if (url.pathname === "/cases") return Response.json(CASES);
    const body = req.method === "POST" ? ((await req.json()) as Record<string, any>) : {};
    if (url.pathname === "/hello") {
      scales.set(body.platform, body.scale);
      console.log(`${body.platform}: connected, scale ${body.scale}`);
    } else if (url.pathname === "/frame") {
      save(body.platform, body.id, body.t, Buffer.from(body.png, "base64"));
    } else if (url.pathname === "/done") {
      console.log(`${body.platform}: done`);
      done.get(body.platform)?.();
    } else if (url.pathname === "/error") {
      console.error(`${body.platform}: ${body.error}`);
      done.get(body.platform)?.();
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
const timeout = (platform: string, ms: number) =>
  new Promise<void>((_, reject) => setTimeout(() => reject(new Error(`${platform}: no result in ${ms / 1000}s`)), ms));
if (androidSerial) {
  platforms.push("android");
  waits.push(Promise.race([finished("android"), timeout("android", 300_000)]));
  const a = (...x: string[]) => sh(adb, ["-s", androidSerial, ...x]);
  a("reverse", `tcp:${PORT}`, `tcp:${PORT}`);
  a("shell", "am", "force-stop", APP);
  a("shell", "am", "start", "-n", `${APP}/.MainActivity`);
}
if (iosSim) {
  platforms.push("ios");
  waits.push(Promise.race([finished("ios"), timeout("ios", 300_000)]));
  spawnSync("xcrun", ["simctl", "terminate", iosSim, "torphnative.example"]);
  sh("xcrun", ["simctl", "launch", iosSim, "torphnative.example"]);
}
if (!platforms.length) console.warn("no --android or --ios: web frames only");

// ── Web: Torph itself, at the device's pixel density ──
const work = join(tmpdir(), "torph-motion-compare");
mkdirSync(work, { recursive: true });
const src = join(torph, "packages/torph/src");
writeFileSync(
  join(work, "entry.ts"),
  `import { TextMorph } from ${JSON.stringify(join(src, "index.ts"))};
import { blur } from ${JSON.stringify(join(src, "plugins/blur/index.ts"))};
import { slot } from ${JSON.stringify(join(src, "plugins/slot/index.ts"))};
import { wave } from ${JSON.stringify(join(src, "plugins/wave/index.ts"))};
import { mask } from ${JSON.stringify(join(src, "plugins/mask/index.ts"))};
import { trend } from ${JSON.stringify(join(src, "plugins/trend/index.ts"))};
import { odometer } from ${JSON.stringify(join(src, "plugins/odometer/index.ts"))};
(window as any).__torph = { TextMorph, blur, slot, wave, mask, trend, odometer };
`,
);
const bundled = spawnSync("bun", ["build", join(work, "entry.ts"), "--outfile", join(work, "torph.js"), "--format", "esm", "--target", "browser"], { encoding: "utf8" });
if (bundled.status !== 0) throw new Error(bundled.stderr);

async function captureWeb(scale: number) {
  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  const page = await browser.newPage({ viewport: { width: 600, height: 400 }, deviceScaleFactor: scale });
  await page.setContent(`<!doctype html><style>${fontCss}\nhtml,body{margin:0;background:#fff}</style><body></body>`);
  await page.addScriptTag({ content: readFileSync(join(work, "torph.js"), "utf8"), type: "module" });
  await page.waitForFunction(() => (window as any).__torph);
  await page.evaluate(() => document.fonts.ready);
  page.on("console", (m) => process.env.DEBUG_REST && console.log("page:", m.text()));
  if (process.env.DEBUG_REST) await page.evaluate(() => ((window as any).__debugRest = true));
  for (const c of CASES) {
    // The same flow capture.js uses: the first value arrives from a placeholder and is held at
    // rest (the root's resize finished outright), then the change runs, paused, and is seeked.
    const box = await page.evaluate(async (c) => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => r(0)));
      const tick = () => new Promise((r) => setTimeout(r, 0));
      document.body.replaceChildren();
      const root = document.createElement("span");
      root.style.cssText = `position:absolute;left:${c.padding + 20}px;top:${c.padding + 80}px;white-space:pre;color:#000;font-family:"${c.font.family}";font-size:${c.font.size}px;font-weight:${c.font.weight ?? 400};${c.font.lineHeight ? `line-height:${c.font.lineHeight}px;` : ""}`;
      document.body.append(root);
      const { TextMorph, blur, slot, wave, mask, trend, odometer } = (window as any).__torph;
      const plugins = { classic: undefined, blur: [blur()], slot: [slot()], wave: [wave()], mask: [mask()], trend: [trend()], odometer: [odometer()] }[c.preset as string];
      const morph = new TextMorph({ element: root, ...(plugins ? { plugins } : {}) });
      const end = (x: Animation) => (x.effect as any)?.getComputedTiming().endTime ?? 0;
      morph.update("·");
      for (let i = 0; i < 120 && document.getAnimations().some((a) => a.playState === "running"); i++) await frame();
      // The first value arrives and truly settles: torph's rest is plain text, and the change
      // under test splits it again, exactly as in an app.
      morph.update(c.a);
      await tick();
      for (let i = 0; i < 240 && document.getAnimations().some((a) => a.playState === "running"); i++) await frame();
      for (let i = 0; i < 30; i++) await frame();
      const arrival = document.getAnimations();
      // The crop's origin is fixed on screen, as a native view's frame: read at rest, before the change.
      const rest = root.getBoundingClientRect();
      morph.update(c.b);
      await tick();
      const old = new Set(arrival);
      const anims = document.getAnimations().filter((x) => !old.has(x));
      anims.forEach((x) => x.pause());
      (window as any).__seek = (t: number) => anims.forEach((x) => (x.currentTime = Math.min(t, end(x))));
      if ((window as any).__debugRest) console.log(`rest ${c.id} ${rest.width.toFixed(1)}x${rest.height.toFixed(1)}`);
      return { x: rest.left, y: rest.top, w: rest.width };
    }, c);
    for (const t of c.times) {
      await page.evaluate((t) => (window as any).__seek(t), t);
      webBoxes.set(`${scale}/${c.id}/${t}`, await page.evaluate(() => {
        const r = (document.body.firstElementChild as HTMLElement).getBoundingClientRect();
        return { w: r.width, h: r.height };
      }));
      // The root's own (animated) box, as the native view's: its container eases too.
      const size = webBoxes.get(`${scale}/${c.id}/${t}`)!;
      const png = await page.screenshot({ clip: { x: box.x - c.padding, y: box.y - c.padding, width: size.w + 2 * c.padding, height: size.h + 2 * c.padding } });
      save(`web@${scale}`, c.id, t, png);
    }
  }
  await browser.close();
}

// The container: the web root's own box at each time (the native view's is its snapshot, less padding).
const webBoxes = new Map<string, { w: number; h: number }>();

// ── Measures, per frame: ink (1 - luminance) on white ──
type Measure = { mass: number; cx: number; cy: number; sharp: number };
function ink(img: Image) {
  const a = new Float32Array(img.width * img.height);
  for (let i = 0; i < a.length; i++) a[i] = 1 - (img.data[i * 4]! + img.data[i * 4 + 1]! + img.data[i * 4 + 2]!) / 765;
  return a;
}
function measure(img: Image, scale: number): Measure {
  const v = ink(img);
  const w = img.width, h = img.height;
  let mass = 0, sx = 0, sy = 0, grad = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = v[y * w + x]!;
      mass += k;
      sx += k * x;
      sy += k * y;
      if (x + 1 < w && y + 1 < h) grad += Math.abs(v[y * w + x + 1]! - k) + Math.abs(v[(y + 1) * w + x]! - k);
    }
  // In points: comparable across densities.
  const area = scale * scale;
  return { mass: mass / area, cx: mass ? sx / mass / scale : 0, cy: mass ? sy / mass / scale : 0, sharp: mass ? grad / mass : 0 };
}

// ── Run ──
const started = Date.now();
const deadline = (async () => {
  // Web frames at each density a device reported (or 3 with no device).
  const seen = new Set<number>();
  const until = Date.now() + 60_000;
  while (platforms.some((p) => !scales.has(p)) && Date.now() < until) await Bun.sleep(200);
  for (const s of platforms.length ? platforms.map((p) => scales.get(p) ?? 3) : [3]) {
    if (seen.has(s)) continue;
    seen.add(s);
    await captureWeb(s);
  }
})();
const results = await Promise.allSettled([deadline, ...waits]);
server.stop();
for (const r of results) if (r.status === "rejected") console.error(String(r.reason));
console.log(`captured in ${((Date.now() - started) / 1000).toFixed(1)}s`);

// ── Report ──
type Row = { t: number; frames: Record<string, { file: string; m: Measure; box: { w: number; h: number } } | undefined> };
const columns = [...new Set(platforms.map((p) => `web@${scales.get(p) ?? 3}`)), ...platforms];
if (!platforms.length) columns.push("web@3");
const scaleOf = (col: string) => (col.startsWith("web@") ? Number(col.slice(4)) : scales.get(col) ?? 3);
const report: { c: Case; rows: Row[] }[] = [];
for (const c of CASES) {
  const rows: Row[] = c.times.map((t) => {
    const frames: Row["frames"] = {};
    for (const col of columns) {
      const file = framePath(col, c.id, t);
      if (!existsSync(file)) continue;
      const img = decodePng(readFileSync(file));
      const s = scaleOf(col);
      const box = col.startsWith("web@") ? webBoxes.get(`${s}/${c.id}/${t}`) ?? { w: NaN, h: NaN } : { w: img.width / s - 2 * c.padding, h: img.height / s - 2 * c.padding };
      frames[col] = { file: file.slice(out.length + 1), m: measure(img, s), box };
    }
    return { t, frames };
  });
  report.push({ c, rows });
}
writeFileSync(join(out, "visual.json"), JSON.stringify({ columns, scales: Object.fromEntries(scales), report }, null, 2));

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);
const pct = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(0)}%`;
/**
 * Each platform against its own rest (the last frame): rasterisers differ in weight and
 * place (that static difference is the at-rest parity check's), so what is compared is
 * the motion: how far each frame is from rest, web against native.
 */
function delta(web: Measure | undefined, m: Measure | undefined, webRest: Measure | undefined, rest: Measure | undefined) {
  if (!web || !m || !webRest || !rest) return "";
  const dx = m.cx - rest.cx - (web.cx - webRest.cx), dy = m.cy - rest.cy - (web.cy - webRest.cy);
  const mass = rest.mass > 1 && webRest.mass > 1 ? m.mass / rest.mass - web.mass / webRest.mass : 0;
  const sharp = rest.sharp > 0 && webRest.sharp > 0 ? m.sharp / rest.sharp - web.sharp / webRest.sharp : 0;
  const bad = (cond: boolean) => (cond ? ' class="bad"' : "");
  return `<div class="m"><span${bad(Math.abs(dx) > 0.75)}>x ${dx.toFixed(2)}</span> <span${bad(Math.abs(dy) > 0.75)}>y ${dy.toFixed(2)}</span><br><span${bad(Math.abs(mass) > 0.1)}>ink ${pct(mass)}</span> <span${bad(Math.abs(sharp) > 0.15)}>sharp ${pct(sharp)}</span></div>`;
}
function spark(rows: Row[], key: keyof Measure) {
  const W = 240, H = 44;
  const series = columns.map((col) => rows.map((r) => r.frames[col]?.m[key] ?? NaN));
  const all = series.flat().filter(Number.isFinite);
  if (!all.length) return "";
  const lo = Math.min(...all), hi = Math.max(...all) || 1;
  const colors = ["#111", "#3ddc84", "#0a84ff", "#999"];
  const paths = series.map((s, i) => {
    const d = s
      .map((v, k) => (Number.isFinite(v) ? `${k ? "L" : "M"}${((k / Math.max(1, s.length - 1)) * W).toFixed(1)},${(H - ((v - lo) / (hi - lo || 1)) * (H - 4) - 2).toFixed(1)}` : ""))
      .join("");
    return `<path d="${d}" fill="none" stroke="${colors[i % colors.length]}" stroke-width="1.5"/>`;
  });
  return `<figure><svg width="${W}" height="${H}">${paths.join("")}</svg><figcaption>${key} over time (${columns.join(", ")})</figcaption></figure>`;
}
const body = report
  .map(({ c, rows }) => {
    // Each native column against the web captured at its own density.
    const webFor = (col: string) => (col.startsWith("web@") ? col : columns.includes(`web@${scaleOf(col)}`) ? `web@${scaleOf(col)}` : columns.find((x) => x.startsWith("web@"))!);
    const web = columns.find((x) => x.startsWith("web@"))!;
    const head = columns.map((col) => `<th>${col}</th>`).join("");
    const trs = rows
      .map((r) => {
        const cells = columns
          .map((col) => {
            const f = r.frames[col];
            if (!f) return "<td class=missing>—</td>";
            const s = scaleOf(col);
            const last = rows[rows.length - 1]!.frames;
            const w = webFor(col);
            const wb = r.frames[w]?.box;
            const boxNote = !col.startsWith("web@") && wb ? `<div class="m"><span${Math.abs(f.box.w - wb.w) > 1 ? ' class="bad"' : ""}>box w ${(f.box.w - wb.w).toFixed(1)}</span> h ${(f.box.h - wb.h).toFixed(1)}</div>` : col.startsWith("web@") ? `<div class="m">box ${f.box.w.toFixed(1)}×${f.box.h.toFixed(1)}</div>` : "";
            return `<td><img src="${f.file}" style="zoom:${(2 / s).toFixed(3)}">${col.startsWith("web@") ? "" : delta(r.frames[w]?.m, f.m, last[w]?.m, last[col]?.m)}${boxNote}</td>`;
          })
          .join("");
        return `<tr><th>${r.t}ms</th>${cells}</tr>`;
      })
      .join("");
    const last = rows[rows.length - 1]!.frames;
    const statics = columns
      .filter((col) => !col.startsWith("web@") && last[col] && last[webFor(col)])
      .map((col) => {
        const a = last[col]!.m, w = last[webFor(col)]!.m;
        return `${col} at rest: x ${(a.cx - w.cx).toFixed(2)}pt, y ${(a.cy - w.cy).toFixed(2)}pt, ink ${pct(a.mass / w.mass - 1)}, sharp ${pct(a.sharp / w.sharp - 1)}`;
      })
      .join(" · ");
    return `<section><h2>${esc(c.id)} <small>${c.preset} · ${esc(c.a)} → ${esc(c.b)} · ${esc(c.font.family)} ${c.font.size}/${c.font.weight ?? 400}</small></h2>
<p class="static">${statics}</p><div class="sparks">${spark(rows, "cx")}${spark(rows, "mass")}${spark(rows, "sharp")}</div>
<table><tr><th></th>${head}</tr>${trs}</table></section>`;
  })
  .join("\n");
writeFileSync(
  join(out, "visual.html"),
  `<!doctype html><meta charset="utf-8"><title>Torph visual comparison</title>
<style>body{font:13px -apple-system,sans-serif;margin:24px;color:#211d1d;background:#f4f4f3}section{background:#fff;border-radius:10px;padding:16px;margin:0 0 24px}h2{font-size:15px}small{color:#777;font-weight:400}table{border-collapse:collapse}td,th{padding:4px 10px;vertical-align:top;text-align:left;border-bottom:1px solid #eee}img{display:block;border:1px solid #eee;image-rendering:pixelated}.m{font:11px ui-monospace,monospace;color:#555;margin-top:2px}.bad{color:#b00020;font-weight:600}.sparks{display:flex;gap:24px}figure{margin:0}figcaption{font-size:11px;color:#777}.static{color:#777;font-size:12px}</style>
<h1>Torph web vs native: what's on screen</h1>
<p>Each native frame against the web's at the same time, each measured from its own platform's rest (the last frame), so rasteriser differences in weight and placement drop out: ink centroid offset in points, ink amount (opacity and coverage) and sharpness (edge energy per ink, which blur lowers), as shares of rest. Red: x/y over 0.75pt, ink over 10%, sharpness over 15%. Lines: ${columns.map((c, i) => `${c} = ${["black", "green", "blue", "grey"][i]}`).join(", ")}.</p>
${body}`,
);
console.log(`report: ${join(out, "visual.html")}`);
process.exit(0);
