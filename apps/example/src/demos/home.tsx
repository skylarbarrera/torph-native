// The homepage's four cards: site/src/surfaces/demos/{action,copy,rewrite,number}.tsx.
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { TextMorph, blur, mask } from 'react-native-torph-native';
import { Check, Spinner } from '../components';
import { useCycle, useSequence } from '../hooks';
import { color, font, rem } from '../theme';
import { wrap } from './styles';

const ACTION = ['Processing Transaction', 'Transaction Safe'];
// motion's spring { mass: 4, stiffness: 800, damping: 80 }, for the icon swap.
const iconSpring = { mass: 4, stiffness: 800, damping: 80, useNativeDriver: true } as const;

function SwapIcon({ shown, delay, children }: { shown: boolean; delay: number; children: React.ReactNode }) {
  const v = useRef(new Animated.Value(shown ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(v, { toValue: shown ? 1 : 0, delay: shown ? delay : 0, ...iconSpring }).start();
  }, [shown, delay, v]);
  const scale = v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] });
  return <Animated.View style={[StyleSheet.absoluteFill, styles.icon, { opacity: v, transform: [{ scale }] }]}>{children}</Animated.View>;
}

export function ExampleAction() {
  const index = useCycle(ACTION.length, 2000);
  return (
    <View style={styles.action}>
      <View style={styles.iconWrapper}>
        <SwapIcon shown={index === 0} delay={100}>
          <Spinner size={21} />
        </SwapIcon>
        <SwapIcon shown={index === 1} delay={100}>
          <Check size={21} />
        </SwapIcon>
      </View>
      <TextMorph style={styles.actionLabel} duration={600} ease="cubic-bezier(0.41, 1.03, 0.6, 1.03)">
        {ACTION[index]}
      </TextMorph>
    </View>
  );
}

const COPY = ['Copy', 'Copied'];
const MASK = [mask()];
// components/speech-bubble: word by word, well spread.
const BUBBLE = [mask({ stagger: 700 })];
const BLUR = [blur()];

/** The corner of a code block, with its Copy control, peeking into the card. */
export function ExampleCopy() {
  const index = useCycle(COPY.length, 2000);
  const [card, setCard] = useState<{ w: number; h: number } | null>(null);
  const onLayout = (e: LayoutChangeEvent) => setCard({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });
  // card.module.scss .codeblock: inset 0, right -5.5rem, top -2.5rem, then translate(-50%, 50%).
  const box = card && { w: card.w + rem(5.5), h: card.h + rem(2.5) };
  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout}>
      {card && box && (
        <View style={[styles.codeblock, { width: box.w, height: box.h, left: -box.w / 2, top: -rem(2.5) + box.h / 2 }]}>
          <TextMorph plugins={BLUR} style={styles.copyLabel}>
            {COPY[index]}
          </TextMorph>
        </View>
      )}
    </View>
  );
}

const REWRITE = [
  { tone: 'Direct', body: 'Running late, be there soon.' },
  { tone: 'Friendly', body: "Running a bit behind, I'll be there soon." },
  { tone: 'Professional', body: "I'm running a little behind, should be there soon." },
];

/** components/speech-bubble, tail on the right. */
export function SpeechBubble({ message }: { message: string }) {
  return (
    <View style={styles.bubble}>
      <TextMorph style={styles.bubbleText} plugins={BUBBLE}>
        {wrap(message, 24)}
      </TextMorph>
      <View style={[styles.tail, { right: -5, bottom: -1, width: 12, height: 12 }]} />
      <View style={[styles.tail, { right: -11, bottom: -5, width: 6, height: 6 }]} />
    </View>
  );
}

export function ExampleRewrite() {
  const index = useCycle(REWRITE.length, 2400);
  const state = REWRITE[index]!;
  return (
    <View style={styles.rewrite}>
      <SpeechBubble message={state.body} />
      <View style={styles.tone}>
        <Text style={styles.sparkle}>✦</Text>
        <TextMorph style={styles.toneText} plugins={MASK}>
          {state.tone}
        </TextMorph>
      </View>
    </View>
  );
}

