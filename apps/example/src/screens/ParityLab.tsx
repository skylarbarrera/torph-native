import { useEffect, useRef, useState } from 'react';
import { Dimensions, Platform, Pressable, Settings, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { TextMorph, figure, type TorphPlugin } from 'react-native-torph-native';
import { local } from '../local';
import { useRouter } from '../router';
import { LAB_HOST } from './Lab';

// 'text' is <Text>; a preset is the native view with that look (at rest it draws the whole text, as <Text>).
type Mode = 'text' | Preset;
type Preset = 'classic' | 'blur' | 'slot' | 'wave' | 'mask' | 'trend' | 'odometer' | 'inflate' | 'caseless' | 'tokens' | 'ripple' | 'rows' | 'countup' | 'stamp' | 'typewriter' | 'roll' | 'reveal' | 'lookalike' | 'scramble' | 'flap' | 'smoke' | 'squash' | 'neon';
const PRESETS: readonly Preset[] = ['classic', 'blur', 'slot', 'wave', 'mask', 'trend', 'odometer', 'inflate', 'caseless', 'tokens', 'ripple', 'rows', 'countup', 'stamp', 'typewriter', 'roll', 'reveal', 'lookalike', 'scramble', 'flap', 'smoke', 'squash', 'neon'];
const isPreset = (m: Mode): m is Preset => (PRESETS as readonly string[]).includes(m);

type Specimen = {
  text: string;
  /** The value morph modes swap to and back. */
  alt: string;
  fontFamily?: string;
  fontSize: number;
  fontWeight?: number;
  lineHeight?: number;
  letterSpacing?: number;
  allowFontScaling?: boolean;
  width?: number;
  marginLeft?: number;
  fontVariant?: TextStyle['fontVariant'];
  /** A case rest.ts also diffs on its own (its row's region), by this name. */
  case?: string;
  /** The figure's fraction styled (markStyles 'figure.fraction'); <Text> nests a <Text> for it. */
  fraction?: TextStyle;
};

// The P0 parity matrix: fonts, tracking, line height, emoji, RTL, joined script, wrap, fractional origin, scaling.
const SPECIMENS: Specimen[] = [
  // A smaller part under a line height: on the line's baseline, as a nested <Text> (not centred on its own).
  { text: '$1,204.42', alt: '$12,345.67', fontFamily: 'Inter', fontSize: 22, lineHeight: 32, fraction: { fontSize: 13, color: '#8a8a8a' }, case: 'marks-lineheight' },
  { text: 'AVATAR Wave Type 1234', alt: 'Wave Type AVATAR 9876', fontSize: 17 },
  { text: 'Processing Transaction', alt: 'Transaction Processed', fontFamily: 'Inter', fontSize: 16, lineHeight: 20, letterSpacing: 0.01 },
  { text: '$1,234.56 Toffee', alt: '$12,345.67 Toffee', fontFamily: 'Inter', fontSize: 28, fontWeight: 600, letterSpacing: -0.09 },
  // A heavy display face: the local one when this machine has it (src/local.ts), else Inter.
  { text: 'Wave fi ffl Ty', alt: 'Ty ffl fi Wave', ...(local.parityFace ?? { fontFamily: 'Inter', fontWeight: 600 }), fontSize: 34 },
  { text: 'Hi 👋🏽 café naïve', alt: 'Bye 👋🏽 naïve café', fontSize: 15 },
  { text: 'שלום עולם', alt: 'עולם שלום', fontSize: 17 },
  { text: 'مرحبا بالعالم', alt: 'بالعالم مرحبا', fontSize: 17 },
  {
    text: 'The quick brown fox jumps over the lazy dog while morphing text',
    alt: 'The lazy dog jumps over the quick brown fox while text is morphing',
    fontFamily: 'Inter',
    fontSize: 16,
    lineHeight: 20,
    width: 220,
  },
  { text: 'Fractional origin AVAWA', alt: 'AVAWA origin Fractional', fontFamily: 'Inter', fontSize: 18, marginLeft: 10.33 },
  // A word that morphs into a similar one splits into letters mid-change.
  { text: 'Processing payment', alt: 'Processed payment', fontFamily: 'Inter', fontSize: 18 },
  {
    text: 'Stress 0123456789 abcdefghijklmnop QRST',
    alt: 'QRST abcdefghijklmnop 9876543210 Stress',
    fontFamily: 'Inter',
    fontSize: 15,
  },
  { text: 'Scaled text', alt: 'Text scaled', fontSize: 17, allowFontScaling: true },
  // upstream's `tabular: true` numbers: tabular-nums (Inter's digits are proportional without it). A family
  // is set, as RN 0.88 Android applies fontVariant only with a family or weight.
  { text: '1,111.11 7,654.32', alt: '7,654.32 1,111.11', fontFamily: 'Inter', fontSize: 20, fontVariant: ['tabular-nums'], case: 'tabular' },
];

const COLOR = '#211d1d';
const SPECIMENS_TOP = 70;

function Row({ s, mode, flipped, onCase }: { s: Specimen; mode: Mode; flipped: boolean; onCase?: (y: number, height: number) => void }) {
  const value = flipped ? s.alt : s.text;
  const style: TextStyle = {
    fontFamily: s.fontFamily,
    fontSize: s.fontSize,
    fontWeight: s.fontWeight ? (String(s.fontWeight) as TextStyle['fontWeight']) : undefined,
    lineHeight: s.lineHeight,
    letterSpacing: s.letterSpacing,
    fontVariant: s.fontVariant,
    color: COLOR,
  };
  // No hidden <Text>: in native modes the view sizes itself through its own shadow node, so any
  // sizing error moves this row and every row below it, and the pixel diff shows it.
  return (
    <View style={[styles.row, { marginLeft: s.marginLeft ?? 0 }]} onLayout={onCase && ((e) => onCase(e.nativeEvent.layout.y, e.nativeEvent.layout.height))}>
      <View style={{ width: s.width, alignSelf: 'flex-start' }}>
        {mode === 'text' ? (
          <Text allowFontScaling={s.allowFontScaling ?? false} style={style}>
            {s.fraction ? value.slice(0, value.lastIndexOf('.') + 1) : value}
            {s.fraction ? <Text style={s.fraction}>{value.slice(value.lastIndexOf('.') + 1)}</Text> : null}
          </Text>
        ) : (
          <TextMorph
            allowFontScaling={s.allowFontScaling ?? false}
            style={style}
            markStyles={s.fraction ? { 'figure.fraction': s.fraction } : undefined}
            plugins={s.fraction ? [{ name: isPreset(mode) ? mode : 'classic', options: {} } as TorphPlugin, figure()] : undefined}
            preset={isPreset(mode) ? mode : 'classic'}
          >
            {value}
          </TextMorph>
        )}
      </View>
    </View>
  );
}

/** The P0 pixel-parity matrix: <Text> against the native view, at rest and morphing. */
export function ParityLab() {
  const [mode, setMode] = useState<Mode>('text');
  const [flipped, setFlipped] = useState(false);
  // `-torphBench YES` (an iOS launch argument, read through NSUserDefaults) runs both morph modes unattended.
  useEffect(() => {
    if (Platform.OS !== 'ios' || !Settings.get('torphBench')) return;
    const timers = [
      setTimeout(() => setMode('classic'), 1500),
      setTimeout(() => setMode('blur'), 9500),
      setTimeout(() => setMode('text'), 17500),
    ];
    return () => timers.forEach(clearTimeout);
  }, []);
  // Under tools/motion-compare/rest.ts: each mode at rest in turn, the host screenshots each.
  const [harness, setHarness] = useState(false);
  const specimens = useRef<{ y: number; height: number } | null>(null);
  // Named cases' rows, in the specimens view (rest.ts diffs each on its own too).
  const cases = useRef<Record<string, { y: number; height: number }>>({});
  useEffect(() => {
    let live = true;
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    (async () => {
      const ping = await fetch(`${LAB_HOST}/ping`).then((r) => r.text()).catch(() => '');
      if (ping !== 'parity' || !live) return;
      setHarness(true);
      // Past any dev banner ("Refreshing…") from Metro, which would sit over the first rows.
      await wait(2500);
      for (const m of ['text', ...PRESETS] as const) {
        setMode(m);
        await wait(1200);
        const { width } = Dimensions.get('window');
        await fetch(`${LAB_HOST}/shot`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ mode: m, platform: Platform.OS, window: width, region: specimens.current, cases: casesOnScreen() }),
        });
      }
      await fetch(`${LAB_HOST}/done`, { method: 'POST', body: JSON.stringify({ platform: Platform.OS }) });
    })();
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (!isPreset(mode) || harness) {
      setFlipped(false);
      return;
    }
    const id = setInterval(() => setFlipped((f) => !f), 1500);
    return () => clearInterval(id);
  }, [mode, harness]);
  // The cases' rows in window coordinates (the specimens view's own y plus the row's).
  const casesOnScreen = () => {
    const base = specimens.current ? specimens.current.y - SPECIMENS_TOP : 0;
    return Object.fromEntries(Object.entries(cases.current).map(([k, r]) => [k, { y: base + r.y, height: r.height }]));
  };
  const { back } = useRouter();
  return (
    <View style={styles.container}>
      <Pressable onPress={back} style={styles.close} hitSlop={10}>
        <Text style={styles.buttonLabel}>‹ Back</Text>
      </Pressable>
      <View
        style={styles.specimens}
        // The rows only, below the padding: the status bar's clock above them changes between shots.
        onLayout={(e) => (specimens.current = { y: e.nativeEvent.layout.y + SPECIMENS_TOP, height: e.nativeEvent.layout.height - SPECIMENS_TOP })}
      >
        {SPECIMENS.map((s, i) => (
          <Row key={i} s={s} mode={mode} flipped={flipped} onCase={s.case ? (y, height) => (cases.current[s.case!] = { y, height }) : undefined} />
        ))}
      </View>
      <View style={styles.bar}>
        {(['text', ...PRESETS] as const).map((m) => (
          <Pressable key={m} testID={`mode-${m}`} onPress={() => setMode(m)} style={styles.button}>
            <Text style={[styles.buttonLabel, m === mode && styles.active]}>{m}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#ffffff' },
  close: { position: 'absolute', top: 28, left: 16, zIndex: 1 },
  // Ends where the mode bar starts: the rows compared (rest.ts) never run under it.
  specimens: { flex: 1, overflow: 'hidden', paddingTop: SPECIMENS_TOP, paddingHorizontal: 16 },
  row: { marginBottom: 10 },
  bar: { paddingTop: 8, marginBottom: 40, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  button: { paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#f1f1f0', borderRadius: 20 },
  buttonLabel: { fontSize: 15, color: '#636161' },
  active: { color: '#211d1d', fontWeight: '600' },
});
