// The first screen: one row per look, with torph.dev's own demo strings (site/src/surfaces/plugins),
// then plugin composition, sub-text styles with figure(), and the way into the labs.
// Tap a row to morph it to its next string, or let them all cycle.
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StatusBar, StyleSheet, Switch, Text, View, type TextStyle } from 'react-native';
import {
  TextMorph,
  blur,
  caseless,
  classic,
  countup,
  figure,
  flap,
  inflate,
  lookalike,
  mask,
  neon,
  odometer,
  reveal,
  ripple,
  roll,
  rows,
  scramble,
  slot,
  smoke,
  squash,
  stamp,
  tokens,
  trend,
  typewriter,
  wave,
  words,
  type MarkStyleProps,
  type TorphPlugin,
} from 'react-native-torph-native';
import { useReducedMotion } from '../hooks';
import { useRouter, type RouteName } from '../router';

const ink = '#111114';
const muted = '#8A8A93';
const hairline = '#ECECF0';
const accent = '#5B4BFF';

type Look = {
  /** The plugins, as the README writes them. */
  code: string;
  plugins: readonly TorphPlugin[];
  values: readonly string[];
  duration?: number;
  markStyles?: Readonly<Record<string, MarkStyleProps>>;
  style?: TextStyle;
};

// rows: the site's standings, each line keyed by its name (site plugins/rows).
const STANDINGS: [string, number][][] = [
  [['Ada', 2140], ['Grace', 1980], ['Katherine', 1720], ['Margaret', 1505]],
  [['Katherine', 2290], ['Ada', 2140], ['Grace', 2010], ['Margaret', 1505]],
  [['Katherine', 2290], ['Margaret', 2275], ['Ada', 2160], ['Grace', 2010]],
  [['Grace', 2420], ['Katherine', 2290], ['Margaret', 2275], ['Ada', 2160]],
];
const standings = STANDINGS.map((s) => s.map(([name, score]) => `${name} ${score.toLocaleString('en-US')}`).join('\n'));

// trend: the site walks a live price from $1,284.20; these are steps of that walk.
const PRICES = ['$1,284.20', '$1,287.65', '$1,281.10', '$1,285.40'];
// odometer (site plugins/odometer).
const ODOMETER = ['$1,299', '$1,300', '$1,450', '$998'];
const WAVE = ['Hello', 'Howdy', 'Hi there'];

/** Every look torph-native draws, in torph.dev's words. */
const LOOKS: readonly Look[] = [
  { code: 'classic()', plugins: [classic()], values: ['Processing Transaction', 'Transaction Safe'] },
  { code: 'blur()', plugins: [blur()], values: ['Processing Transaction', 'Transaction Safe'] },
  { code: '[slot(), words()]', plugins: [slot(), words()], values: ['Status: Online', 'Status: Away', 'Status: Busy'] },
  { code: 'wave()', plugins: [wave()], values: WAVE },
  {
    code: 'mask()',
    plugins: [mask()],
    duration: 700,
    values: ['The wallet for\neveryday money', 'The wallet for\neveryday savings', 'The account for\nyour savings', 'The account for\nyour whole family'],
  },
  { code: "mask({ cascade: 'line' })", plugins: [mask({ cascade: 'line' })], duration: 700, values: ['Design it.\nBuild it.\nShip it.', 'Plan it.\nMake it.\nLaunch it.'] },
  { code: 'mask({ letters: true })', plugins: [mask({ letters: true })], duration: 700, values: ['SIGN IN', 'SIGN UP', 'LOG IN'] },
  {
    code: "mask({ from: 'auto' })",
    plugins: [mask({ from: 'auto' })],
    duration: 700,
    values: ['Step 1 of 4 · Cart', 'Step 2 of 4 · Details', 'Step 3 of 4 · Payment', 'Step 2 of 4 · Details'],
  },
  { code: 'trend()', plugins: [trend()], values: PRICES },
  { code: 'odometer()', plugins: [odometer()], duration: 700, values: ODOMETER },
  { code: 'words()', plugins: [words()], values: ['Ship it Monday', 'Ship it Tuesday', 'Ship it Thursday', 'Ship it Sunday'] },
  { code: 'inflate()', plugins: [inflate()], values: ['Party time', 'Pop!', "Let's go"] },
  { code: 'caseless()', plugins: [caseless()], values: ['hello world', 'Hello World', 'HELLO WORLD'] },
  { code: 'tokens()', plugins: [tokens()], values: ['src/lib/morph.ts', 'src/lib/plugin.ts', 'src/plugins/blur.ts'] },
  { code: 'ripple()', plugins: [ripple()], values: ['hello world', 'hello there', 'well hello there'] },
  { code: "rows({ key: (line) => line.split(' ')[0] })", plugins: [rows({ key: (line) => line.split(' ')[0]! })], values: standings },
  { code: 'countup()', plugins: [countup()], values: ['$0', '$1,284', '$12,950', '$480'] },
  { code: '[stamp(), words()]', plugins: [stamp(), words()], values: ['Draft', 'Draft Reviewed', 'Draft Reviewed Approved', 'Reviewed Approved Paid'] },
  { code: 'typewriter()', plugins: [typewriter()], values: ['Hello', 'Hello world', 'Goodbye world'] },
  { code: 'roll()', plugins: [roll()], values: ['Monday', 'Tuesday', 'Wednesday'] },
  { code: 'reveal()', plugins: [reveal()], values: ['•••• •••• •••• 4242', '4929 1038 5521 4242'] },
  { code: 'lookalike({ rate: 80 })', plugins: [lookalike({ rate: 80 })], duration: 600, values: ['HACKER', 'H4CK3R', 'HAXOR', 'H4X0R', 'LEET', '1337'] },
  { code: 'scramble()', plugins: [scramble()], duration: 700, values: ['Connecting', 'Connected', 'Signal lost'] },
  { code: 'flap()', plugins: [flap()], duration: 900, values: ['DEPARTING', 'BOARDING', 'DELAYED', 'ON TIME'] },
  { code: 'smoke()', plugins: [smoke()], values: ['Incense', 'Campfire', 'Extinguished'] },
  { code: 'squash()', plugins: [squash()], duration: 700, values: ['Red Green Blue', 'Blue Red Green', 'Green Blue', 'Red Green Blue'] },
  { code: 'neon()', plugins: [neon()], values: ['OPEN', 'CLOSED', 'OPEN LATE'] },
];

