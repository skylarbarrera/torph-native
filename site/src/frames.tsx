// Recorded frames of one morph on web, iOS and Android (public/frames, written by `bun run frames`),
// played on one clock.
import React from "react";
import styles from "./testbench/styles.module.css";

export type FrameCase = {
  id: string;
  look: string;
  from: string;
  changes: { t: number; to: string }[];
  times: number[];
  w: number;
  h: number;
  offset: { ios: number | null; android: number | null };
};
type Manifest = { pxpt: number; cases: FrameCase[] };

let pending: Promise<Manifest | null> | null = null;
const loadManifest = () =>
  (pending ??= fetch(`${import.meta.env.BASE_URL}frames/manifest.json`)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null));

/** The frame manifest, or `null` once it is known to be missing; `undefined` while loading. */
export function useFrames() {
  const [manifest, setManifest] = React.useState<Manifest | null | undefined>(undefined);
  React.useEffect(() => {
    let live = true;
    loadManifest().then((m) => live && setManifest(m));
    return () => {
      live = false;
    };
  }, []);
  return manifest;
}

/** Recordings of the same morph as a case: every value they pass through is one of the case's values. */
export function framesFor(manifest: Manifest | null | undefined, values: (string | number)[]) {
  if (!manifest) return [];
  const set = new Set(values.map(String));
  return manifest.cases.filter((c) => [c.from, ...c.changes.map((ch) => ch.to)].every((v) => set.has(v)));
}

const COLS = [
  { key: "web", label: "Web" },
  { key: "ios", label: "iOS" },
  { key: "android", label: "Android" },
] as const;
type Key = (typeof COLS)[number]["key"];
const SPEEDS = [1, 0.25, 0.1];
const DEVICE_ONLY = [211, 36, 122];
const WEB_ONLY = [15, 155, 176];

export function Player({ c, compact }: { c: FrameCase; compact?: boolean }) {
  const canvases = React.useRef<Record<Key, HTMLCanvasElement | null>>({ web: null, ios: null, android: null });
  const images = React.useRef<Partial<Record<Key, HTMLImageElement>>>({});
  const [idx, setIdx] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const [speed, setSpeed] = React.useState(0.25);
  const [diff, setDiff] = React.useState(false);
  const [loaded, setLoaded] = React.useState(0);

  React.useEffect(() => {
    for (const { key } of COLS) {
      const im = new Image();
      im.onload = () => setLoaded((n) => n + 1);
      im.src = `${import.meta.env.BASE_URL}frames/${c.id}/${key}.webp`;
      images.current[key] = im;
    }
  }, [c.id]);

  // Draw the current frame of each sprite; with diff on, tint where a device departs from web.
  React.useEffect(() => {
    const ctx = Object.fromEntries(
      COLS.map(({ key }) => [key, canvases.current[key]?.getContext("2d", { willReadFrequently: true })]),
    ) as Record<Key, CanvasRenderingContext2D | null>;
    for (const { key } of COLS) {
      const g = ctx[key],
        im = images.current[key];
      if (!g) continue;
      g.fillStyle = "#fff";
      g.fillRect(0, 0, c.w, c.h);
      if (im?.complete && im.naturalWidth) g.drawImage(im, 0, idx * c.h, c.w, c.h, 0, 0, c.w, c.h);
    }
    if (!diff || !ctx.web || !images.current.web?.naturalWidth) return;
    const W = ctx.web.getImageData(0, 0, c.w, c.h).data;
    for (const key of ["ios", "android"] as const) {
      const g = ctx[key];
      if (!g) continue;
      const img = g.getImageData(0, 0, c.w, c.h),
        D = img.data;
      for (let i = 0; i < D.length; i += 4) {
        const lw = 255 - (W[i]! * 0.299 + W[i + 1]! * 0.587 + W[i + 2]! * 0.114);
        const ld = 255 - (D[i]! * 0.299 + D[i + 1]! * 0.587 + D[i + 2]! * 0.114);
        const d = ld - lw;
        if (Math.abs(d) < 40) {
          D[i] = D[i + 1] = D[i + 2] = 255 - ld * 0.35;
          continue;
        }
        const col = d > 0 ? DEVICE_ONLY : WEB_ONLY,
          a = Math.min(1, Math.abs(d) / 160);
        for (let k = 0; k < 3; k++) D[i + k] = 255 * (1 - a) + col[k]! * a;
      }
      g.putImageData(img, 0, 0);
    }
  }, [c, idx, diff, loaded]);

  // Playback: real time times speed over the scripted clock, with a short hold at the end.
  React.useEffect(() => {
    if (!playing) return;
    let raf = 0,
      last = 0,
      hold = 0,
      clock = c.times[idx]!,
      i = idx;
    const end = c.times[c.times.length - 1]!;
    const tick = (now: number) => {
      const dt = Math.min(100, now - (last || now));
      last = now;
      if (hold > 0) {
        hold -= dt;
        if (hold <= 0) {
          clock = c.times[0]!;
          i = 0;
          setIdx(0);
        }
      } else {
        clock += dt * speed;
        let n = i;
        while (n + 1 < c.times.length && c.times[n + 1]! <= clock) n++;
        if (n !== i) {
          i = n;
          setIdx(n);
        }
        if (clock >= end) hold = 700;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, speed, c]);

  const step = (d: number) => {
    setPlaying(false);
    setIdx((i) => Math.max(0, Math.min(c.times.length - 1, i + d)));
  };
  React.useEffect(() => {
    if (compact) return; // Space belongs to the testbench's Morph there.
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, button")) return;
      if (e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        step(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        step(-1);
      }
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  });

  const span = c.times[c.times.length - 1] || 1;

  return (
    <div className={styles.player}>
      <div className={compact ? `${styles.cols} ${styles.colsCompact}` : styles.cols}>
        {COLS.map(({ key, label }) => (
          <figure key={key} className={styles.frame}>
            <figcaption>{label}</figcaption>
            <canvas
              ref={(el) => {
                canvases.current[key] = el;
              }}
              width={c.w}
              height={c.h}
            />
          </figure>
        ))}
      </div>

      <div className={styles.stageBar}>
        <button type="button" className={styles.primaryBtn} onClick={() => setPlaying((p) => !p)}>
          {playing ? "Pause" : "Play"}
        </button>
        <div className={styles.group}>
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              className={`${styles.btn} ${speed === s ? styles.btnActive : ""}`}
              onClick={() => setSpeed(s)}
            >
              {s}×
            </button>
          ))}
        </div>
        <button type="button" className={`${styles.btn} ${diff ? styles.btnActive : ""}`} onClick={() => setDiff((d) => !d)}>
          Diff
        </button>
        <label className={`${styles.range} ${styles.frameRange}`} title="Time into the recording">
          <input
            type="range"
            min={0}
            max={c.times.length - 1}
            value={idx}
            aria-label="Frame"
            onChange={(e) => {
              setPlaying(false);
              setIdx(+e.target.value);
            }}
          />
          <code>
            {c.times[idx]}ms / {span}ms
          </code>
        </label>
      </div>
      {diff && (
        <p className={styles.legend}>
          <span>
            <i style={{ background: `rgb(${DEVICE_ONLY})` }} />
            only on device
          </span>
          <span>
            <i style={{ background: `rgb(${WEB_ONLY})` }} />
            only on web
          </span>
        </p>
      )}
    </div>
  );
}
