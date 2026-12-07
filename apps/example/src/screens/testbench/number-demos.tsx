// The testbench's number demos (site/src/surfaces/testbench): number-sandbox.tsx with
// alignment-inspector.tsx, ticker-demo.tsx, line-height-demo.tsx, chart-demo/ and input-demo/.
import { useCallback, useEffect, useMemo, useReducer, useState, type ComponentType, type Ref } from 'react';
import { StyleSheet, Text, TextInput, View, type TextInputSelectionChangeEvent, type TextStyle } from 'react-native';
import { TextMorph, engineSegmentation, type TextMorphHandle, type TextMorphProps } from 'react-native-torph-native';
import { alignment } from '../../test-cases';
import { font } from '../../theme';
import {
  Chips,
  DECIMALS,
  Demo,
  EASINGS,
  Primary,
  SPEEDS,
  Scrubber,
  Skipped,
  Slider,
  Toggle,
  decimalSeparatorOf,
  failColor,
  hairline,
  ink,
  morphText,
  muted,
  passColor,
  s,
  soft,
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

/** alignment-inspector.tsx: where each character of the new value came from, by index. */
function AlignmentInspector({ from, to, cursor, decimalChar }: { from: string; to: string; cursor?: number; decimalChar: string }) {
  const api = useMemo(() => engineSegmentation(), []);
  const places = useMemo(() => {
    try {
      return alignment(api, from, to, { cursor, decimalChar });
    } catch {
      return Array.from(to, () => null);
    }
  }, [api, from, to, cursor, decimalChar]);
  const held = new Set(places.filter((p): p is number => p !== null));
  const show = (v: string) => (v === ' ' ? '·' : v);
  return (
    <View style={ins.box}>
      <View style={ins.row}>
        <Text style={ins.label}>before</Text>
        <View style={ins.chips}>
          {Array.from(from).map((ch, i) => (
            <View key={i} style={[ins.chip, held.has(i) && ins.persisted]}>
              <Text style={ins.char}>{show(ch)}</Text>
              <Text style={ins.em}>{i}</Text>
            </View>
          ))}
        </View>
      </View>
      <View style={ins.row}>
        <Text style={ins.label}>after</Text>
        <View style={ins.chips}>
          {Array.from(to).map((ch, i) => {
            const origin = places[i];
            return (
              <View key={i} style={[ins.chip, origin == null ? ins.entered : ins.persisted]}>
                <Text style={ins.char}>{show(ch)}</Text>
                <Text style={ins.em}>{origin == null ? 'new' : `←${origin}`}</Text>
              </View>
            );
          })}
        </View>
      </View>
      <View style={ins.row}>
        <Text style={ins.label}>pivot</Text>
        <View style={ins.chips}>
          <View style={ins.chip}>
            <Text style={ins.char}>{decimalChar}</Text>
            <Text style={ins.em}>decimal separator</Text>
          </View>
          <View style={ins.chip}>
            <Text style={ins.char}>{cursor == null ? 'place' : `cursor ${cursor}`}</Text>
            <Text style={ins.em}>matching</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const ins = StyleSheet.create({
  box: { gap: 8, padding: 12, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: hairline },
  row: { gap: 4 },
  label: { fontFamily: font.primary, fontWeight: '500', fontSize: 11, color: muted, textTransform: 'uppercase', letterSpacing: 0.4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  chip: { alignItems: 'center', minWidth: 26, paddingVertical: 3, paddingHorizontal: 5, borderRadius: 6, backgroundColor: soft },
  persisted: { backgroundColor: 'rgba(31, 157, 85, 0.14)' },
  entered: { backgroundColor: 'rgba(91, 75, 255, 0.12)' },
  char: { fontFamily: font.primary, fontWeight: '600', fontSize: 14, color: ink },
  em: { fontFamily: font.primary, fontWeight: '400', fontSize: 9, color: muted },
});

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
      description="Type in the field and the morph follows your caret: the shape a currency input takes in production. The steppers have no caret, so they fall back to place matching, the shape a counter takes. Nothing here is asserted."
    >
      <TextInput style={s.input} value={value} onChangeText={(t) => commit(t, caretAfterEdit(value, t))} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Value" />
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
        <Toggle on={useCursor} label="cursor hint" onPress={() => setUseCursor((c) => !c)} />
        <Scrubber seek={seek} duration={duration} resetKey={changes} />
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
      description="A live value on a timer. Set the interval below the duration and each update interrupts the morph before it lands; the case corpus never does that, because every case waits for the previous step to finish."
    >
      <Chips options={FORMATS} value={kind} onChange={setKind} />
      <View style={[s.stage, { alignItems: 'stretch' }]}>
        <TextMorph ref={at(0)} duration={duration} ease={EASINGS[shared.easing]} locale={shared.locale} decimals={DECIMALS[shared.decimals]} style={[morphText, { textAlign: shared.align, width: '100%' }, tabularStyle(shared.tabular)]}>
          {formatTicker(value, kind, shared.locale)}
        </TextMorph>
      </View>
      <View style={s.bar}>
        <Primary label={running ? 'Pause' : 'Run'} onPress={() => setRunning((r) => !r)} />
        <Toggle on={false} label="burst ×8" onPress={burst} />
        <Toggle on={false} label="step" onPress={walk} />
        <View style={{ flex: 1 }} />
        <Text style={[s.label, { color: interrupting ? failColor : passColor }]}>{interrupting ? `interrupting ${duration}ms` : 'settles'}</Text>
      </View>
      <View style={s.bar}>
        <Slider label="Interval between updates" min={50} max={2000} step={50} value={gap} onChange={setGap} format={(g) => `${g}ms`} />
      </View>
      <View style={s.bar}>
        <Scrubber seek={seek} duration={duration} resetKey={value} />
      </View>
    </Demo>
  );
}

// ── Line height ──

const nextValue = (value: number) => Math.max(1, Math.min(99999, value * (1 + (Math.random() - 0.5) * 0.4)));
const LINE_SIZE = 44;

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
      description="A tight line height makes each digit taller than its line box. While a digit slides it is clipped to that box; once it lands there should be no shaved or faded edges."
    >
      <View style={[s.stage, { alignItems: 'center' }]}>
        <View style={showBox ? lh.box : undefined}>
          <TextMorph ref={at(0)} duration={duration} ease={EASINGS[shared.easing]} locale={shared.locale} decimals={DECIMALS[shared.decimals]} style={style}>
            {text}
          </TextMorph>
        </View>
      </View>
      <View style={s.bar}>
        <Primary label="Step" onPress={() => setValue(nextValue)} />
        <Toggle on={showBox} label="line box" onPress={() => setShowBox((b) => !b)} />
      </View>
      <View style={s.bar}>
        <Slider label="line-height" min={0.5} max={1.5} step={0.05} value={lineHeight} onChange={setLineHeight} format={(v) => v.toFixed(2)} />
      </View>
      <View style={s.bar}>
        <Scrubber seek={seek} duration={duration} resetKey={value} />
      </View>
    </Demo>
  );
}

