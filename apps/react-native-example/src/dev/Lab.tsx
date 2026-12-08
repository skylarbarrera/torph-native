// The visual lab: the host harness (tools/motion-compare/oracle.ts) serves cases; this screen
// shows each change, holds it at every requested time and posts back what the screen shows.
import { useEffect, useRef, useState } from 'react';
import { Dimensions, PixelRatio, Platform, StyleSheet, Text, View } from 'react-native';
import { TextMorph, type TextMorphHandle } from 'react-native-torph-native';
import { pluginsOf } from './plugins';

export const LAB_HOST = 'http://localhost:8098';

/** One step of a timestamped script (tools/motion-compare/oracle.ts): a change, or a capture. */
type ScriptStep = { t: number; change: string } | { t: number; sample: true };

type Case = {
  id: string;
  a: string;
  b: string;
  /** The look, as the engine's preset string. */
  preset: string;
  times: number[];
  font: { family: string; size: number; weight?: number; lineHeight?: number };
  /** Around the view, in points, so motion past its box is in the shot. */
  padding: number;
  /** More style for the view (a width, textAlign). */
  style?: Record<string, unknown>;
  /**
   * A script on one virtual clock in place of a/b + times: `a` is shown and settles, then each
   * change lands at its own time and each sample captures box by box (TextMorph capture).
   */
  script?: ScriptStep[];
  /** Styles for the plugins' named ranges ('figure.fraction': …). */
  markStyles?: Record<string, { fontSize?: number; fontFamily?: string; color?: string }>;
};

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Lets a prop change commit, lay out and draw. */
const settle = async () => {
  await frame();
  await frame();
  await wait(60);
};

const platform = Platform.OS;

