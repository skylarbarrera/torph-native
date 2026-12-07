// Why figure() and markStyles beat separate morphs side by side. Each card toggles between one
// morph with styled parts and the same text split across several morphs in a row.
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type TextStyle } from 'react-native';
import { TextMorph, odometer, type TorphPlugin } from 'react-native-torph-native';
import { figure, type MarkStyleProps } from 'react-native-torph-native/additions';
import { color, font } from '../theme';
import { s } from './kit';

type Marks = Record<string, MarkStyleProps>;
type Value = { text: string; locale?: string };
/** A piece of the split version: its text and its own style. */
type Piece = { text: string; style?: TextStyle };

const base: TextStyle = { fontFamily: font.secondary, fontWeight: '500', fontSize: 28, color: '#ffffff' };
const small: MarkStyleProps = { fontSize: 15, fontWeight: '400', color: color.white(0.5) };
const smallStyle: TextStyle = { fontSize: 15, fontWeight: '400', color: color.white(0.5) };
const CENTS: Marks = { 'figure.point': small, 'figure.fraction': small };
const big: MarkStyleProps = { fontSize: 26, fontWeight: '600', color: '#ffffff' };
const bigStyle: TextStyle = { fontSize: 26, fontWeight: '600', color: '#ffffff' };
const POP: Marks = Object.fromEntries(['prefix', 'whole', 'group', 'point', 'fraction', 'suffix'].map((p) => [`figure.${p}`, big]));
const quiet: TextStyle = { fontSize: 15, color: color.white(0.45) };

/** The whole part and its point-and-fraction, as two pieces (the second empty without a point). */
const dollarsAndCents = (t: string): Piece[] => {
  const at = t.indexOf('.');
  return at < 0 ? [{ text: t }, { text: '', style: smallStyle }] : [{ text: t.slice(0, at) }, { text: t.slice(at), style: smallStyle }];
};

type Example = {
  slug: string;
  title: string;
  caption: string;
  values: Value[];
  marks: Marks;
  style?: TextStyle;
  plugins?: TorphPlugin[];
  split: (text: string) => Piece[];
  narrow?: boolean;
};

const EXAMPLES: Example[] = [
  {
    slug: 'shared-motion',
    title: 'Shared motion',
    caption: 'Balance: as the dollars gain a digit, the cents slide over in the same motion.',
    values: [{ text: '$999.99' }, { text: '$1,000.00' }, { text: '$12,345.67' }],
    marks: CENTS,
    split: dollarsAndCents,
  },
  {
    slug: 'follows-meaning',
    title: 'Styles follow meaning',
    caption: 'Price: the fraction stays the fraction as the value’s length changes.',
    values: [{ text: '$12' }, { text: '$12.5' }, { text: '$1,204.10' }, { text: '$9' }],
    marks: CENTS,
    split: dollarsAndCents,
  },
  {
    slug: 'sign-moves',
    title: 'The sign moves',
    caption: 'Locale: the currency sign goes from front to back and keeps its style.',
    values: [
      { text: '$1,234.56', locale: 'en-US' },
      { text: '1.234,56 €', locale: 'de-DE' },
    ],
    marks: { 'figure.prefix': small, 'figure.suffix': small },
    split: (t) =>
      t.startsWith('$')
        ? [{ text: '$', style: smallStyle }, { text: t.slice(1) }, { text: '', style: smallStyle }]
        : [{ text: '', style: smallStyle }, { text: t.replace(/\s*€$/, '') }, { text: ' €', style: smallStyle }],
  },
  {
    slug: 'one-sentence',
    title: 'One sentence',
    caption: 'Tasks: the figures pop and the words recede, wrapping as one paragraph.',
    values: [{ text: '3 of 12 tasks done' }, { text: '11 of 12 tasks done' }, { text: 'All 12 tasks done' }],
    marks: POP,
    style: quiet,
    narrow: true,
    split: (t) => (t.match(/\d+|\D+/g) ?? []).map((part) => ({ text: part, style: /\d/.test(part) ? bigStyle : quiet })),
  },
  {
    slug: 'any-plugin',
    title: 'Any plugin',
    caption: 'Counter: parts work with every look, here the odometer.',
    values: [{ text: '$9.99' }, { text: '$10.00' }, { text: '$99.99' }, { text: '$100.00' }],
    marks: CENTS,
    plugins: [odometer(), figure()],
    split: dollarsAndCents,
  },
];