const lh = StyleSheet.create({
  box: { borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(91, 75, 255, 0.5)' },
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
    <Demo title="Chart" description="Drag across the bars: the value morphs to each month as the finger passes it. Plain views, no chart library.">
      <View style={ch.card}>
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
            <View key={d.month} pointerEvents="none" style={ch.slot}>
              <View style={[ch.bar, { height: `${(d.value / MAX_VALUE) * 100}%` }, i === active && ch.barActive]} />
            </View>
          ))}
        </View>
        <View style={ch.months}>
          {DATA.map((d, i) => (
            <Text key={d.month} style={[ch.month, i === active && { color: ink }]}>
              {d.month[0]}
            </Text>
          ))}
        </View>
      </View>
    </Demo>
  );
}

const ch = StyleSheet.create({
  card: { gap: 4, padding: 16, borderRadius: 12, backgroundColor: soft },
  value: { fontFamily: font.primary, fontWeight: '600', fontSize: 36, lineHeight: 44, color: ink },
  label: { fontFamily: font.primary, fontWeight: '400', fontSize: 13, color: muted, marginBottom: 12 },
  chart: { height: 160, flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  slot: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  bar: { borderRadius: 4, backgroundColor: '#D6D6DE' },
  barActive: { backgroundColor: ink },
  months: { flexDirection: 'row', gap: 4, marginTop: 6 },
  month: { flex: 1, textAlign: 'center', fontFamily: font.primary, fontWeight: '500', fontSize: 11, color: muted },
});

// ── Input ──

/**
 * `cursor` is landing on TextMorph separately (a caret drawn at `cursorIndex`). Typed here so this
 * compiles before and after it does; until then the prop is ignored and the field's own caret shows.
 */
type CursorProps = { cursor?: boolean };
const CaretMorph = TextMorph as unknown as ComponentType<Omit<TextMorphProps, 'cursor'> & CursorProps & { ref?: Ref<TextMorphHandle> }>;

const INPUT_MAX = 1_000_000_000_000;
const INPUT_DECIMALS = 2;
const MAX_FONT = 64;
const MIN_FONT = 16;

/** input-demo/input/index.tsx's validateInput. */
const isValid = (v: string) =>
  v !== '.' &&
  !v.includes('..') &&
  !/\d+\.\d+\./.test(v) &&
  !(v.includes('.') && v.split('.')[1]!.length > INPUT_DECIMALS) &&
  !/^0\d/.test(v) &&
  !/^\./.test(v) &&
  /^\d*\.?\d*$/.test(v) &&
  !(parseFloat(v) > Number.MAX_SAFE_INTEGER) &&
  !(parseFloat(v) > INPUT_MAX);

/** input-demo/input/utils.ts's stringToLocaleString, pinned to en-US. */
const toLocale = (value: string) => {
  if (value === '') return '';
  const [integer, decimal] = value.split('.');
  const whole = parseFloat(integer || '0').toLocaleString('en-US');
  return value.includes('.') ? `${whole}.${decimal}` : whole;
};

/** utils.ts's rawToFormattedIndex: the formatted index after `rawIndex` digits or dots. */
const rawToFormatted = (formatted: string, rawIndex: number) => {
  let count = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (count === rawIndex) return i;
    if (/[0-9.]/.test(formatted[i]!)) count++;
  }
  return formatted.length;
};