async function post(path: string, body: unknown) {
  await fetch(LAB_HOST + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}

/** A scripted case on screen: where its view sits, and its own text. */
type Slot = { c: Case; left: number; top: number; text: string };

/**
 * oracle.ts --batch: up to `n` consecutive scripted cases laid out at once, each in its own slot (a
 * column, or two when two fit), its capture rect (view + padding) at least GAP from any other and
 * inside the screen. Widths are bounded from the longest text the case shows.
 */
const GAP = 24;
function layoutBatch(cases: Case[], n: number, width: number, height: number): Slot[] {
  const slots: Slot[] = [];
  let y = 60;
  let column = 0;
  let rowHeight = 0;
  for (const c of cases.slice(0, n)) {
    if (!c.script) break;
    const longest = Math.max(c.a.length, ...c.script.map((s) => ('change' in s ? s.change.length : 0)));
    const w = longest * c.font.size * 0.75 + 2 * c.padding;
    const h = (c.font.lineHeight ?? c.font.size * 1.6) + 2 * c.padding;
    const half = (width - 3 * GAP) / 2;
    const two = w <= half;
    if (column === 1 && !two) {
      y += rowHeight + GAP;
      column = 0;
      rowHeight = 0;
    }
    if (y + h > height - 80) break;
    const x = column === 1 ? GAP * 2 + half : GAP;
    // Whole points, as a case alone sits: a view on a fractional point lands on another device
    // pixel than the web's, which moves its text's rest by one (1/3pt on iOS).
    slots.push({ c, left: Math.round(x) + c.padding, top: Math.ceil(y) + c.padding, text: c.a });
    rowHeight = Math.max(rowHeight, Math.ceil(h));
    if (two && column === 0) column = 1;
    else {
      y += rowHeight + GAP;
      column = 0;
      rowHeight = 0;
    }
  }
  return slots;
}

export function Lab() {
  const morph = useRef<TextMorphHandle>(null);
  const [current, setCurrent] = useState<Case | null>(null);
  const [text, setText] = useState('');
  const [status, setStatus] = useState('connecting…');
  // oracle.ts --batch: the scripted cases on screen at once, and their views.
  const [slots, setSlots] = useState<Slot[]>([]);
  const morphs = useRef<(TextMorphHandle | null)[]>([]);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        await post('/hello', { platform, scale: PixelRatio.get() });
        const cases = (await (await fetch(`${LAB_HOST}/cases?platform=${platform}`)).json()) as Case[];
        // How many scripted cases to run on screen at once (oracle.ts --batch; 1: one at a time).
        const batch = await fetch(`${LAB_HOST}/batch`).then((r) => (r.ok ? r.json() : 1)).catch(() => 1) as number;
        const { width, height } = Dimensions.get('window');
        for (let n = 0; n < cases.length; ) {
          if (!live) return;
          const c = cases[n]!;
          if (batch > 1 && c.script) {
            const group = layoutBatch(cases.slice(n), batch, width, height);
            if (group.length > 1) {
              setStatus(`${n + 1}–${n + group.length}/${cases.length} batch`);
              await runBatch(group);
              n += group.length;
              continue;
            }
          }
          n++;
          setStatus(`${n}/${cases.length} ${c.id}`);
          setCurrent(c);
          setText(c.a);
          await settle();
          await settle();
          if (c.script) {
            // Changes before captures at the same time: a capture at t shows the change at t.
            const steps = [...c.script].sort((x, y) => x.t - y.t || Number('sample' in x) - Number('sample' in y));
            for (const step of steps) {
              if (!live) return;
              morph.current?.testing.seekScript(step.t);
              await settle();
              if ('change' in step) {
                setText(step.change);
                await settle();
              } else {
                const capture = await morph.current!.testing.capture(c.padding);
                await post('/capture', { platform, id: c.id, t: step.t, capture });
              }
            }
            morph.current?.testing.seek(NaN);
            continue;
          }
          morph.current?.testing.seek(c.times[0]!);
          await settle();
          setText(c.b);
          await settle();
          for (const t of c.times) {
            morph.current?.testing.seek(t);
            const png = await morph.current!.testing.snapshot(c.padding);
            await post('/frame', { platform, id: c.id, t, png });
          }
        }
        await post('/done', { platform });
        setSlots([]);
        setStatus('done');
      } catch (e) {
        setStatus(`error: ${String(e)}`);
        await post('/error', { platform, error: String(e) }).catch(() => {});
      }
    })();
    // Every case of the batch on one script clock: at each time any of them has a step, every view
    // holds that time; changes land first, then every case sampled there is captured together.
    async function runBatch(group: Slot[]) {
      morphs.current = [];
      setCurrent(null);
      setSlots(group.map((s) => ({ ...s })));
      await settle();
      await settle();
      await settle();
      const times = [...new Set(group.flatMap((s) => s.c.script!.map((x) => x.t)))].sort((a, b) => a - b);
      for (const t of times) {
        if (!live) return;
        morphs.current.forEach((m) => m?.testing.seekScript(t));
        await settle();
        const changes = group.map((s) => s.c.script!.find((x) => x.t === t && 'change' in x) as { change: string } | undefined);
        if (changes.some(Boolean)) {
          setSlots((prev) => prev.map((s, i) => (changes[i] ? { ...s, text: changes[i]!.change } : s)));
          await settle();
        }
        const sampled = group.map((s, i) => (s.c.script!.some((x) => x.t === t && 'sample' in x) ? i : -1)).filter((i) => i >= 0);
        if (!sampled.length) continue;
        const shots = await Promise.all(sampled.map((i) => morphs.current[i]!.testing.capture(group[i]!.c.padding)));
        for (const [k, i] of sampled.entries()) await post('/capture', { platform, id: group[i]!.c.id, t, capture: shots[k] });
      }
      morphs.current.forEach((m) => m?.testing.seek(NaN));
      setSlots([]);
      await settle();
    }
    return () => {
      live = false;
    };
  }, []);

  const font = current?.font;
  return (
    <View style={styles.stage}>
      {current && font && (
        <View style={[styles.slot, { left: current.padding + 20, top: current.padding + 80 }]}>
          <TextMorph
            key={current.id}
            ref={morph}
            plugins={pluginsOf(current.preset)}
            allowFontScaling={false}
            style={{ fontFamily: font.family, fontSize: font.size, fontWeight: font.weight ? (String(font.weight) as '400') : undefined, lineHeight: font.lineHeight, color: '#000000', ...current.style }}
            markStyles={current.markStyles}
          >
            {text}
          </TextMorph>
        </View>
      )}
      {slots.map((s, i) => (
        <View key={s.c.id} style={[styles.slot, { left: s.left, top: s.top }]}>
          <TextMorph
            ref={(m) => {
              morphs.current[i] = m;
            }}
            plugins={pluginsOf(s.c.preset)}
            allowFontScaling={false}
            style={{ fontFamily: s.c.font.family, fontSize: s.c.font.size, fontWeight: s.c.font.weight ? (String(s.c.font.weight) as '400') : undefined, lineHeight: s.c.font.lineHeight, color: '#000000', ...s.c.style }}
            markStyles={s.c.markStyles}
          >
            {s.text}
          </TextMorph>
        </View>
      ))}
      <Text style={styles.status}>{status}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: '#ffffff' },
  // Shrink-wrapped, as the web root: the view takes its text's own width.
  slot: { position: 'absolute', flexDirection: 'row' },
  status: { position: 'absolute', bottom: 40, left: 20, fontSize: 11, color: '#999999' },
});
