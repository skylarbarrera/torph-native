// torph.dev/testbench, natively (site/src/surfaces/testbench): the same case corpus, copied unchanged
// into src/test-cases, and the same controls. As on the web, every case's `verify` runs, here against
// the native engine's own segmentText / diffSegments / segmentNumber (engineSegmentation, through
// the TorphSegmenter hybrid object); bun tools/motion-compare/testbench.ts runs the same checks on
// the host. Its demos (kerning, ticker, chart, input…) live in ./testbench, listed above the cases.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View, type ScrollViewInstance, type TextStyle } from 'react-native';
import {
  TextMorph,
  engineSegmentation,
  blur,
  classic,
  inflate,
  mask,
  odometer,
  slot,
  trend,
  wave,
  type TextMorphHandle,
  type TorphPlugin,
} from 'react-native-torph-native';
import { useRouter } from '../router';
import { CASES, NUMBER_CASES, type Result } from '../test-cases';
import { ALIGNS, Chips, DECIMALS, EASINGS, LOCALES, SPEEDS, Scrubber, Toggle, type Align, type DecimalsKey, type EasingKey, type Locale, type Speed } from './testbench/kit';
import { KerningDemo, LongTextDemo, RestDemo } from './testbench/text-demos';
import { ChartDemo, InputDemo, LineHeightDemo, NumberSandbox, TickerDemo } from './testbench/number-demos';
import { RunChecks } from './testbench/runner';
import { launchArg, takePendingRun, type RunConfig } from '../run-config';

/** Cases the in-app run also plays live, for the dropped-frames check (the host picks its own). */
const LIVE = ['Word reorder + exit', 'Multiline reorder', 'Long paragraph', 'Tabular currency counter', 'Typing a currency field'];

const ink = '#111114';
const muted = '#8A8A93';
const hairline = '#ECECF0';
const soft = '#F4F4F7';
const passColor = '#1F9D55';
const failColor = '#D93025';

// Not on the web page, which tests classic only: the same corpus through another look.
const LOOKS: Record<string, readonly TorphPlugin[]> = {
  classic: [classic()],
  blur: [blur()],
  slot: [slot()],
  wave: [wave()],
  mask: [mask()],
  trend: [trend()],
  odometer: [odometer()],
  inflate: [inflate()],
};

const MODES = ['text', 'numbers'] as const;
type Mode = (typeof MODES)[number];
/** Outside the corpus, as upstream's negative ids (testbench/index.tsx): a panel, not a case. */
const SANDBOX = -1;
const CHART_DEMO = -2;
const INPUT_DEMO = -3;
const TICKER_DEMO = -4;
const LINE_HEIGHT_DEMO = -5;
const KERNING_DEMO = -6;
const LONG_TEXT_DEMO = -7;
const REST_DEMO = -8;

/** Per mode, as upstream: the chart, ticker and input demos only drive numeric morphs. */
const PANELS: Record<Mode, { id: number; label: string }[]> = {
  text: [
    { id: SANDBOX, label: 'Sandbox' },
    { id: KERNING_DEMO, label: 'Kerning' },
    { id: LONG_TEXT_DEMO, label: 'Long text' },
    { id: REST_DEMO, label: 'Plain text at rest' },
  ],
  numbers: [
    { id: SANDBOX, label: 'Sandbox' },
    { id: TICKER_DEMO, label: 'Ticker' },
    { id: CHART_DEMO, label: 'Chart' },
    { id: INPUT_DEMO, label: 'Input' },
    { id: LINE_HEIGHT_DEMO, label: 'Line height' },
  ],
};
/** Demos that style their own numbers, so the shared controls do nothing there. */
const SELF_STYLED: number[] = [CHART_DEMO, INPUT_DEMO];

type Results = Record<'text' | 'numbers', Result[]>;

/** Every case's `verify`, as the web testbench runs them on load (index.tsx), against the engine. */
function runAll(): { results: Results; ms: number } {
  const start = Date.now();
  const api = engineSegmentation();
  const run = (verify: () => Result): Result => {
    try {
      return verify();
    } catch (e) {
      return { pass: false, detail: `threw: ${(e as Error).message}` };
    }
  };
  const results = {
    text: CASES.map((c) => run(() => c.verify(api))),
    numbers: NUMBER_CASES.map((c) => run(() => c.verify(api))),
  };
  return { results, ms: Date.now() - start };
}

/** IDs hold NULs ('\0pclassic\0…'); show them. */
const printable = (detail: string) => detail.replace(/\0/g, '\\0');

