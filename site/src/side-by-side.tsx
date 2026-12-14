// One morph recorded on web, iOS and Android, played on one clock (public/frames).
import React from "react";
import { Player, useFrames } from "./frames";
import type { FrameCase } from "./frames";
import styles from "./testbench/styles.module.css";

const DEFAULTS = "default (no plugin)";

export function SideBySide() {
  const manifest = useFrames();
  const [id, setId] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState("");

  if (manifest === undefined) return null;
  if (manifest === null || manifest.cases.length === 0)
    return (
      <p className={styles.empty}>
        No recordings yet. <code>bun run frames &lt;capture dir&gt;</code> writes them to <code>public/frames</code>.
      </p>
    );

  const q = filter.trim().toLowerCase();
  // The default morph (no plugin) first, then each plugin.
  const groups = new Map<string, FrameCase[]>([[DEFAULTS, []]]);
  for (const c of manifest.cases) {
    if (q && !c.id.includes(q) && !c.look.includes(q)) continue;
    const key = c.id.includes("classic") ? DEFAULTS : c.look;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  if (groups.get(DEFAULTS)!.length === 0) groups.delete(DEFAULTS);
  const current = manifest.cases.find((c) => c.id === id) ?? manifest.cases[0]!;
  const ios = current.offset.ios ?? 0;
  const android = current.offset.android ?? 0;

  return (
    <div className={styles.layout}>
      <aside className={styles.sidebar}>
        <div className={styles.sidebarHead}>
          <span className={styles.count}>{manifest.cases.length} recordings</span>
          <span className={styles.version}>web · iOS · Android</span>
        </div>
        <input
          className={styles.search}
          type="search"
          aria-label="Filter recordings"
          placeholder="Filter…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <nav className={styles.list}>
          {[...groups].map(([look, list]) => (
            <React.Fragment key={look}>
              <span className={styles.lookHead}>{look}</span>
              {list.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`${styles.listItem} ${c === current ? styles.listItemActive : ""}`}
                  aria-current={c === current}
                  onClick={() => setId(c.id)}
                >
                  <span className={styles.listLabel}>{c.id}</span>
                </button>
              ))}
            </React.Fragment>
          ))}
          {groups.size === 0 && <p className={styles.empty}>No recordings match “{filter}”.</p>}
        </nav>
      </aside>

      <main className={styles.main}>
        <div className={styles.detail}>
          <header className={styles.detailHeader}>
            <h2 className={styles.detailTitle}>{current.id}</h2>
            <div className={styles.tags}>
              <span className={styles.tag}>{current.look}</span>
            </div>
          </header>
          <p className={styles.script}>
            “{current.from}” {current.changes.map((ch) => `→ “${ch.to}” at ${ch.t}ms `).join("")}
          </p>
          <Player key={current.id} c={current} />
          <p className={styles.assertion}>
            Largest offset from web: iOS {ios.toFixed(1)}pt, Android {android.toFixed(1)}pt.
          </p>
        </div>
        <p className={styles.hint}>
          <kbd>Space</kbd> play · <kbd>←</kbd> <kbd>→</kbd> step · recordings live in <code>site/public/frames</code>
        </p>
      </main>
    </div>
  );
}
