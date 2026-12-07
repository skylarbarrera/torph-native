// The App home balance, built from torph-native's plugins: counter for the motion, the
// figure marker for the smaller cents, fill for the "future" gradient. Scrub the chart to see the
// value follow your finger from the UI thread's shared value (shift mode, as the app scrubs).
import { useEffect, useMemo, useRef, useState } from 'react';
import { LogBox, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { TextMorph, counter, figure, fill, type MarkStyleProps } from 'react-native-torph-native';
import { brandFont } from '../local';

// The app's display face when this machine has it (src/local.ts), else Inter.
const FONT = brandFont;
// The app's prominent font configuration: 64pt digits, 44pt from the decimal point on.
const CENTS: Record<string, MarkStyleProps> = { 'figure.point': { fontSize: 44 }, 'figure.fraction': { fontSize: 44 } };
const FUTURE = ['#7B61FF', '#3AD1FF'];
const money = (v: number) => `$${v.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// A month of balances to scrub through: deposits, a withdrawal, interest in between.
const HISTORY = (() => {
  const out: number[] = [];
  let v = 812.4;
  for (let i = 0; i < 32; i++) {
    v += i === 6 ? 250 : i === 14 ? 400 : i === 21 ? -180 : i === 27 ? 30 : v * 0.0011;
    out.push(Math.round(v * 100) / 100);
  }
  return out;
})();
const APY = 0.0418;

export function Balance({ autoplay = false }: { autoplay?: boolean }) {
  const [live, setLive] = useState(HISTORY[HISTORY.length - 1]!);
  const [earned, setEarned] = useState(12.3456);
  const [future, setFuture] = useState(false);
  const [scrubbing, setScrubbing] = useState<number | null>(null);
  const [caption, setCaption] = useState('Balance');
  // How the hero follows a scrub: snap (the Android app: no motion while dragging) or shift
  // (the iOS app: digits swap, places slide).
  const [scrubStyle, setScrubStyle] = useState<'none' | 'shift'>('none');
  // What the hero shows, written from the UI thread while scrubbing (no React render per move).
  const shown = useSharedValue(money(live));
  const chartWidth = useRef(1);

  // Interest ticks in every second, the way the app's earned counter does.
  useEffect(() => {
    const id = setInterval(() => setEarned((e) => e + live * (APY / 365 / 24 / 3600)), 1000);
    return () => clearInterval(id);
  }, [live]);
  useEffect(() => {
    if (scrubbing === null) shown.value = money(future ? live * (1 + APY) ** 5 : live);
  }, [live, future, scrubbing, shown]);

  const scrubTo = (x: number) => {
    const i = Math.max(0, Math.min(HISTORY.length - 1, Math.floor((x / chartWidth.current) * HISTORY.length)));
    setScrubbing(i);
    shown.value = money(HISTORY[i]!);
  };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => scrubTo(e.nativeEvent.locationX),
        onPanResponderMove: (e) => scrubTo(e.nativeEvent.locationX),
        onPanResponderRelease: () => setScrubbing(null),
        onPanResponderTerminate: () => setScrubbing(null),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // The tour for a recording: deposit, withdraw, scrub the chart, look ahead.
  useEffect(() => {
    if (!autoplay) return;
    let cancelled = false;
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    (async () => {
      for (let round = 0; round < 2 && !cancelled; round++) {
      const step = async (label: string, run: () => void, after = 1600) => {
        if (cancelled) return;
        setCaption(label);
        run();
        await wait(after);
      };
      await wait(1200);
      await step('Deposit $250', () => setLive((v) => Math.round((v + 250) * 100) / 100));
      await step('Deposit $1,000', () => setLive((v) => Math.round((v + 1000) * 100) / 100));
      await step('Withdraw $987.55', () => setLive((v) => Math.round((v - 987.55) * 100) / 100));
      setCaption('Scrubbing the chart');
      for (let i = HISTORY.length - 1; i >= 0 && !cancelled; i--) {
        scrubTo((i + 0.5) * (chartWidth.current / HISTORY.length));
        await wait(70);
      }
      for (let i = 0; i < HISTORY.length && !cancelled; i++) {
        scrubTo((i + 0.5) * (chartWidth.current / HISTORY.length));
        await wait(45);
      }
      setScrubbing(null);
      await wait(1400);
      await step('Future: 5 years at 4.18%', () => setFuture(true), 3200);
      await step('Back to today', () => setFuture(false), 2000);
      setCaption('Balance');
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoplay]);

  // The app's modes: .roll for a new balance; while scrubbing, snap or shift.
  const plugins = useMemo(
    () => [counter({ mode: scrubbing === null ? 'roll' : scrubStyle }), figure(), ...(future ? [fill({ colors: FUTURE })] : [])],
    [scrubbing === null, future, scrubStyle], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const max = Math.max(...HISTORY), min = Math.min(...HISTORY);

  return (
    <View style={styles.screen}>
      <Text style={styles.caption}>{scrubbing === null ? caption : `Day ${scrubbing + 1}`}</Text>
      <TextMorph value={shown} plugins={plugins} markStyles={CENTS} allowFontScaling={false} style={[styles.hero, FONT]} />
      <View style={styles.earnedRow}>
        <TextMorph plugins={EARNED} allowFontScaling={false} style={[styles.earned, FONT]}>
          {`+$${earned.toFixed(6)}`}
        </TextMorph>
        <Text style={styles.earnedLabel}> earned</Text>
      </View>
      <View style={styles.chart} onLayout={(e) => (chartWidth.current = e.nativeEvent.layout.width)} {...pan.panHandlers}>
        {HISTORY.map((v, i) => (
          <View
            key={i}
            style={[
              styles.bar,
              { height: 20 + ((v - min) / (max - min)) * 100 },
              scrubbing === i && styles.barActive,
              future && styles.barFuture,
            ]}
          />
        ))}
      </View>
      <Pressable onPress={() => setScrubStyle((m) => (m === 'none' ? 'shift' : 'none'))} hitSlop={8}>
        <Text style={styles.hint}>
          Drag across the chart to scrub · <Text style={styles.toggle}>{scrubStyle === 'none' ? 'Snap (Android app)' : 'Shift (iOS app)'}</Text>
        </Text>
      </Pressable>
      <View style={styles.buttons}>
        <Button label="+ $250" onPress={() => setLive((v) => Math.round((v + 250) * 100) / 100)} />
        <Button label="− $1,000" onPress={() => setLive((v) => Math.max(0, Math.round((v - 1000) * 100) / 100))} />
        <Button label={future ? 'Today' : 'Future'} onPress={() => setFuture((f) => !f)} />
      </View>
    </View>
  );
}

// The earned counter rolls with the value, wrapping, as the app's live interest tick does.
const EARNED = [counter({ mode: 'direction' })];

function Button({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.button, pressed && { opacity: 0.6 }]}>
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

/** The tour, for recordings: dev-mode warning toasts would cover the screen. */
export function BalanceTour() {
  useEffect(() => LogBox.ignoreAllLogs(true), []);
  return <Balance autoplay />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFFFF', alignItems: 'center', paddingTop: 96 },
  caption: { fontSize: 15, color: '#8A8F98', marginBottom: 8, fontWeight: '500' },
  hero: { width: '100%', textAlign: 'center', fontSize: 64, color: '#0B0B0F' },
  earnedRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 4 },
  earned: { fontSize: 18, color: '#1E9E5A' },
  earnedLabel: { fontSize: 15, color: '#8A8F98' },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 140, marginTop: 40, paddingHorizontal: 20, width: '100%' },
  bar: { flex: 1, borderRadius: 3, backgroundColor: '#E3E5EA' },
  barActive: { backgroundColor: '#0B0B0F' },
  barFuture: { backgroundColor: '#C9C2FF' },
  hint: { fontSize: 13, color: '#B0B4BB', marginTop: 12 },
  toggle: { color: '#6B5BFF', fontWeight: '600' },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 28 },
  button: { paddingVertical: 12, paddingHorizontal: 18, borderRadius: 999, backgroundColor: '#F1F2F5' },
  buttonText: { fontSize: 16, fontWeight: '600', color: '#0B0B0F' },
});
