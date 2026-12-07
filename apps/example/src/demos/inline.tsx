// The examples page's small previews: site/src/surfaces/demos/{text,interface,numbers}.tsx.
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { TextMorph, mask, odometer, trend } from 'react-native-torph-native';

const MASK = [mask()];
const TREND = [trend()];
const ROLL = [odometer()];
import { useCycle, useReducedMotion } from '../hooks';
import { color, rem } from '../theme';
import { SPRING, s, wrap } from './styles';

// ── text.tsx ──

const INSTALL = ['npm i torph', 'pnpm add torph', 'yarn add torph', 'bun add torph'];
export function Install() {
  const index = useCycle(INSTALL.length, 1600);
  return (
    <View style={s.row}>
      <Text style={[s.stage, s.stageSmall, s.mono, s.prompt]}>{'$ '}</Text>
      <TextMorph style={[s.stage, s.stageSmall, s.mono]}>{INSTALL[index]}</TextMorph>
    </View>
  );
}

const VERSIONS = ['v1.2.3', 'v1.3.0', 'v2.0.0', 'v2.0.1'];
export function Versions() {
  const index = useCycle(VERSIONS.length, 1400);
  return (
    <TextMorph style={[s.stage, s.mono]} plugins={MASK}>
      {VERSIONS[index]}
    </TextMorph>
  );
}

// Fixed saturation and lightness, so the swatches move hue alone.
const hex = (hue: number) => {
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    const c = 0.5 - 0.35 * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).toUpperCase().padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
};
export function HexColour() {
  const [hue, setHue] = useState(0);
  const value = hex(hue);
  return (
    <View style={s.driven}>
      <TextMorph style={[s.stage, s.mono, { color: value }]}>{value}</TextMorph>
      <View style={styles.swatches}>
        {Array.from({ length: 12 }, (_, i) => {
          const h = i * 30;
          return <Pressable key={h} onPress={() => setHue(h)} style={[styles.swatch, { backgroundColor: hex(h) }, hue === h && styles.swatchActive]} />;
        })}
      </View>
    </View>
  );
}

const GLUED = ['819K', '990K', '9.9M', '19.4M'];
const SPACED = ['910 KB', '1.2 MB', '12 MB', '1.25 GB'];
export function Units() {
  const index = useCycle(4, 1600);
  return (
    <View style={s.split}>
      <TextMorph style={s.stage}>{GLUED[index]}</TextMorph>
      <Text style={[s.stage, { color: color.text }]}>–</Text>
      <TextMorph style={s.stage}>{SPACED[index]}</TextMorph>
    </View>
  );
}

// ── interface.tsx ──

const RESULTS = [
  { shown: 24, total: 1208 },
  { shown: 24, total: 986 },
  { shown: 12, total: 986 },
  { shown: 12, total: 47 },
];
export function ResultsSummary() {
  const index = useCycle(RESULTS.length, 2000);
  const { shown, total } = RESULTS[index]!;
  return (
    <TextMorph style={[s.stage, s.stageSmall]} ease={SPRING}>
      {`Showing ${shown} of ${total.toLocaleString('en')} results`}
    </TextMorph>
  );
}

const WALLET = ['Connect wallet', 'Connecting…', '0xd55a…d2685', 'lochie.eth'];
export function Wallet() {
  const index = useCycle(WALLET.length, 1800);
  return (
    <View style={s.chip}>
      {index >= 2 && <Image source={{ uri: 'https://lochie.me/avatar.jpg' }} style={styles.avatar} />}
      <TextMorph style={s.chipText}>{WALLET[index]}</TextMorph>
    </View>
  );
}

const FILTERS = ['All Markets', 'Markets (1)', 'Markets (2)', 'Markets (3)'];
export function Filters() {
  const index = useCycle(FILTERS.length, 1500);
  return (
    <View style={s.chip}>
      <TextMorph style={s.chipText}>{FILTERS[index]}</TextMorph>
    </View>
  );
}