const NUMBER = [
  { value: '$', cursor: 1, delay: 0 },
  { value: '$2', cursor: 2, delay: 150 },
  { value: '$20', cursor: 3, delay: 1200 },
  { value: '$20', cursor: 3, delay: 1800 },
  { value: '$20', cursor: 1, delay: 200 },
  { value: '$420', cursor: 2, delay: 400 },
  { value: '$4,020', cursor: 4, delay: 1800 },
  { value: '$420', cursor: 2, delay: 400 },
  { value: '$4.20', cursor: 3, delay: 400 },
  { value: '$4.20', cursor: 3, delay: 1800 },
  { value: '$4.20', cursor: 5, delay: 1800 },
  { value: '$4.2', cursor: 4, delay: 200 },
  { value: '$4', cursor: 2, delay: 200 },
  { value: '$', cursor: 1, delay: 200 },
] as const;

/** An amount typed in place. The caret sits after the typed prefix, measured by an unseen <Text>. */
export function ExampleNumber() {
  const step = useSequence(NUMBER);
  const left = useRef(new Animated.Value(0)).current;
  const blink = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 1, duration: 0, useNativeDriver: true }),
        Animated.delay(500),
        Animated.timing(blink, { toValue: 0, duration: 0, useNativeDriver: true }),
        Animated.delay(500),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [blink]);
  const onPrefix = (e: LayoutChangeEvent) =>
    Animated.timing(left, { toValue: e.nativeEvent.layout.width, duration: 300, easing: Easing.bezier(0.25, 0.1, 0.25, 1), useNativeDriver: true }).start();
  return (
    <View style={styles.number}>
      <View>
        <TextMorph style={styles.numberText} cursorIndex={step.cursor}>
          {step.value}
        </TextMorph>
        <Text style={[styles.numberText, styles.measure]} onLayout={onPrefix}>
          {step.value.slice(0, step.cursor)}
        </Text>
        <Animated.View style={[styles.cursor, { opacity: blink, transform: [{ translateX: left }] }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  action: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingRight: 24, paddingLeft: 18, borderRadius: 999, backgroundColor: color.bodyLight, overflow: 'hidden' },
  actionLabel: { fontFamily: font.secondary, fontSize: 16, fontWeight: '500', color: color.white },
  iconWrapper: { width: 24, height: 24 },
  icon: { alignItems: 'center', justifyContent: 'center' },
  codeblock: { position: 'absolute', alignItems: 'flex-end', paddingVertical: 10, paddingHorizontal: 16, borderTopWidth: 1, borderRightWidth: 1, borderColor: color.bodyLight, borderTopRightRadius: 12 },
  copyLabel: { fontFamily: font.secondary, fontSize: 16, fontWeight: '500', color: color.white },
  rewrite: { alignItems: 'flex-end', justifyContent: 'flex-end', gap: 8, height: rem(6.75) },
  bubble: { paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, backgroundColor: color.border },
  bubbleText: { fontFamily: font.secondary, fontSize: 13, fontWeight: '500', lineHeight: 13 * 1.55, color: color.white },
  tail: { position: 'absolute', borderRadius: 99, backgroundColor: color.border },
  tone: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 2 },
  sparkle: { fontSize: 11, color: color.primary },
  toneText: { fontFamily: font.secondary, fontSize: 12, fontWeight: '500', color: color.muted },
  number: { position: 'absolute', top: rem(1), left: rem(1.5), right: rem(1.5), bottom: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, paddingBottom: rem(1), borderTopLeftRadius: rem(2), borderTopRightRadius: rem(2), borderWidth: 1, borderBottomWidth: 0, borderColor: color.bodyLight },
  numberText: { fontFamily: font.secondary, fontSize: 40, fontWeight: '600', color: color.white },
  measure: { position: 'absolute', left: 0, top: 0, opacity: 0 },
  cursor: { position: 'absolute', left: 0, top: '50%', marginTop: -19, width: 1, height: 38, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.3)' },
});
