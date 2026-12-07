#!/usr/bin/env bun
// Upstream's testbench checks, against the native engine: every TestCase.verify and
// NumberCase.verify from torph's packages/test-cases, handed the engine's own segmentText,
// diffSegments and segmentNumber (testbench-driver.cpp) in upstream's shapes.
//
//   bun tools/motion-compare/testbench.ts [--torph ~/src/torph] [--case <text>]
//
// Cases come from the example app's copy (apps/example/src/test-cases) unless --torph names a
// checkout. Prints pass/fail per case; exits 1 on any failure.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";

const here = dirname(new URL(import.meta.url).pathname);
const repo = resolve(here, "../..");
const engineDir = join(repo, "packages/torph-native/cpp/engine");
const build = join(here, "out/engine-build");
const driver = join(build, "torph_testbench_driver");

const args = process.argv.slice(2);
const flag = (n: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : undefined);

type Segment = { id: string; string: string; kind?: string };
type NumberSegment = { id: string; string: string; kind: "digit" | "symbol" };

// ── Build: the engine library (cmake, as legacy.ts), then this driver against it ──
function buildDriver() {
  for (const argv of [
    ["-S", engineDir, "-B", build, "-DTORPH_ENGINE_TESTS=ON", "-DCMAKE_BUILD_TYPE=Release"],
    ["--build", build, "--target", "torph_engine", "-j", "4"],
  ]) {
    const r = spawnSync("cmake", argv, { encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr || r.stdout);
  }
  const r = spawnSync(
    "c++",
    ["-std=c++20", "-O2", "-Wall", "-Wextra", "-Werror", "-I", engineDir, join(here, "testbench-driver.cpp"), join(build, "libtorph_engine.a"), "-o", driver],
    { encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(r.stderr || r.stdout);
}

// ── The adapter: upstream's API, answered by the engine ──
const hex = (s: string) => (s ? Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, "0")).join("") : "-");
const unhex = (h: string) => (h === "-" ? "" : String.fromCharCode(...(h.match(/.{4}/g) ?? []).map((x) => parseInt(x, 16))));
const CURRENCY = /\p{Sc}/u;

/**
 * One engine, as upstream has one module: its ID counter carries from call to call (each call is
 * a driver run resumed at the last one's counter), so a fresh ID never meets one already handed
 * out. IDs come back exactly as the engine minted them: text IDs are the text ("hello",
 * "space-5", "hello:2"), plugin IDs `\0pclassic\0<n>` and bare numbers' `\0n<n>`, upstream's own
 * namespaces; only the counter values differ, and upstream's checks compare IDs, never read them.
 */
export function engineApi(locale = "en") {
  let next = 0;
  // Intl.Segmenter's pieces, as the browser hands them to upstream (and compare.ts to the engine).
  const table = new Map<string, string[]>();
  const words = new Intl.Segmenter(locale, { granularity: "word" });
  const graphemes = new Intl.Segmenter(locale, { granularity: "grapheme" });
  const decimal = new Intl.NumberFormat(locale).formatToParts(1.1).find((p) => p.type === "decimal")?.value ?? ".";
  const segs = (list: readonly { id: string; string: string; kind?: string }[]) =>
    `${list.length} ${list.map((s) => `${hex(s.id)} ${hex(s.string)} ${hex(s.kind ?? "")}`).join(" ")}`;
  const parseSegs = (parts: string[], at: number): [Segment[], number] => {
    const n = Number(parts[at++]);
    const out: Segment[] = [];
    for (let i = 0; i < n; i++) {
      const kind = unhex(parts[at + 2]!);
      out.push({ id: unhex(parts[at]!), string: unhex(parts[at + 1]!), ...(kind ? { kind } : {}) });
      at += 3;
    }
    return [out, at];
  };

  function call(op: string, texts: string[]): { segments: Segment[]; splits: Map<string, Segment[]> } {
    const currency = [...new Set([...texts.join("")].filter((c) => CURRENCY.test(c)))].join("");
    for (let attempt = 0; attempt < 50; attempt++) {
      const seg = [...table].map(([k, pieces]) => `${k} ${pieces.length} ${pieces.map(hex).join(" ")}`);
      const input = [`first ${next}`, `decimal ${hex(decimal)}`, `currency ${hex(currency)}`, `seg ${seg.length} ${seg.join(" ")}`, op, "end"].join("\n");
      const r = spawnSync(driver, [], { input, encoding: "utf8" });
      if (r.status !== 0) throw new Error(`driver: ${r.stderr}`);
      const lines = r.stdout.trim().split("\n");
      const missing = lines.filter((l) => l.startsWith("missing "));
      if (missing.length) {
        for (const m of missing) {
          const [, h, byWord] = m.split(" ");
          const text = unhex(h!);
          const pieces = [...(byWord === "1" ? words : graphemes).segment(text)].map((s) => s.segment);
          table.set(`${hex(text)} ${byWord}`, pieces);
        }
        continue;
      }
      const field = (name: string) => lines.find((l) => l.startsWith(`${name} `))!.split(" ").slice(1);
      const [segments] = parseSegs(field("segments"), 0);
      const sp = field("splits");
      const splits = new Map<string, Segment[]>();
      let at = 1;
      for (let i = 0; i < Number(sp[0]); i++) {
        const id = unhex(sp[at++]!);
        const [list, end] = parseSegs(sp, at);
        splits.set(id, list);
        at = end;
      }
      next = Number(field("next")[0]);
      return { segments, splits };
    }
    throw new Error("driver kept asking for segmentation");
  }

  return {
    segmentText: (value: string, _locale?: unknown): Segment[] => call(`segment ${hex(value)}`, [value]).segments,
    diffSegments: (old: Segment[], value: string, _locale?: unknown) =>
      call(`diff ${hex(value)} ${segs(old)}`, [value, ...old.map((s) => s.string)]),
    segmentNumber: (value: string, prev?: NumberSegment[], cursorIndex?: number, decimalChar = "."): NumberSegment[] =>
      call(`number ${hex(value)} ${segs(prev ?? [])} ${cursorIndex === undefined ? "-" : cursorIndex} ${hex(decimalChar)}`, [value]).segments as NumberSegment[],
  };
}

if (import.meta.main) {
  buildDriver();
  const torph = flag("torph");
  const source = torph ? join(resolve(torph), "packages/test-cases/src/index.ts") : join(repo, "apps/example/src/test-cases/index.ts");
  const { CASES, NUMBER_CASES } = (await import(source)) as typeof import("../../apps/example/src/test-cases");
  const only = flag("case")?.toLowerCase();
  const api = engineApi();
  let passed = 0, total = 0;
  const run = (group: string, list: { label: string; verify: (t: any) => { pass: boolean; detail: string } }[]) => {
    for (const c of list) {
      if (only && !c.label.toLowerCase().includes(only)) continue;
      total++;
      let r: { pass: boolean; detail: string };
      try {
        r = c.verify(api);
      } catch (e) {
        r = { pass: false, detail: `threw: ${(e as Error).message}` };
      }
      if (r.pass) passed++;
      console.log(`${r.pass ? "PASS" : "FAIL"} ${group} ${c.label}: ${r.detail.replace(/\0/g, "\\0")}`);
    }
  };
  run("text", CASES);
  run("number", NUMBER_CASES);
  console.log(`testbench: ${passed}/${total} (cases from ${torph ? `${torph}` : "apps/example/src/test-cases"})`);
  process.exit(passed === total ? 0 : 1);
}
