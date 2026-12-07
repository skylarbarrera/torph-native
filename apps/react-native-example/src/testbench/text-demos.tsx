// The testbench's text panels: kerning-demo.tsx, long-text-demo.tsx and rest-demo.tsx. Their
// checks that read the DOM's layout have no native counterpart and are left out.
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextStyle } from 'react-native';
import { TextMorph } from 'react-native-torph-native';
import {
  CheckRow,
  Chips,
  Demo,
  EASINGS,
  FONTS,
  Primary,
  SPEEDS,
  Scrubber,
  Skipped,
  Slider,
  Toggle,
  ghostColor,
  ink,
  justifyOf,
  muted,
  passColor,
  s,
  useMorphRefs,
  type FontKey,
  type TextShared,
} from './kit';
import { font } from '../theme';

// ── Kerning ──

// kerning-demo.tsx: whole words, arrows Inter draws as one glyph, fi/ffi, and right-to-left text.
const WORDS = [
  ['AVATAR', 'AVAST'],
  ['Typo', 'Type'],
  ['Copy', 'Copied'],
  ['WAVE', 'Wavy'],
  ['7.5', '7.25'],
  ['a=>b', 'a->b', 'a<->b'],
  ['office', 'fifty'],
  ['במבט', 'בכבס'],
  ['مرحبا', 'سلام'],
] as const;
const PAIRS = ["'J", '7.', 'To', 'Te', 'K-', '7A', 'V.', 'LT', 'PJ', 'oT', 'AV', 'VA', 'AT', 'Yo', 'Ta', 'AY', 'FA', "L'", 'rv', 'rt', 'tr'];
const COLUMNS = ['plain text', 'torph', 'box per letter'];

export function KerningDemo({ shared }: { shared: TextShared }) {
  const [step, setStep] = useState(0);
  const [fontKey, setFontKey] = useState<FontKey>('inter');
  const [ghost, setGhost] = useState(true);
  const { at, seek } = useMorphRefs();
  const duration = SPEEDS[shared.speed];
  const texts = [...WORDS.map((v) => v[step % v.length]!), ...PAIRS.map((_, i) => PAIRS[(i + step) % PAIRS.length]!)];
  const type: TextStyle = { fontFamily: FONTS[fontKey], fontSize: 22, lineHeight: 30, color: ink, textAlign: shared.align };

  const cell = (i: number, column: number) => {
    const text = texts[i]!;
    const behind = column > 0 && <Text style={[type, k.ghost, { color: ghostColor, opacity: ghost ? 1 : 0 }]}>{text}</Text>;
    return (
      <View key={`${column}:${i}:${fontKey}`} style={k.cell}>
        {behind}
        {column === 0 && <Text style={type}>{text}</Text>}
        {column === 1 && (
          <TextMorph ref={at(i)} duration={duration} ease={EASINGS[shared.easing]} style={[type, { width: '100%' }]}>
            {text}
          </TextMorph>
        )}
        {column === 2 && (
          <View style={[k.split, { justifyContent: justifyOf(shared.align) }]}>
            {Array.from(text).map((ch, j) => (
              <Text key={j} style={type}>
                {ch}
              </Text>
            ))}
          </View>
        )}
      </View>
    );
  };

  return (
    <Demo
      title="Kerning"
      description="Each letter is its own box, and nothing kerns across boxes, so torph adds each pair's kerning back itself. Each specimen is shown as plain text, through torph, and split into a box per letter. The plain text sits in red behind the other two: torph should cover it exactly, while the split version shows red wherever a pair has lost its kerning or a ligature has failed to form."
    >
      <Pressable onPress={() => setStep((n) => n + 1)} style={[s.stage, k.grid]}>
        <View style={k.row}>
          {COLUMNS.map((c) => (
            <Text key={c} style={[k.column, k.col]}>
              {c}
            </Text>
          ))}
        </View>
        {WORDS.map((_, i) => (
          <View key={i} style={k.row}>
            {[0, 1, 2].map((c) => (
              <View key={c} style={k.col}>
                {cell(i, c)}
              </View>
            ))}
          </View>
        ))}
        <View style={k.row}>
          {[0, 1, 2].map((c) => (
            <View key={c} style={[k.col, k.pairs]}>
              {PAIRS.map((_, i) => (
                <View key={i} style={k.pair}>
                  {cell(WORDS.length + i, c)}
                </View>
              ))}
            </View>
          ))}
        </View>
      </Pressable>
      <View style={s.bar}>
        <Primary label="Morph" onPress={() => setStep((n) => n + 1)} />
        <Chips options={Object.keys(FONTS) as FontKey[]} value={fontKey} onChange={setFontKey} />
        <Toggle on={ghost} label="reference" onPress={() => setGhost((g) => !g)} />
        <Scrubber seek={seek} duration={duration} resetKey={step} />
      </View>
      <Skipped>the per-specimen PASS/FAIL (it reads glyph rects from the DOM), the font-kerning toggle (no React Native style for it) and Playfair Display (not bundled).</Skipped>
    </Demo>
  );
}