/** Plugins compose as upstream's: the order decides who owns a phase. */
const COMPOSED: readonly Look[] = [
  { code: '[classic(), wave()]', plugins: [classic(), wave()], values: WAVE },
  { code: '[wave(), classic()]', plugins: [wave(), classic()], values: WAVE },
  { code: '[mask(), trend()]', plugins: [mask(), trend()], values: PRICES },
  { code: '[odometer(), trend()]', plugins: [odometer(), trend()], duration: 700, values: ODOMETER },
];

/** markStyles over the ranges figure() names: each style rides through the morph. */
const SUBTEXT: readonly Look[] = [
  {
    code: "'figure.point', 'figure.fraction': smaller, lighter",
    plugins: [odometer(), figure()],
    duration: 700,
    values: ['$12,480.52', '$12,519.07', '$12,377.90', '$13,002.41'],
    markStyles: {
      'figure.point': { fontSize: 22, fontWeight: '500', color: muted },
      'figure.fraction': { fontSize: 22, fontWeight: '500', color: muted },
    },
    style: { fontSize: 36, lineHeight: 46 },
  },
  {
    code: "'figure.prefix': coloured currency",
    plugins: [classic(), figure()],
    values: ['€84.20', '€1,284.20', '€12.75'],
    markStyles: { 'figure.prefix': { color: accent } },
    style: { fontSize: 32, lineHeight: 40 },
  },
  {
    code: "'figure.group': grouped thousands",
    plugins: [classic(), figure()],
    values: ['1,284,920', '12,480,115', '984,207'],
    markStyles: { 'figure.group': { color: '#C2C2CA', letterSpacing: 2 } },
    style: { fontSize: 32, lineHeight: 40 },
  },
  {
    code: "'figure.suffix': percent change",
    plugins: [classic(), figure()],
    values: ['+4.18%', '-1.25%', '+12.40%', '+0.92%'],
    markStyles: { 'figure.suffix': { fontSize: 18, fontWeight: '500', color: muted } },
    style: { fontSize: 32, lineHeight: 40 },
  },
];

const LABS: readonly { route: RouteName; label: string; note: string }[] = [
  { route: 'testbench', label: 'Testbench', note: 'torph.dev/testbench’s cases, for checking parity' },
  { route: 'home', label: 'torph.dev, mirrored', note: 'The site’s pages and demos, natively' },
  { route: 'examples', label: 'Examples', note: 'Every site demo, with what each still needs' },
  { route: 'parity', label: 'Parity lab', note: 'Fonts, scripts, wrapping and scaling against the web' },
  { route: 'balance', label: 'Balance', note: 'figure() and fill() on a scrubbed shared value' },
  { route: 'balanceTour', label: 'Balance tour', note: 'The balance, autoplaying' },
  { route: 'benchCountup', label: 'Countup bench', note: 'countup() frame timing' },
  { route: 'lab', label: 'Visual lab', note: 'Driven by tools/motion-compare' },
  { route: 'labApi', label: 'API lab', note: 'Props and callbacks, checked' },
];

