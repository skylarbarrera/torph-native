// torph.dev/testbench (site/src/surfaces/testbench/index.tsx), natively. The page's narrow layout:
// the sidebar's count, mode switch, filter and case list on top, the controls and the case below.
// Every case's `verify` runs on load, against the native engine.
import { useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import pkg from 'react-native-torph-native/package.json';
import type { Result } from '@torph/test-cases';
import { color, font } from '../theme';
import { ALIGNS, DECIMALS, EASINGS, LOCALES, SPEEDS, type Align, type DecimalsKey, type EasingKey, type Locale, type Speed } from './config';
import { Chips, Toggle, placeholder, s } from './kit';
import { NumberDetail } from './number-detail';
import { ChartDemo, InputDemo, LineHeightDemo, NumberSandbox, TickerDemo } from './number-demos';
import { RunChecks } from './run-checks';
import { StyledParts } from './styled-parts';
import { SandboxCard, TestDetail } from './test-detail';
import { KerningDemo, LongTextDemo, RestDemo } from './text-demos';
import { NUMBER_TESTS, TESTS } from './tests';

// Negative ids sit outside the corpus: they select a panel, not a case.
const SANDBOX = -1;
const CHART_DEMO = -2;
const INPUT_DEMO = -3;
const TICKER_DEMO = -4;
const LINE_HEIGHT_DEMO = -5;
const KERNING_DEMO = -6;
const LONG_TEXT_DEMO = -7;
const REST_DEMO = -8;

const MODES = ['text', 'numbers'] as const;
type Mode = (typeof MODES)[number];

// Per mode: the chart, ticker and input demos only drive numeric morphs.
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

// Demos that style their own numbers, so the shared controls do nothing there.
const SELF_STYLED: number[] = [CHART_DEMO, INPUT_DEMO];
const DEMOS: number[] = [CHART_DEMO, INPUT_DEMO, TICKER_DEMO, LINE_HEIGHT_DEMO, KERNING_DEMO, LONG_TEXT_DEMO, REST_DEMO];

const TOP = Platform.OS === 'ios' ? 60 : (StatusBar.currentHeight ?? 24) + 16;

export function Testbench() {
  const [mode, setMode] = useState<Mode>('text');
  // Kept per mode so switching back lands on the case you left.
  const [selection, setSelection] = useState<Record<Mode, number>>({ text: 0, numbers: 0 });
  const [filter, setFilter] = useState('');
  const [speed, setSpeed] = useState<Speed>('default');
  const [easing, setEasing] = useState<EasingKey>('default');
  const [align, setAlign] = useState<Align>('left');
  const [debug, setDebug] = useState(false);
  const [locale, setLocale] = useState<Locale>('en');
  const [decimals, setDecimals] = useState<DecimalsKey>('auto');
  const [tabular, setTabular] = useState(false);
  const [running, setRunning] = useState(false);

  const cases = mode === 'text' ? TESTS : NUMBER_TESTS;
  const selected = selection[mode];
  const select = (index: number) => setSelection((sel) => ({ ...sel, [mode]: index }));

  const [results, setResults] = useState<Record<Mode, (Result | null)[]>>(() => ({
    text: TESTS.map(() => null),
    numbers: NUMBER_TESTS.map(() => null),
  }));
  useEffect(() => {
    setResults({
      text: TESTS.map((t) => t.verify()),
      numbers: NUMBER_TESTS.map((t) => t.verify()),
    });
  }, []);

  const modeResults = results[mode];

  const query = filter.trim().toLowerCase();
  const visible = cases
    .map((_, i) => i)
    .filter((i) => {
      if (!query) return true;
      const t = cases[i]!;
      return t.label.toLowerCase().includes(query) || t.tags.some((tag) => tag.toLowerCase().includes(query));
    });

  const failing = modeResults.filter((r) => r && !r.pass).length;
  const ran = modeResults.filter(Boolean).length;
  const current = selected >= 0 ? cases[selected] : null;

  const isSelfStyled = SELF_STYLED.includes(selected);
  const isDemo = DEMOS.includes(selected);

  if (running) return <RunChecks onExit={() => setRunning(false)} />;

  const main =
    mode === 'text' ? (
      selected === LONG_TEXT_DEMO ? (
        <LongTextDemo shared={{ speed, easing, align }} />
      ) : selected === REST_DEMO ? (
        <RestDemo shared={{ speed, easing, align }} />
      ) : selected === KERNING_DEMO ? (
        <KerningDemo shared={{ speed, easing, align }} />
      ) : current ? (
        <TestDetail
          key={current.label}
          test={TESTS[selected]!}
          result={modeResults[selected] ?? null}
          speed={speed}
          easing={easing}
          align={align}
          debug={debug}
          onTagClick={(tag) => setFilter(tag)}
        />
      ) : (
        <SandboxCard speed={speed} easing={easing} align={align} debug={debug} />
      )
    ) : current ? (
      <NumberDetail
        key={current.label}
        test={NUMBER_TESTS[selected]!}
        result={modeResults[selected] ?? null}
        speed={speed}
        easing={easing}
        align={align}
        locale={locale}
        decimals={decimals}
        tabular={tabular}
        onTagClick={(tag) => setFilter(tag)}
      />
    ) : selected === CHART_DEMO ? (
      <ChartDemo />
    ) : selected === INPUT_DEMO ? (
      <InputDemo />
    ) : selected === LINE_HEIGHT_DEMO ? (
      <LineHeightDemo shared={{ speed, easing, align, locale, decimals, tabular }} />
    ) : selected === TICKER_DEMO ? (
      <TickerDemo shared={{ speed, easing, align, locale, decimals, tabular }} />
    ) : (
      <NumberSandbox shared={{ speed, easing, align, locale, decimals, tabular }} />
    );

  return (
    <ScrollView style={t.page} contentContainerStyle={t.content} keyboardShouldPersistTaps="handled">
      <StatusBar barStyle="light-content" />
      <View style={t.sidebar}>
        <View style={t.sidebarHead}>
          <Text style={t.count}>{failing > 0 ? <Text style={t.failing}>{failing} failing</Text> : `${ran} passing`}</Text>
          <View style={t.headRight}>
            <Toggle on={false} label="Run checks" onPress={() => setRunning(true)} />
            <Text style={t.version}>v{pkg.version}</Text>
          </View>
        </View>

        <View style={[s.group, t.modes]}>
          {MODES.map((m, i) => (
            <Pressable
              key={m}
              onPress={() => {
                setMode(m);
                setFilter('');
              }}
              style={[s.btn, t.modeBtn, i > 0 && s.btnSeparated, mode === m && s.btnActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === m }}
            >
              <Text style={[s.btnText, mode === m && s.btnTextActive]}>{m}</Text>
            </Pressable>
          ))}
        </View>

        <TextInput
          style={s.input}
          value={filter}
          onChangeText={setFilter}
          placeholder="Filter…"
          placeholderTextColor={placeholder}
          autoCapitalize="none"
          autoCorrect={false}
          clearButtonMode="while-editing"
          accessibilityLabel="Filter cases"
        />

        <ScrollView style={t.list} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          {PANELS[mode].map((panel) => (
            <Pressable
              key={panel.id}
              onPress={() => select(panel.id)}
              style={[t.listItem, selected === panel.id && t.listItemActive]}
              accessibilityState={{ selected: selected === panel.id }}
            >
              <View style={[t.dot, t.dotIdle]} />
              <Text style={[t.listLabel, selected === panel.id && t.listLabelActive]} numberOfLines={1}>
                {panel.label}
              </Text>
            </Pressable>
          ))}

          {visible.map((i) => {
            const r = modeResults[i];
            return (
              <Pressable
                key={cases[i]!.label}
                onPress={() => select(i)}
                style={[t.listItem, selected === i && t.listItemActive]}
                accessibilityState={{ selected: selected === i }}
                // The dot beside the label states the result in colour alone.
                accessibilityLabel={`${cases[i]!.label}, ${!r ? 'not run' : r.pass ? 'passing' : 'failing'}`}
              >
                <View style={[t.dot, !r ? t.dotIdle : r.pass ? t.dotPass : t.dotFail]} />
                <Text style={[t.listLabel, selected === i && t.listLabelActive]} numberOfLines={1}>
                  {cases[i]!.label}
                </Text>
              </Pressable>
            );
          })}

          {visible.length === 0 && <Text style={t.empty}>No cases match “{filter}”.</Text>}
        </ScrollView>
      </View>

      <View style={t.main}>
        {!isSelfStyled && (
          <View style={t.controls}>
            <Chips options={Object.keys(SPEEDS) as Speed[]} value={speed} onChange={setSpeed} />
            <Chips options={Object.keys(EASINGS) as EasingKey[]} value={easing} onChange={setEasing} />
            <Chips options={ALIGNS} value={align} onChange={setAlign} label={(a) => a[0]!.toUpperCase()} />
            {mode === 'text' ? (
              <Toggle on={debug} label="debug" onPress={() => setDebug((d) => !d)} />
            ) : (
              <>
                <Chips options={LOCALES} value={locale} onChange={setLocale} />
                <Chips options={Object.keys(DECIMALS) as DecimalsKey[]} value={decimals} onChange={setDecimals} label={(d) => (d === 'auto' ? 'auto' : `.${d}`)} />
                <Toggle on={tabular} label="tabular" onPress={() => setTabular((v) => !v)} />
              </>
            )}
          </View>
        )}

        {main}

        {!isDemo && (
          <Text style={t.hint}>
            <Text style={t.kbd}> Tap </Text> morph · cases live in <Text style={t.code}> cases/{mode === 'text' ? 'cases.ts' : 'number-cases.ts'} </Text>
          </Text>
        )}
      </View>

      <StyledParts />
    </ScrollView>
  );
}

const t = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.body },
  content: { paddingTop: TOP, paddingBottom: 64, paddingHorizontal: 16, gap: 32 },
  sidebar: { gap: 8 },
  sidebarHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  headRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  count: { fontFamily: font.primary, fontWeight: '600', fontSize: 12, color: color.white(0.5), fontVariant: ['tabular-nums'] },
  failing: { color: color.fail },
  version: { fontFamily: font.mono, fontSize: 10.4, color: color.white(0.25) },
  modes: { alignSelf: 'stretch' },
  modeBtn: { flex: 1, alignItems: 'center', paddingVertical: 7 },
  list: { maxHeight: 320 },
  listItem: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 7, paddingHorizontal: 8, borderRadius: 6, marginBottom: 1 },
  listItemActive: { backgroundColor: color.white(0.08) },
  listLabel: { flexShrink: 1, fontFamily: font.primary, fontSize: 12.5, color: color.white(0.35) },
  listLabelActive: { color: color.white(0.9) },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dotIdle: { backgroundColor: color.white(0.15) },
  dotPass: { backgroundColor: color.pass },
  dotFail: { backgroundColor: color.fail },
  empty: { padding: 8, fontFamily: font.primary, fontSize: 12, color: color.white(0.25) },
  main: { gap: 16 },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  hint: { fontFamily: font.primary, fontSize: 10.4, lineHeight: 18, color: color.white(0.2) },
  kbd: { fontFamily: font.mono, fontSize: 9.6, backgroundColor: color.white(0.04) },
  code: { fontFamily: font.mono, fontSize: 9.6, backgroundColor: color.white(0.04) },
});