const k = StyleSheet.create({
  grid: { gap: 6, alignItems: 'stretch' },
  column: { fontFamily: font.mono, fontSize: 9.9, letterSpacing: 0.4, textTransform: 'uppercase', color: muted },
  row: { flexDirection: 'row', gap: 8 },
  col: { flex: 1 },
  cell: { minHeight: 30, justifyContent: 'center' },
  ghost: { position: 'absolute', left: 0, right: 0, top: 0 },
  split: { flexDirection: 'row' },
  pairs: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 },
  pair: { minWidth: 34 },
});

// ── Long text ──

const SIZES = [100, 400, 2000] as const;
type Size = (typeof SIZES)[number];
/** Characters per line: about the stage's width at 13pt on a phone (upstream: 120 on the web). */
const LINE = 44;
const LONG_WORDS = 'the quick brown fox jumps over a lazy dog while AVATAR Typo WAVE office fifty Today LT Yo'.split(' ');
const documentOf = (size: Size) => Array.from({ length: size }, (_, i) => LONG_WORDS[(i * 7) % LONG_WORDS.length]).join(' ');
/** Frames slower than this count as dropped at 60 Hz. */
const SLOW_FRAME = 34;

/** demos/wrap.ts: TextMorph doesn't wrap, so line breaks are explicit. */
const wrap = (text: string, maxChars: number) => {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && next.length > maxChars) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.join('\n');
};

/** The JS clock, in ms (Hermes has `performance`; its type isn't in this app's libs). */
const now = () => (globalThis as { performance?: { now(): number } }).performance?.now() ?? Date.now();
const ms = (n: number) => `${n.toFixed(0)} ms`;