/**
 * input-demo/: a caret-driven number input. Keystrokes are validated and regrouped (1,234.5),
 * the morph follows the caret (cursorIndex) and the type shrinks to fit the stage.
 */
export function InputDemo() {
  const [raw, setRaw] = useState('');
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [rejected, setRejected] = useState(false);
  const [width, setWidth] = useState(300);
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const formatted = toLocale(raw);

  useEffect(() => {
    if (!rejected) return;
    const id = setTimeout(() => setRejected(false), 200);
    return () => clearTimeout(id);
  }, [rejected]);

  const onChangeText = (typed: string) => {
    let v = typed.replace(/,/g, '');
    if (v[0] === '.') v = `0${v}`;
    if (v === '00' || (v !== '' && !isValid(v))) {
      setRejected(true);
      refresh(); // Puts the field back to the last good value.
      return;
    }
    // The caret as typed, counted in digits and dots, then placed in the regrouped text.
    const typedCaret = caretAfterEdit(formatted, typed);
    const rawIndex = typed.slice(0, typedCaret).replace(/[^0-9.]/g, '').length + (typed[0] === '.' ? 1 : 0);
    const next = toLocale(v);
    setRaw(v);
    setCaret(rawToFormatted(next, rawIndex));
  };
  const onSelectionChange = (e: TextInputSelectionChangeEvent) => setCaret(e.nativeEvent.selection.start);

  const shown = formatted || '0';
  const fontSize = Math.min(MAX_FONT, Math.max(MIN_FONT, width / Math.max(1, shown.length) / 0.62));
  return (
    <Demo
      title="Input"
      description="A number input. Type, delete or move the caret in the field: each keystroke is checked (one dot, two decimals, no leading zero), regrouped, and the morph follows the caret, so an edit in the middle moves only the digits after it."
    >
      <View style={[s.stage, inp.stage]} onLayout={(e) => setWidth(e.nativeEvent.layout.width - 32)}>
        <CaretMorph
          cursor={focused}
          cursorIndex={caret}
          duration={300}
          style={[inp.value, { fontSize, lineHeight: Math.round(fontSize * 1.2), opacity: raw === '' ? 0.4 : 1, color: rejected ? failColor : ink }]}
        >
          {shown}
        </CaretMorph>
      </View>
      <TextInput
        style={[s.input, rejected && { color: failColor }]}
        value={formatted}
        selection={{ start: caret, end: caret }}
        onChangeText={onChangeText}
        onSelectionChange={onSelectionChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        placeholder="Type a number…"
        keyboardType="decimal-pad"
        autoCorrect={false}
        accessibilityLabel="Number to morph"
      />
      <Text style={s.label}>
        caret {caret} · raw {JSON.stringify(raw)} · cursor prop {focused ? 'on' : 'off'}
      </Text>
      <Skipped>the prefix's popLayout superscript (motion/react) and mouse-drag selection highlight; the caret is TextMorph's `cursor` prop.</Skipped>
    </Demo>
  );
}

const inp = StyleSheet.create({
  stage: { minHeight: 140, alignItems: 'center' },
  value: { fontFamily: font.primary, fontWeight: '600', color: ink },
});