type Case = {
  label: string;
  description: string;
  tags: string[];
  values: (string | number)[];
  align?: Align;
  cursors?: (number | undefined)[];
  tabular?: boolean;
  locale?: string;
  decimals?: number;
};

/** What TextMorph renders for a value: numbers are formatted, strings are not (testbench/number-tests.ts). */
const formatValue = (value: string | number, locale: string, decimals?: number) =>
  typeof value === 'number' ? value.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : value;

type Shared = { speed: Speed; easing: EasingKey; align: Align; debug: boolean; plugins: readonly TorphPlugin[]; locale: Locale; decimals: DecimalsKey; tabular: boolean };

function Detail({ test, mode, shared, result, onTag, onStep }: { test: Case; mode: Mode; shared: Shared; result?: Result; onTag: (tag: string) => void; onStep: (by: number) => void }) {
  const [index, setIndex] = useState(0);
  const [auto, setAuto] = useState(false);
  const [useCursors, setUseCursors] = useState(true);
  const advance = useCallback(() => setIndex((i) => (i + 1) % test.values.length), [test.values.length]);
  // "spam" cases: morph every 150ms, interrupting each morph (test-detail.tsx).
  useEffect(() => {
    if (!auto) return;
    const id = setInterval(advance, 150);
    return () => clearInterval(id);
  }, [auto, advance]);

  const numbers = mode === 'numbers';
  // A case that pins a setting is testing it, so it wins over the toolbar (number-detail.tsx)…
  const decimals = test.decimals ?? DECIMALS[shared.decimals];
  const locale = test.locale ?? shared.locale;
  // …except tabular, which the toolbar can switch on but not off.
  const tabular = numbers && (!!test.tabular || shared.tabular);
  const prev = (index - 1 + test.values.length) % test.values.length;
  const cursor = numbers && useCursors && test.cursors ? test.cursors[index] : undefined;
  const shown = (i: number) => (numbers ? formatValue(test.values[i]!, locale, decimals) : String(test.values[i]));
  const align = test.align ?? shared.align;

  return (
    <View style={styles.detail}>
      <Text style={styles.title}>{test.label}</Text>
      <View style={styles.group}>
        {test.tags.map((tag) => (
          <Pressable key={tag} onPress={() => onTag(tag)} style={styles.tag}>
            <Text style={styles.tagText}>{tag}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.description}>{test.description}</Text>
      {result && (
        <View style={styles.verify}>
          <Text style={[styles.verdict, { color: result.pass ? passColor : failColor }]}>{result.pass ? 'PASS' : 'FAIL'}</Text>
          <Text style={styles.assertion} selectable>
            {printable(result.detail)}
          </Text>
        </View>
      )}

      <Pressable onPress={advance} style={styles.stage} accessibilityHint="Morphs to the next value">
        <TextMorph
          duration={SPEEDS[shared.speed]}
          ease={EASINGS[shared.easing]}
          debug={!numbers && shared.debug}
          plugins={shared.plugins}
          locale={numbers ? locale : undefined}
          decimals={numbers ? decimals : undefined}
          cursorIndex={cursor}
          style={[styles.morph, { textAlign: align, width: '100%' } as TextStyle, tabular && styles.tabular]}
        >
          {test.values[index]!}
        </TextMorph>
      </Pressable>

      <Text style={styles.fromTo} selectable>
        {JSON.stringify(shown(prev))} → {JSON.stringify(shown(index))}
      </Text>

      <View style={styles.bar}>
        <Text style={styles.step}>
          {index + 1} / {test.values.length}
        </Text>
        <Pressable onPress={advance} style={styles.primary}>
          <Text style={styles.primaryText}>Morph</Text>
        </Pressable>
        {test.tags.includes('spam') && <Toggle on={auto} label={auto ? 'Stop' : 'Auto'} onPress={() => setAuto((a) => !a)} />}
        {numbers && test.cursors && <Toggle on={useCursors} label="cursor" onPress={() => setUseCursors((c) => !c)} />}
        {test.tabular && <Text style={styles.step}>tabular</Text>}
        <View style={{ flex: 1 }} />
        <Toggle on={false} label="‹ case" onPress={() => onStep(-1)} />
        <Toggle on={false} label="case ›" onPress={() => onStep(1)} />
      </View>
    </View>
  );
}

function Sandbox({ shared }: { shared: Shared }) {
  // sandbox-card.tsx: morph between any two values.
  const [from, setFrom] = useState('hello world');
  const [to, setTo] = useState('world hello');
  const [current, setCurrent] = useState('hello world');
  const morph = useRef<TextMorphHandle | null>(null);
  const seek = useCallback((ms: number) => morph.current?.seek(ms), []);
  return (
    <View style={styles.detail}>
      <Text style={styles.title}>Sandbox</Text>
      <Text style={styles.description}>Morph between any two values. Not part of the case corpus.</Text>
      <Pressable onPress={() => setCurrent((c) => (c === from ? to : from))} style={styles.stage}>
        <TextMorph ref={morph} duration={SPEEDS[shared.speed]} ease={EASINGS[shared.easing]} debug={shared.debug} plugins={shared.plugins} style={[styles.morph, { textAlign: shared.align, width: '100%' } as TextStyle]}>
          {current}
        </TextMorph>
      </Pressable>
      <TextInput style={styles.input} value={from} onChangeText={setFrom} placeholder="From" autoCapitalize="none" autoCorrect={false} />
      <TextInput style={styles.input} value={to} onChangeText={setTo} placeholder="To" autoCapitalize="none" autoCorrect={false} />
      <View style={styles.bar}>
        <Pressable onPress={() => setCurrent((c) => (c === from ? to : from))} style={styles.primary}>
          <Text style={styles.primaryText}>Morph</Text>
        </Pressable>
        <Scrubber seek={seek} duration={SPEEDS[shared.speed]} resetKey={current} />
      </View>
    </View>
  );
}

/** The panel for a negative id: a demo, or the sandbox. */
function Panel({ id, mode, shared }: { id: number; mode: Mode; shared: Shared }) {
  if (mode === 'text') {
    if (id === KERNING_DEMO) return <KerningDemo shared={shared} />;
    if (id === LONG_TEXT_DEMO) return <LongTextDemo shared={shared} />;
    if (id === REST_DEMO) return <RestDemo shared={shared} />;
    return <Sandbox shared={shared} />;
  }
  if (id === TICKER_DEMO) return <TickerDemo shared={shared} />;
  if (id === CHART_DEMO) return <ChartDemo />;
  if (id === INPUT_DEMO) return <InputDemo />;
  if (id === LINE_HEIGHT_DEMO) return <LineHeightDemo shared={shared} />;
  return <NumberSandbox shared={shared} />;
}

export function Testbench() {
  const { back, depth } = useRouter();
  // `-torphSelect numbers:-2` opens a mode at a case or panel (screenshots).
  const [initialMode, initialSelected] = (launchArg('torphSelect') ?? 'text:0').split(':') as [Mode, string];
  const [mode, setMode] = useState<Mode>(MODES.includes(initialMode) ? initialMode : 'text');
  // Kept per mode so switching back lands on the case you left.
  const [selection, setSelection] = useState<Record<Mode, number>>(() => ({ text: 0, numbers: 0, [initialMode]: Number(initialSelected) || 0 }));
  // A host's run (launch arguments, localhost:8099), or one started here.
  const [run, setRun] = useState<(Omit<RunConfig, 'host'> & { host?: string }) | null>(() => takePendingRun());
  const [filter, setFilter] = useState('');
  const [speed, setSpeed] = useState<Speed>('default');
  const [easing, setEasing] = useState<EasingKey>('default');
  const [align, setAlign] = useState<Align>('left');
  const [debug, setDebug] = useState(false);
  const [locale, setLocale] = useState<Locale>('en');
  const [decimals, setDecimals] = useState<DecimalsKey>('auto');
  const [look, setLook] = useState('classic');
  const [tabular, setTabular] = useState(() => launchArg('torphTabular') === '1');
  // Opened at a case or panel (`-torphSelect`): scrolled to it once it lays out.
  const page = useRef<ScrollViewInstance | null>(null);
  const scrolled = useRef(!launchArg('torphSelect'));
  const [checks, setChecks] = useState<{ results: Results; ms: number } | null>(null);
  useEffect(() => setChecks(runAll()), []);

  const cases: readonly Case[] = mode === 'text' ? CASES : NUMBER_CASES;
  const selected = selection[mode];
  const select = (i: number) => setSelection((s) => ({ ...s, [mode]: i }));
  const query = filter.trim().toLowerCase();
  const visible = useMemo(
    () => cases.map((_, i) => i).filter((i) => !query || cases[i]!.label.toLowerCase().includes(query) || cases[i]!.tags.some((t) => t.toLowerCase().includes(query))),
    [cases, query],
  );
  const step = (by: number) => {
    const list = visible.length ? visible : cases.map((_, i) => i);
    const at = list.indexOf(selected);
    select(list[(at + by + list.length) % list.length]!);
  };
  const shared: Shared = { speed, easing, align, debug, plugins: LOOKS[look]!, locale, decimals, tabular };
  const current = selected >= 0 ? cases[selected] : undefined;
  const modeResults = checks?.results[mode];
  const all = checks ? [...checks.results.text, ...checks.results.numbers] : [];
  const failing = all.filter((r) => !r.pass).length;

  if (run) return <RunChecks config={run} onExit={() => setRun(null)} />;

  return (
    <ScrollView ref={page} style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <StatusBar barStyle="dark-content" />
      <View style={styles.head}>
        {depth > 1 && (
          <Pressable onPress={back} hitSlop={8}>
            <Text style={styles.backText}>‹ Gallery</Text>
          </Pressable>
        )}
        <Text style={styles.h1}>Testbench</Text>
        <Text style={styles.lede}>
          torph.dev/testbench’s cases ({CASES.length} text, {NUMBER_CASES.length} numbers), from torph’s packages/test-cases at 0450bb4.
        </Text>
      </View>

      <View style={styles.summary}>
        <Text style={[styles.summaryText, { color: !checks ? muted : failing ? failColor : passColor }]}>
          {!checks
            ? 'Running checks…'
            : failing
              ? `${failing} failing · ${all.length - failing}/${all.length} passing`
              : `${all.length}/${all.length} passing`}
        </Text>
        {checks && (
          <Text style={styles.step}>
            {checks.results.text.filter((r) => r.pass).length}/{CASES.length} text · {checks.results.numbers.filter((r) => r.pass).length}/{NUMBER_CASES.length} numbers · {checks.ms} ms
          </Text>
        )}
        <View style={{ flex: 1 }} />
        <Pressable onPress={() => setChecks(runAll())} style={styles.primary} accessibilityHint="Runs every case's verify against the engine">
          <Text style={styles.primaryText}>Run all</Text>
        </Pressable>
        <Pressable
          onPress={() => setRun({ shard: 0, shards: 1, perScreen: 8, live: LIVE })}
          style={styles.primary}
          accessibilityHint="Runs every verify, then plays every case with the geometry checks"
        >
          <Text style={styles.primaryText}>Run checks</Text>
        </Pressable>
      </View>

      <Chips options={MODES} value={mode} onChange={(m) => { setMode(m); setFilter(''); }} />

      {!SELF_STYLED.includes(selected) && (
      <View style={styles.controls}>
        <Chips options={Object.keys(SPEEDS) as Speed[]} value={speed} onChange={setSpeed} />
        <Chips options={Object.keys(EASINGS) as EasingKey[]} value={easing} onChange={setEasing} />
        <Chips options={ALIGNS} value={align} onChange={setAlign} label={(a) => a[0]!.toUpperCase()} />
        {mode === 'text' ? (
          <Toggle on={debug} label="debug" onPress={() => setDebug((d) => !d)} />
        ) : (
          <>
            <Chips options={LOCALES} value={locale} onChange={setLocale} />
            <Chips options={Object.keys(DECIMALS) as DecimalsKey[]} value={decimals} onChange={setDecimals} label={(d) => (d === 'auto' ? 'auto' : `.${d}`)} />
            <Toggle on={tabular} label="tabular" onPress={() => setTabular((t) => !t)} />
          </>
        )}
        <Chips options={Object.keys(LOOKS)} value={look} onChange={setLook} />
      </View>
      )}

      <View
        onLayout={(e) => {
          if (scrolled.current) return;
          scrolled.current = true;
          page.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 56), animated: false });
        }}
      >
      {current ? (
        <Detail key={`${mode}:${current.label}`} test={current} mode={mode} shared={shared} result={modeResults?.[selected]} onTag={setFilter} onStep={step} />
      ) : (
        <Panel key={`${mode}:${selected}`} id={selected} mode={mode} shared={shared} />
      )}
      </View>

      <TextInput style={styles.input} value={filter} onChangeText={setFilter} placeholder="Filter…" autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" />

      <View style={styles.list}>
        <Text style={styles.section}>Demos</Text>
        {PANELS[mode].map((panel) => (
          <Pressable key={panel.id} onPress={() => select(panel.id)} style={[styles.item, selected === panel.id && styles.itemActive]} accessibilityState={{ selected: selected === panel.id }}>
            <Text style={styles.itemText}>{panel.label}</Text>
          </Pressable>
        ))}
        <Text style={styles.section}>Cases</Text>
        {visible.map((i) => (
          <Pressable
            key={cases[i]!.label}
            onPress={() => select(i)}
            style={[styles.item, selected === i && styles.itemActive]}
            accessibilityLabel={`${cases[i]!.label}, ${!modeResults ? 'not run' : modeResults[i]!.pass ? 'passing' : 'failing'}`}
          >
            <View style={styles.itemHead}>
              <View style={[styles.dot, { backgroundColor: !modeResults ? hairline : modeResults[i]!.pass ? passColor : failColor }]} />
              <Text style={styles.itemText}>{cases[i]!.label}</Text>
            </View>
            <Text style={styles.itemTags}>{cases[i]!.tags.join(' · ')}</Text>
          </Pressable>
        ))}
        {visible.length === 0 && <Text style={styles.description}>No cases match “{filter}”.</Text>}
      </View>
      <Text style={styles.hint}>Tap the stage to morph · cases live in src/test-cases/{mode === 'text' ? 'cases.ts' : 'number-cases.ts'}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFFFFF' },
  content: { paddingTop: 64, paddingBottom: 64, paddingHorizontal: 20, gap: 16 },
  head: { gap: 8 },
  backText: { fontFamily: 'Inter', fontWeight: '500', fontSize: 15, color: muted },
  h1: { fontFamily: 'Inter', fontWeight: '600', fontSize: 28, letterSpacing: -0.4, color: ink },
  lede: { fontFamily: 'Inter', fontWeight: '400', fontSize: 14, lineHeight: 20, color: muted },
  controls: { gap: 8 },
  group: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: soft },
  chipActive: { backgroundColor: ink },
  chipText: { fontFamily: 'Inter', fontWeight: '500', fontSize: 13, color: ink },
  chipTextActive: { color: '#FFFFFF' },
  detail: { gap: 10, paddingVertical: 16, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: hairline },
  title: { fontFamily: 'Inter', fontWeight: '600', fontSize: 18, color: ink },
  tag: { paddingVertical: 3, paddingHorizontal: 8, borderRadius: 6, backgroundColor: soft },
  tagText: { fontFamily: 'Inter', fontWeight: '500', fontSize: 12, color: muted },
  description: { fontFamily: 'Inter', fontWeight: '400', fontSize: 14, lineHeight: 20, color: muted },
  stage: { minHeight: 120, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 20, borderRadius: 12, backgroundColor: soft },
  morph: { fontFamily: 'Inter', fontWeight: '500', fontSize: 28, lineHeight: 36, color: ink },
  // fontVariant: Android applies it only with a fontFamily or fontWeight set, as `morph` has.
  tabular: { fontVariant: ['tabular-nums'] },
  fromTo: { fontFamily: 'Inter', fontWeight: '400', fontSize: 12, color: muted },
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  step: { fontFamily: 'Inter', fontWeight: '500', fontSize: 13, color: muted, marginRight: 4 },
  primary: { paddingVertical: 7, paddingHorizontal: 16, borderRadius: 999, backgroundColor: ink },
  primaryText: { fontFamily: 'Inter', fontWeight: '600', fontSize: 13, color: '#FFFFFF' },
  input: { fontFamily: 'Inter', fontSize: 15, color: ink, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, backgroundColor: soft },
  list: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline },
  item: { paddingVertical: 12, paddingHorizontal: 8, gap: 2, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: hairline },
  itemActive: { backgroundColor: soft },
  itemHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  summaryText: { fontFamily: 'Inter', fontWeight: '600', fontSize: 15 },
  verify: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  verdict: { fontFamily: 'Inter', fontWeight: '700', fontSize: 13 },
  assertion: { flex: 1, fontFamily: 'Inter', fontWeight: '400', fontSize: 13, lineHeight: 18, color: ink },
  itemText: { fontFamily: 'Inter', fontWeight: '500', fontSize: 15, color: ink },
  itemTags: { fontFamily: 'Inter', fontWeight: '400', fontSize: 12, color: muted },
  section: { fontFamily: 'Inter', fontWeight: '600', fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', color: muted, paddingTop: 14, paddingBottom: 6, paddingHorizontal: 8 },
  hint: { fontFamily: 'Inter', fontWeight: '400', fontSize: 12, color: muted, textAlign: 'center' },
});