// Left to right and right to left, joined scripts and none.
const GREETINGS = ['Hello', 'Bonjour', 'مرحبا', 'Привет', 'שלום', 'こんにちは', 'नमस्ते'];
export function Greetings() {
  const index = useCycle(GREETINGS.length, 1800);
  return (
    <View style={s.chip}>
      <TextMorph style={s.chipText}>{GREETINGS[index]}</TextMorph>
    </View>
  );
}

const AGO = ['just now', '1 min ago', '2 mins ago', '3 mins ago', '10 mins ago', '1 hour ago'];
export function RelativeTime() {
  const index = useCycle(AGO.length, 1600);
  return (
    <View style={s.row}>
      <Text style={[s.stage, s.stageSmall]}>Edited </Text>
      <TextMorph style={[s.stage, s.stageSmall]}>{AGO[index]}</TextMorph>
    </View>
  );
}

const STREAM =
  'The capital of Australia is Canberra, which sits in the Australian Capital Territory between Sydney and Melbourne. It was chosen in 1908 as a compromise between the two rival cities, and Walter Burley Griffin and Marion Mahony Griffin won the competition to design it. Their plan set the city around a lake and a grid of axes and circles, and today it holds Parliament House, the High Court, and the National Gallery.';
const STREAM_WORDS = STREAM.split(' ');
export function Streaming() {
  const [count, setCount] = useState(1);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    const done = count >= STREAM_WORDS.length;
    const id = setTimeout(() => setCount((n) => (done ? 1 : n + 1)), done ? 2400 : 110);
    return () => clearTimeout(id);
  }, [count, reduced]);
  const shown = reduced ? STREAM_WORDS.length : count;
  return (
    <View style={s.prose}>
      <TextMorph style={s.proseText} plugins={MASK}>
        {wrap(STREAM_WORDS.slice(0, shown).join(' '), 28)}
      </TextMorph>
    </View>
  );
}

// ── numbers.tsx ──

const DELTAS = ['+2.4%', '−0.8%', '+11.2%', '0.0%', '−13.6%'];
export function Delta() {
  const index = useCycle(DELTAS.length, 1600);
  return (
    <View style={s.badge}>
      <TextMorph style={s.badgeText} ease={SPRING} plugins={TREND}>
        {DELTAS[index]}
      </TextMorph>
    </View>
  );
}

const CURRENCIES = ['$99.00', '€99.00', '£99.00', '¥99.00'];
export function CurrencySwap() {
  const index = useCycle(CURRENCIES.length, 1400);
  return <TextMorph style={[s.stage, s.stageLarge]}>{CURRENCIES[index]}</TextMorph>;
}

const DIMENSIONS = ['320 × 240', '640 × 480', '1280 × 720', '1920 × 1080'];
export function Dimensions() {
  const index = useCycle(DIMENSIONS.length, 1600);
  return (
    <TextMorph style={s.stage} ease={SPRING}>
      {DIMENSIONS[index]}
    </TextMorph>
  );
}

const DEPOSIT = 1204.42172398;
const PER_SECOND = (DEPOSIT * 0.0418) / 31_536_000;
const money = (v: number) => v.toLocaleString('en', { minimumFractionDigits: 8, maximumFractionDigits: 8 });
export function Earned() {
  const [earned, setEarned] = useState(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    const started = Date.now();
    const id = setInterval(() => setEarned(((Date.now() - started) / 1000) * PER_SECOND), 1000);
    return () => clearInterval(id);
  }, [reduced]);
  return (
    <View style={s.splitItem}>
      <TextMorph style={s.stage} duration={950} ease="cubic-bezier(0.42, 0, 0.58, 1)" plugins={ROLL}>
        {`$${money(DEPOSIT + earned)}`}
      </TextMorph>
      <Text style={s.caption}>4.18% APY · accruing every second</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  swatches: { flexDirection: 'row', flexWrap: 'wrap', width: rem(1.75) * 4 + rem(0.5) * 3, gap: rem(0.5) },
  swatch: { width: rem(1.75), height: rem(1.75), borderRadius: 999 },
  swatchActive: { borderWidth: 2, borderColor: color.white },
  avatar: { width: 20, height: 20, borderRadius: 10 },
});