/** Steps every `interval` ms while on; holds otherwise. */
function useTick(on: boolean, interval: number) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setTick((t) => t + 1), interval);
    return () => clearInterval(id);
  }, [on, interval]);
  return tick;
}

function Row({ look, tick }: { look: Look; tick: number }) {
  const [taps, setTaps] = useState(0);
  const text = look.values[(taps + tick) % look.values.length]!;
  return (
    <Pressable onPress={() => setTaps((t) => t + 1)} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]} accessibilityRole="button" accessibilityHint="Morphs to the next string">
      <Text style={styles.code}>{look.code}</Text>
      <TextMorph plugins={look.plugins} duration={look.duration} markStyles={look.markStyles} style={[styles.morph, look.style]}>
        {text}
      </TextMorph>
    </Pressable>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.h2}>{title}</Text>
      {note ? <Text style={styles.note}>{note}</Text> : null}
      <View style={styles.list}>{children}</View>
    </View>
  );
}

export function Gallery() {
  const { push } = useRouter();
  const reduced = useReducedMotion();
  const [auto, setAuto] = useState(true);
  const tick = useTick(auto && !reduced, 2200);
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.head}>
        <Text style={styles.h1}>torph-native</Text>
        <Text style={styles.lede}>
          torph’s text morphing, drawn natively on iOS and Android. Tap a row for its next string.
        </Text>
        <View style={styles.toggle}>
          <Text style={styles.toggleLabel}>Cycle automatically</Text>
          <Switch value={auto} onValueChange={setAuto} trackColor={{ true: ink, false: hairline }} />
        </View>
        <Pressable onPress={() => push('testbench')} style={({ pressed }) => [styles.bench, pressed && styles.rowPressed]} accessibilityRole="link">
          <Text style={styles.labLabel}>Testbench ›</Text>
          <Text style={styles.code}>Upstream’s case corpus, case by case, with its controls</Text>
        </Pressable>
      </View>

      <Section title="Looks" note="One per plugin, with torph.dev’s own strings.">
        {LOOKS.map((look) => (
          <Row key={look.code} look={look} tick={tick} />
        ))}
      </Section>

      <Section title="Composition" note="Order decides who owns a phase: wave’s override wins either way; trend adds its flash.">
        {COMPOSED.map((look) => (
          <Row key={look.code} look={look} tick={tick} />
        ))}
      </Section>

      <Section title="Sub-text styles" note="markStyles on the ranges figure() names. Styles hold through every morph.">
        {SUBTEXT.map((look) => (
          <Row key={look.code} look={look} tick={tick} />
        ))}
      </Section>

      <Section title="Labs">
        {LABS.map((lab) => (
          <Pressable key={lab.route} onPress={() => push(lab.route)} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]} accessibilityRole="link">
            <Text style={styles.labLabel}>{lab.label} ›</Text>
            <Text style={styles.code}>{lab.note}</Text>
          </Pressable>
        ))}
      </Section>

      <Text style={styles.credit}>A port of torph by Lochie Axon (github.com/lochie/torph), MIT.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFFFFF' },
  content: { paddingTop: 72, paddingBottom: 64, paddingHorizontal: 20, gap: 36 },
  head: { gap: 12 },
  h1: { fontFamily: 'Inter', fontWeight: '600', fontSize: 28, letterSpacing: -0.4, color: ink },
  lede: { fontFamily: 'Inter', fontWeight: '400', fontSize: 15, lineHeight: 22, color: muted },
  toggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  toggleLabel: { fontFamily: 'Inter', fontWeight: '500', fontSize: 15, color: ink },
  section: { gap: 6 },
  h2: { fontFamily: 'Inter', fontWeight: '600', fontSize: 13, letterSpacing: 0.6, textTransform: 'uppercase', color: ink },
  note: { fontFamily: 'Inter', fontWeight: '400', fontSize: 13, lineHeight: 19, color: muted },
  list: { marginTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: hairline },
  row: { paddingVertical: 16, gap: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: hairline },
  rowPressed: { backgroundColor: '#F7F7F9' },
  code: { fontFamily: 'Inter', fontWeight: '500', fontSize: 12, color: muted },
  morph: { fontFamily: 'Inter', fontWeight: '600', fontSize: 22, lineHeight: 30, color: ink },
  bench: { marginTop: 8, padding: 14, gap: 4, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: hairline },
  labLabel: { fontFamily: 'Inter', fontWeight: '600', fontSize: 17, color: ink },
  credit: { fontFamily: 'Inter', fontWeight: '400', fontSize: 12, color: muted, textAlign: 'center' },
});