export function LongTextDemo({ shared }: { shared: TextShared }) {
  const [size, setSize] = useState<Size>(400);
  const [text, setText] = useState(() => documentOf(400));
  const [lastUpdate, setLastUpdate] = useState<number | null>(null);
  const [burst, setBurst] = useState<{ total: number; longest: number; slow: number } | null>(null);
  const [moving, setMoving] = useState(false);
  const [settled, setSettled] = useState<{ pass: boolean; detail: string } | null>(null);
  const edits = useRef(0);
  const typing = useRef(false);
  const changedAt = useRef(0);
  const duration = SPEEDS[shared.speed];

  // Timed from the change to the end of its first frame.
  const change = useCallback((next: string) => {
    const start = now();
    changedAt.current = start;
    setSettled(null);
    setText(next);
    requestAnimationFrame(() => setLastUpdate(now() - start));
  }, []);

  // Once nothing has changed for twice the duration plus a margin, the last morph should have landed.
  useEffect(() => {
    const id = setTimeout(() => {
      setSettled((prev) => prev ?? { pass: false, detail: `no onAnimationComplete ${ms(duration * 2 + 200)} after the last change` });
    }, duration * 2 + 200);
    return () => clearTimeout(id);
  }, [text, duration]);

  const editWord = () => {
    const words = text.split(' ');
    words[words.length >> 1] = `Typography${++edits.current}`;
    change(words.join(' '));
  };

  // Ten keystrokes 60 ms apart into the middle word, each landing mid-animation.
  const typeWord = async () => {
    if (typing.current) return;
    typing.current = true;
    const words = text.split(' ');
    const typed = `Typography${++edits.current}`;
    let longest = 0;
    let slow = 0;
    let last = now();
    let watching = true;
    const watch = () => {
      const t = now();
      longest = Math.max(longest, t - last);
      if (t - last > SLOW_FRAME) slow++;
      last = t;
      if (watching) requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
    const start = now();
    for (let i = 1; i <= typed.length; i++) {
      words[words.length >> 1] = typed.slice(0, i);
      change(words.join(' '));
      await new Promise<void>((r) => setTimeout(r, 60));
    }
    await new Promise<void>((r) => setTimeout(r, duration + 100));
    watching = false;
    setBurst({ total: now() - start, longest, slow });
    typing.current = false;
  };

  const verdict = settled ? (settled.pass ? 'PASS' : 'FAIL') : null;
  return (
    <Demo
      title="Long text"
      description="A whole document in one morph. Edit a word, type one in ten quick keystrokes, or type into the box yourself. Each update should cost a frame or two, typing should not stall, and once the text settles the last morph should report that it landed."
    >
      <View style={[s.stage, l.stage]}>
        <TextMorph
          duration={duration}
          ease={EASINGS[shared.easing]}
          onAnimationStart={() => setMoving(true)}
          onAnimationComplete={() => {
            setMoving(false);
            setSettled({ pass: true, detail: `landed ${ms(now() - changedAt.current)} after the last change` });
          }}
          style={[l.text, { textAlign: shared.align, width: '100%' }]}
        >
          {wrap(text, LINE)}
        </TextMorph>
      </View>
      <View style={s.bar}>
        <Primary label="Edit a word" onPress={editWord} />
        <Toggle on={false} label="Type a word" onPress={() => void typeWord()} />
        <Chips
          options={SIZES.map(String) as `${Size}`[]}
          value={`${size}`}
          onChange={(v) => {
            const n = Number(v) as Size;
            setSize(n);
            change(documentOf(n));
          }}
          label={(v) => `${v} words`}
        />
      </View>
      <TextInput style={[s.input, l.input]} value={text} onChangeText={change} multiline autoCapitalize="none" autoCorrect={false} accessibilityLabel="Edit the document" />
      <View style={s.checks}>
        <CheckRow verdict="INFO" name="UPDATE" detail={lastUpdate === null ? 'edit or type to measure' : `last update took ${ms(lastUpdate)}, through its first JS frame`} />
        <CheckRow verdict="INFO" name="TYPING" detail={burst ? `10 keystrokes in ${ms(burst.total)}; longest JS frame ${ms(burst.longest)}, ${burst.slow} slower than ${SLOW_FRAME} ms` : 'type a word to measure'} />
        <CheckRow verdict="INFO" name="MOVING" detail={moving ? 'a morph is running' : 'at rest'} />
        <CheckRow verdict={verdict} name="SETTLED" detail={settled?.detail ?? 'edit, then let it settle'} />
      </View>
      <Skipped>ATTACHED counts the DOM's leftover Web Animations. Here SETTLED means the last morph reported complete.</Skipped>
    </Demo>
  );
}

const l = StyleSheet.create({
  stage: { maxHeight: 352, overflow: 'hidden', justifyContent: 'flex-start', paddingVertical: 24, paddingHorizontal: 24 },
  text: { fontFamily: font.secondary, fontWeight: '400', fontSize: 14, lineHeight: 22, color: '#ffffff' },
  input: { minHeight: 72, maxHeight: 120, textAlignVertical: 'top', fontSize: 13 },
});

// ── Plain text at rest ──

const SPECIMENS = [
  ['AVATAR Typo', 'AVAST Type'],
  ['Copy', 'Copied'],
  ['office a->b', 'fifty a=>b'],
  ['7.5', '7.25'],
  ['במבט', 'בכבס'],
  ['مرحبا', 'سلام'],
  ['Total\n$1,234', 'Total\n$5,678'],
] as const;

type RestState = 'at rest' | 'moving' | 'cut short';

export function RestDemo({ shared }: { shared: TextShared }) {
  const [step, setStep] = useState(0);
  const [fontKey, setFontKey] = useState<FontKey>('inter');
  const [weight, setWeight] = useState(400);
  const [debug, setDebug] = useState(false);
  const [states, setStates] = useState<RestState[]>(() => SPECIMENS.map(() => 'at rest'));
  const { at, seek } = useMorphRefs();
  const duration = SPEEDS[shared.speed];
  const mark = (i: number, state: RestState) => setStates((xs) => (xs[i] === state ? xs : xs.map((x, j) => (j === i ? state : x))));
  const type: TextStyle = { fontFamily: FONTS[fontKey], fontWeight: String(weight) as TextStyle['fontWeight'], fontSize: 24, lineHeight: 32, color: ink, textAlign: shared.align, width: '100%' };

  return (
    <Demo
      title="Plain text at rest"
      description="While nothing moves, torph draws the value as plain text, so the platform shapes it: kerning, ligatures, joining scripts. A morph splits it into boxes fitted to that text and joins them back once everything settles. Change the font or weight at rest — no morph needed for the text to follow."
    >
      <Pressable onPress={() => setStep((n) => n + 1)} style={[s.stage, r.rows]}>
        {SPECIMENS.map((values, i) => (
          <Fragment key={values.join()}>
            <View style={r.row}>
              <View style={r.cell}>
                <TextMorph
                  ref={at(i)}
                  duration={duration}
                  ease={EASINGS[shared.easing]}
                  debug={debug}
                  onAnimationStart={() => mark(i, 'moving')}
                  onAnimationComplete={() => mark(i, 'at rest')}
                  onAnimationCancel={() => mark(i, 'cut short')}
                  style={type}
                >
                  {values[step % values.length]!}
                </TextMorph>
              </View>
              <Text style={[r.state, { color: states[i] === 'at rest' ? passColor : muted }]}>{states[i]}</Text>
            </View>
          </Fragment>
        ))}
      </Pressable>
      <View style={s.bar}>
        <Primary label="Morph" onPress={() => setStep((n) => n + 1)} />
        <Chips options={Object.keys(FONTS) as FontKey[]} value={fontKey} onChange={setFontKey} />
        <Toggle on={debug} label="debug" onPress={() => setDebug((d) => !d)} />
      </View>
      <View style={s.bar}>
        <Slider label="font-weight, changed at rest" min={100} max={900} step={100} value={weight} onChange={setWeight} />
        <Scrubber seek={seek} duration={duration} resetKey={step} />
      </View>
      <Skipped>the per-row snap at the join (it diffs DOM glyph rects). Each row shows the morph's start, complete and cancel instead.</Skipped>
    </Demo>
  );
}

const r = StyleSheet.create({
  rows: { gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cell: { flex: 1 },
  state: { fontFamily: font.mono, fontSize: 9.9, letterSpacing: 0.4, textTransform: 'uppercase', width: 72, textAlign: 'right' },
});