function Card({ example }: { example: Example }) {
  const [index, setIndex] = useState(0);
  const [split, setSplit] = useState(false);
  const value = example.values[index]!;
  const plugins = example.plugins ?? [figure()];
  const look = example.plugins ? [odometer()] : undefined;
  const next = () => setIndex((i) => (i + 1) % example.values.length);
  return (
    <View style={p.card} testID={`parts-${example.slug}`}>
      <Text style={p.title}>{example.title}</Text>
      <Text style={p.caption}>{example.caption}</Text>
      <View style={p.toggle}>
        <Toggle id={`parts-${example.slug}-one`} label="One morph" on={!split} onPress={() => setSplit(false)} />
        <Toggle id={`parts-${example.slug}-two`} label="Two morphs" on={split} onPress={() => setSplit(true)} />
      </View>
      <Pressable onPress={next} testID={`parts-${example.slug}-next`} accessibilityRole="button" accessibilityHint="Morphs to the next value" style={[p.stage, example.narrow && p.narrow]}>
        {split ? (
          <View style={p.row}>
            {example.split(value.text).map((piece, i) => (
              <TextMorph key={i} plugins={look} locale={value.locale ?? 'en-US'} style={[base, example.style, piece.style]}>
                {piece.text}
              </TextMorph>
            ))}
          </View>
        ) : (
          <TextMorph plugins={plugins} markStyles={example.marks} locale={value.locale ?? 'en-US'} style={[base, example.style]}>
            {value.text}
          </TextMorph>
        )}
      </Pressable>
      <Text style={p.hint}>Tap the value · {index + 1} / {example.values.length}</Text>
    </View>
  );
}

function Toggle({ id, label, on, onPress }: { id: string; label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} testID={id} style={[p.button, on && p.buttonOn]} accessibilityRole="button">
      <Text style={[p.buttonText, on && p.buttonTextOn]}>{label}</Text>
    </Pressable>
  );
}

function Intro({ children }: { children: ReactNode }) {
  return <Text style={s.description}>{children}</Text>;
}

export function StyledParts() {
  return (
    <View style={p.section}>
      <View style={s.detailHeader}>
        <Text style={s.title}>Styled parts</Text>
        <View style={s.tags}>
          <View style={s.tag}>
            <Text style={s.tagText}>figure</Text>
          </View>
        </View>
      </View>
      <Intro>
        figure() names a number’s parts and markStyles styles each one, in one morph: the parts move together, styles follow meaning, and it stays one accessible value. Toggle each card to compare with separate morphs side by side.
      </Intro>
      {EXAMPLES.map((example) => (
        <Card key={example.slug} example={example} />
      ))}
    </View>
  );
}

const p = StyleSheet.create({
  section: { gap: 14, paddingTop: 24, borderTopWidth: 1, borderTopColor: color.border },
  card: { gap: 8, padding: 14, borderRadius: 14, backgroundColor: color.bodyLight },
  title: { fontFamily: font.secondary, fontWeight: '600', fontSize: 14, color: color.white(0.85) },
  caption: { fontFamily: font.secondary, fontSize: 12, lineHeight: 16, color: color.white(0.5) },
  toggle: { flexDirection: 'row', gap: 8 },
  stage: { minHeight: 64, justifyContent: 'center', paddingVertical: 8 },
  narrow: { width: 190 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' },
  hint: { fontFamily: font.secondary, fontSize: 11, color: color.white(0.35) },
  button: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: color.white(0.08) },
  buttonOn: { backgroundColor: color.white(0.9) },
  buttonText: { fontFamily: font.secondary, fontSize: 12, color: color.white(0.8) },
  buttonTextOn: { color: '#000000' },
});
