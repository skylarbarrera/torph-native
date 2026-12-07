// Not on torph.dev: how each case runs in torph-native on iOS and Android. Results are read from
// data/native-results.json and recordings from public/frames, both captured on devices.
import React from "react";
import results from "../../data/native-results.json";
import { Player, framesFor, useFrames } from "../frames";
import styles from "./styles.module.css";

type Row = {
  platform: string;
  case: string;
  verify: { pass: boolean; detail: string } | null;
  geometry: Record<string, boolean>;
};

export const PLATFORMS = [
  { key: "ios", label: "iOS" },
  { key: "android", label: "Android" },
] as const;
type Platform = (typeof PLATFORMS)[number]["key"];

const rows = new Map<string, Row>();
for (const r of results as unknown as Row[]) rows.set(`${r.platform}\u0000${r.case}`, r);
const rowOf = (p: Platform, label: string) => rows.get(`${p}\u0000${label}`);

type Status = "pass" | "fail" | "idle";
function statusOf(p: Platform, label: string): Status {
  const r = rowOf(p, label);
  if (!r) return "idle";
  return r.verify?.pass !== false && Object.values(r.geometry).every(Boolean) ? "pass" : "fail";
}

const said = (s: Status) => (s === "idle" ? "not run" : s === "pass" ? "passing" : "failing");

/** Two small marks beside a case in the list: iOS, then Android. */
export function NativeMarks({ label }: { label: string }) {
  return (
    <span className={styles.marks}>
      {PLATFORMS.map((p) => {
        const s = statusOf(p.key, label);
        return (
          <span
            key={p.key}
            className={s === "pass" ? styles.markPass : s === "fail" ? styles.markFail : styles.markIdle}
            title={`${p.label}: ${said(s)}`}
          />
        );
      })}
    </span>
  );
}

export const nativeLabel = (label: string) =>
  PLATFORMS.map((p) => `${p.label} ${said(statusOf(p.key, label))}`).join(", ");

/** "iOS 83/83 · Android 80/83" for the cases shown. */
export function NativeCount({ labels }: { labels: string[] }) {
  return (
    <span className={styles.nativeCount}>
      {PLATFORMS.map((p) => {
        const s = labels.map((l) => statusOf(p.key, l));
        const ran = s.filter((x) => x !== "idle").length;
        const failing = s.filter((x) => x === "fail").length;
        return (
          <span key={p.key}>
            {p.label}{" "}
            {ran === 0 ? (
              "not run"
            ) : (
              <strong className={failing ? styles.fail : undefined}>
                {ran - failing}/{ran}
              </strong>
            )}
          </span>
        );
      })}
    </span>
  );
}

/** Under the case's own checks: recordings where they exist, and each platform's checks. */
export function NativePanel({ label, values }: { label: string; values: (string | number)[] }) {
  const manifest = useFrames();
  const recordings = framesFor(manifest, values);
  const [at, setAt] = React.useState(0);
  const recording = recordings[Math.min(at, recordings.length - 1)];

  return (
    <div className={styles.checks}>
      <div className={styles.nativeHead}>
        <span className={styles.inspectorLabel}>Native</span>
        {recordings.length > 0 && (
          <div className={styles.group}>
            {recordings.map((r, i) => (
              <button
                key={r.id}
                type="button"
                className={`${styles.btn} ${r === recording ? styles.btnActive : ""}`}
                onClick={() => setAt(i)}
                title={`Recorded with ${r.look}: “${r.from}” ${r.changes.map((c) => `→ “${c.to}”`).join(" ")}`}
              >
                {r.look}
              </button>
            ))}
          </div>
        )}
      </div>

      {recording && <Player key={recording.id} c={recording} compact />}

      {PLATFORMS.map((p) => {
        const r = rowOf(p.key, label);
        const s = statusOf(p.key, label);
        return (
          <div key={p.key} className={styles.checkRow}>
            <span className={s === "idle" ? styles.pending : s === "pass" ? styles.pass : styles.fail}>
              {s === "idle" ? "…" : s === "pass" ? "PASS" : "FAIL"}
            </span>
            <span className={styles.checkName}>{p.label}</span>
            <span className={styles.checkDetail}>
              {!r ? (
                "not run"
              ) : (
                <>
                  {r.verify?.detail}
                  <span className={styles.geometry}>
                    {Object.entries(r.geometry).map(([name, ok]) => (
                      <span key={name} className={ok ? undefined : styles.geometryFail} title={`${name}: ${ok ? "pass" : "fail"}`}>
                        {name}
                      </span>
                    ))}
                  </span>
                </>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
