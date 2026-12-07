// The testbench's number panels: number-sandbox.tsx with alignment-inspector.tsx, ticker-demo.tsx,
// line-height-demo.tsx, chart-demo/ and input-demo/.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextStyle } from 'react-native';
import { TextMorph } from 'react-native-torph-native';
import { alignment } from '@torph/test-cases';
import { color, font } from '../theme';
import { torph } from './tests';
import {
  DECIMALS,
  Demo,
  EASINGS,
  Primary,
  SPEEDS,
  Scrubber,
  Slider,
  Toggle,
  decimalSeparatorOf,
  morphText,
  placeholder,
  s,
  tabularStyle,
  useMorphRefs,
  type NumberShared,
} from './kit';

/** Where a single edit put the caret: the end of what was typed, measured from the right. */
const caretAfterEdit = (before: string, after: string) => {
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (suffix < before.length - prefix && suffix < after.length - prefix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
  return after.length - suffix;
};

// ── Sandbox + alignment inspector ──

type Decomposed = { prefix: string; suffix: string; value: number; fractionDigits: number };

/** number-sandbox.tsx: the fixed affixes and the quantity between them ("$1,234.50 /mo"). */
function decompose(value: string, decimalChar: string): Decomposed | null {
  const first = value.search(/\d/);
  if (first === -1) return null;
  let last = value.length - 1;
  while (last >= 0 && !/\d/.test(value[last]!)) last--;
  const body = value.slice(first, last + 1);
  const digits = [...body].filter((c) => /\d/.test(c) || c === decimalChar);
  const point = digits.indexOf(decimalChar);
  const parsed = Number(digits.join('').replace(decimalChar, '.'));
  if (!Number.isFinite(parsed)) return null;
  return { prefix: value.slice(0, first), suffix: value.slice(last + 1), value: parsed, fractionDigits: point === -1 ? 0 : digits.length - point - 1 };
}

const recompose = (parts: Decomposed, next: number, locale: string, fractionDigits: number) =>
  parts.prefix + next.toLocaleString(locale, { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits }) + parts.suffix;

const randomQuantity = () => Math.floor(Math.random() * 10 ** Math.floor(Math.random() * 7));

const STEPS: [label: string, apply: (n: number) => number][] = [
  ['−1', (n) => n - 1],
  ['+1', (n) => n + 1],
  ['÷10', (n) => n / 10],
  ['×10', (n) => n * 10],
  ['±', (n) => -n],
];

/** alignment-inspector.tsx: where every character of the new value came from, by index. */
export function AlignmentInspector({ from, to, cursor, decimalChar }: { from: string; to: string; cursor?: number; decimalChar: string }) {
  const places = useMemo(() => {
    try {
      return alignment(torph(), from, to, { cursor, decimalChar });
    } catch {
      return Array.from(to, () => null);
    }
  }, [from, to, cursor, decimalChar]);
  const held = new Set(places.filter((p): p is number => p !== null));
  const show = (v: string) => (v === ' ' ? '·' : v);
  const chip = (key: number, char: string, em: string, kind?: 'persisted' | 'new') => (
    <View key={key} style={[s.chip, kind === 'persisted' && s.chipPersisted, kind === 'new' && s.chipNew]}>
      <Text style={[s.chipText, kind === 'persisted' && s.chipPersistedText, kind === 'new' && s.chipNewText]}>{show(char)}</Text>
      <Text style={[s.chipEm, kind === 'persisted' && s.chipPersistedEm, kind === 'new' && s.chipNewEm]} numberOfLines={1}>
        {em}
      </Text>
    </View>
  );
  return (
    <View style={s.inspector}>
      <View style={s.inspectorRow}>
        <Text style={s.label}>before</Text>
        <View style={s.chips}>{from.split('').map((ch, i) => chip(i, ch, String(i), held.has(i) ? 'persisted' : undefined))}</View>
      </View>
      <View style={s.inspectorRow}>
        <Text style={s.label}>after</Text>
        <View style={s.chips}>
          {to.split('').map((ch, i) => {
            const origin = places[i];
            return chip(i, ch, origin == null ? 'new' : `←${origin}`, origin == null ? 'new' : 'persisted');
          })}
        </View>
      </View>
      <View style={s.inspectorRow}>
        <Text style={s.label}>pivot</Text>
        <View style={s.chips}>
          {chip(0, decimalChar, 'decimal separator')}
          {chip(1, cursor == null ? 'place' : `cursor ${cursor}`, 'matching')}
        </View>
      </View>
    </View>
  );
}

export function NumberSandbox({ shared }: { shared: NumberShared }) {
  const [value, setValue] = useState('$1,234.50');
  const [previous, setPrevious] = useState('$1,234.50');
  const [cursor, setCursor] = useState<number | undefined>(undefined);
  const [useCursor, setUseCursor] = useState(true);
  const [changes, setChanges] = useState(0);
  const { at, seek } = useMorphRefs();
  const decimalChar = decimalSeparatorOf(shared.locale);
  const parts = decompose(value, decimalChar);
  const duration = SPEEDS[shared.speed];

  const commit = (next: string, caret?: number) => {
    setPrevious(value);
    setValue(next);
    setCursor(caret);
    setChanges((n) => n + 1);
  };
  // A stepper is a counter, not an edit: no caret, so always place matching.
  const step = (apply: (n: number) => number) => {
    if (!parts) return;
    const next = apply(parts.value);
    commit(recompose(parts, next, shared.locale, Number.isInteger(next) ? parts.fractionDigits : 2), undefined);
  };
  const activeCursor = useCursor ? cursor : undefined;

  return (
    <Demo
      title="Sandbox"
      tags={['custom']}
      description="Type in the field and the morph follows your caret — this is the shape a currency input takes in production. The steppers have no caret, so they fall back to place matching, the shape a counter takes. Nothing here is asserted."
    >
      <View style={s.field}>
        <Text style={s.label}>value</Text>
        <TextInput style={[s.input, s.mono]} value={value} placeholderTextColor={placeholder} onChangeText={(t) => commit(t, caretAfterEdit(value, t))} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Value" />
      </View>
      <View style={[s.stage, { alignItems: 'stretch' }]}>
        <TextMorph
          ref={at(0)}
          duration={duration}
          ease={EASINGS[shared.easing]}
          locale={shared.locale}
          decimals={DECIMALS[shared.decimals]}
          cursorIndex={activeCursor}
          style={[morphText, { textAlign: shared.align, width: '100%' }, tabularStyle(shared.tabular)]}
        >
          {value}
        </TextMorph>
      </View>
      <View style={s.bar}>
        {STEPS.map(([label, apply]) => (
          <Toggle key={label} on={false} label={label} onPress={() => step(apply)} disabled={!parts} />
        ))}
        <Toggle on={false} label="random" disabled={!parts} onPress={() => parts && commit(recompose(parts, randomQuantity(), shared.locale, parts.fractionDigits), undefined)} />
        <Scrubber seek={seek} duration={duration} resetKey={changes} />
        <View style={s.spacer} />
        <Toggle on={useCursor} label="cursor hint" onPress={() => setUseCursor((c) => !c)} />
      </View>
      <AlignmentInspector from={previous} to={value} cursor={activeCursor} decimalChar={decimalChar} />
    </Demo>
  );
}

// ── Ticker ──

const FORMATS = ['count', 'currency', 'percent', 'compact'] as const;
type Format = (typeof FORMATS)[number];

function formatTicker(value: number, kind: Format, locale: string): string {
  switch (kind) {
    case 'currency':
      return `$${value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    case 'percent':
      return `${(value / 100).toFixed(1)}%`;
    case 'compact':
      return value >= 1000 ? `${(value / 1000).toFixed(1)}K` : `${Math.round(value)}`;
    default:
      return Math.round(value).toLocaleString(locale);
  }
}

const walkFrom = (value: number) => Math.max(1, Math.min(999999, value * (1 + (Math.random() - 0.48) * 0.15)));

export function TickerDemo({ shared }: { shared: NumberShared }) {
  const [value, setValue] = useState(1234.56);
  const [kind, setKind] = useState<Format>('currency');
  const [gap, setGap] = useState(700);
  const [running, setRunning] = useState(false);
  const { at, seek } = useMorphRefs();
  const walk = useCallback(() => setValue(walkFrom), []);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(walk, gap);
    return () => clearInterval(id);
  }, [running, gap, walk]);
  // Eight updates at 60ms whatever the interval: a burst lands inside any duration.
  const burst = () => {
    for (let i = 0; i < 8; i++) setTimeout(walk, i * 60);
  };
  const duration = SPEEDS[shared.speed];
  const interrupting = gap < duration;

  return (
    <Demo
      title="Ticker"
      tags={FORMATS}
      active={kind}
      onTag={(f) => setKind(f as Format)}
      description="A live value on a timer. Set the interval below the duration and each update interrupts the morph before it lands — the case corpus never does that, because every case waits for the previous step to finish."
    >
      <View style={[s.stage, { alignItems: 'stretch' }]}>
        <TextMorph ref={at(0)} duration={duration} ease={EASINGS[shared.easing]} locale={shared.locale} decimals={DECIMALS[shared.decimals]} style={[morphText, { textAlign: shared.align, width: '100%' }, tabularStyle(shared.tabular)]}>
          {formatTicker(value, kind, shared.locale)}
        </TextMorph>
      </View>
      <View style={s.bar}>
        <Primary label={running ? 'Pause' : 'Run'} onPress={() => setRunning((r) => !r)} />
        <Toggle on={false} label="burst ×8" onPress={burst} />
        <Toggle on={false} label="step" onPress={walk} />
        <Slider label="Interval between updates" min={50} max={2000} step={50} value={gap} onChange={setGap} format={(g) => `${g}ms`} />
        <Scrubber seek={seek} duration={duration} resetKey={value} />
        <View style={s.spacer} />
        <Text style={[s.verdict, interrupting ? s.fail : s.pass]}>{interrupting ? `INTERRUPTING ${duration}MS` : 'SETTLES'}</Text>
      </View>
    </Demo>
  );
}

// ── Line height ──

const nextValue = (value: number) => Math.max(1, Math.min(99999, value * (1 + (Math.random() - 0.5) * 0.4)));
/** `.comparison`: 4rem. */
const LINE_SIZE = 64;

export function LineHeightDemo({ shared }: { shared: NumberShared }) {
  const [value, setValue] = useState(1234.56);
  const [lineHeight, setLineHeight] = useState(0.8);
  const [showBox, setShowBox] = useState(true);
  const { at, seek } = useMorphRefs();
  const duration = SPEEDS[shared.speed];
  const text = `$${value.toLocaleString(shared.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const style: TextStyle = { ...morphText, fontSize: LINE_SIZE, lineHeight: Math.round(LINE_SIZE * lineHeight), ...tabularStyle(shared.tabular) };

  return (
    <Demo
      title="Line height"
      description="A tight line-height makes each digit taller than its line box. While a digit slides it is clipped to that box; once it lands there should be no shaved or faded edges."
    >
      <Pressable onPress={() => setValue(nextValue)} style={[s.stage, { alignItems: 'center' }]}>
        <View style={showBox ? lh.box : undefined}>
          <TextMorph ref={at(0)} duration={duration} ease={EASINGS[shared.easing]} locale={shared.locale} decimals={DECIMALS[shared.decimals]} style={style}>
            {text}
          </TextMorph>
        </View>
      </Pressable>
      <View style={s.bar}>
        <Primary label="step" onPress={() => setValue(nextValue)} />
        <Slider label="line-height" min={0.5} max={1.5} step={0.05} value={lineHeight} onChange={setLineHeight} format={(v) => v.toFixed(2)} />
        <Toggle on={showBox} label="line box" onPress={() => setShowBox((b) => !b)} />
        <Scrubber seek={seek} duration={duration} resetKey={value} />
      </View>
    </Demo>
  );
}

const lh = StyleSheet.create({
  box: { borderWidth: 1, borderStyle: 'dashed', borderColor: color.white(0.2) },
});

// ── Chart ──

const DATA = [
  { month: 'Jan', value: 4120 },
  { month: 'Feb', value: 3840 },
  { month: 'Mar', value: 5230 },
  { month: 'Apr', value: 4780 },
  { month: 'May', value: 6150 },
  { month: 'Jun', value: 5890 },
  { month: 'Jul', value: 7240 },
  { month: 'Aug', value: 6870 },
  { month: 'Sep', value: 7590 },
  { month: 'Oct', value: 8120 },
  { month: 'Nov', value: 7430 },
  { month: 'Dec', value: 9210 },
];
const MAX_VALUE = Math.max(...DATA.map((d) => d.value));

/** chart-demo/: drag across the bars (the web hovers them) and the total morphs to that month. */
export function ChartDemo() {
  const [active, setActive] = useState(DATA.length - 1);
  const [width, setWidth] = useState(1);
  const pick = (x: number) => setActive(Math.max(0, Math.min(DATA.length - 1, Math.floor((x / width) * DATA.length))));
  const item = DATA[active]!;
  return (
    <View style={ch.container}>
      <TextMorph style={ch.value}>{`$${item.value.toLocaleString('en-US')}`}</TextMorph>
      <Text style={ch.label}>Monthly revenue · {item.month}</Text>
      <View
        style={ch.chart}
        onLayout={(e) => setWidth(Math.max(1, e.nativeEvent.layout.width))}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => pick(e.nativeEvent.locationX)}
        onResponderMove={(e) => pick(e.nativeEvent.locationX)}
      >
        {DATA.map((d, i) => (
          <View key={d.month} pointerEvents="none" style={[ch.bar, { height: `${(d.value / MAX_VALUE) * 100}%` }, i === active && ch.active]} />
        ))}
      </View>
      <View style={ch.months}>
        {DATA.map((d) => (
          <Text key={d.month} style={ch.month} numberOfLines={1}>
            {d.month}
          </Text>
        ))}
      </View>
    </View>
  );
}

const ch = StyleSheet.create({
  container: { padding: 32, borderRadius: 16, backgroundColor: color.bodyLight },
  value: { fontFamily: font.secondary, fontWeight: '600', fontSize: 40, lineHeight: 50, color: '#ffffff', marginBottom: 4 },
  label: { fontFamily: font.secondary, fontSize: 14, color: '#888888', marginBottom: 32 },
  chart: { height: 160, flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  bar: { flex: 1, minWidth: 0, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: '#363636' },
  active: { backgroundColor: '#ffffff' },
  months: { flexDirection: 'row', gap: 6, marginTop: 8 },
  month: { flex: 1, minWidth: 0, textAlign: 'center', fontFamily: font.secondary, fontSize: 11.2, color: '#555555' },
});

// ── Input ──

/** input-demo/: a number field; the morph above it follows the field's caret. */
export function InputDemo() {
  const [text, setText] = useState('');
  const [cursor, setCursor] = useState<number | undefined>();
  // type="number"'s valueAsNumber || undefined: anything that isn't a number (or is 0) shows 0, dimmed.
  const query = Number(text) || undefined;
  return (
    <View style={inp.container}>
      <View style={[inp.output, { opacity: query === undefined ? 0.5 : 1 }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <TextMorph cursorIndex={cursor} style={inp.morph}>
          {query || 0}
        </TextMorph>
      </View>
      <TextInput
        style={inp.input}
        value={text}
        onChangeText={(next) => {
          setCursor(caretAfterEdit(text, next));
          setText(next);
        }}
        placeholder="Type something..."
        placeholderTextColor={placeholder}
        keyboardType="decimal-pad"
        autoCorrect={false}
        accessibilityLabel="Number to morph"
      />
    </View>
  );
}

const inp = StyleSheet.create({
  container: { paddingVertical: 96, paddingHorizontal: 32, gap: 16, borderRadius: 16, backgroundColor: color.bodyLight },
  output: { alignItems: 'stretch' },
  morph: { fontFamily: font.secondary, fontWeight: '500', fontSize: 48, lineHeight: 60, color: '#ffffff', textAlign: 'center', width: '100%' },
  input: { paddingVertical: 8, paddingHorizontal: 16, fontFamily: font.secondary, fontWeight: '500', fontSize: 32, color: '#ffffff', borderRadius: 8, borderWidth: 1, borderColor: '#363636' },
});
