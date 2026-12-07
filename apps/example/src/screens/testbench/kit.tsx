// What the testbench's demos share (site/src/surfaces/testbench/config.ts, scrubber.tsx and the
// controls in index.tsx), natively: the option tables, chips, a slider, the scrubber and the styles.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View, type TextStyle } from 'react-native';
import type { TextMorphHandle } from 'react-native-torph-native';
import { font } from '../../theme';

export const ink = '#111114';
export const muted = '#8A8A93';
export const hairline = '#ECECF0';
export const soft = '#F4F4F7';
export const passColor = '#1F9D55';
export const failColor = '#D93025';
export const ghostColor = 'rgba(217, 48, 37, 0.55)';

// config.ts (DEFAULT_TEXT_MORPH_OPTIONS: 400ms, torph's ease).
export const SPEEDS = { default: 400, slow: 3000, fast: 150 } as const;
export type Speed = keyof typeof SPEEDS;
export const EASINGS = { default: 'cubic-bezier(0.19, 1, 0.22, 1)', spring: { stiffness: 200, damping: 20, mass: 1 }, linear: 'linear' } as const;
export type EasingKey = keyof typeof EASINGS;
export const ALIGNS = ['left', 'center', 'right'] as const;
export type Align = (typeof ALIGNS)[number];
export const LOCALES = ['en', 'de-DE', 'en-IN'] as const;
export type Locale = (typeof LOCALES)[number];
export const DECIMALS = { auto: undefined, '0': 0, '2': 2 } as const;
export type DecimalsKey = keyof typeof DECIMALS;

/**
 * kerning-demo.tsx's FONTS, with the fonts this app bundles: Inter, the site's SN Pro and the
 * system face. Playfair Display isn't bundled, so its ligature row is skipped.
 */
export const FONTS = { inter: font.primary, site: font.secondary, system: undefined } as const;
export type FontKey = keyof typeof FONTS;

export type TextShared = { speed: Speed; easing: EasingKey; align: Align };
export type NumberShared = TextShared & { locale: Locale; decimals: DecimalsKey; tabular?: boolean };

/**
 * The toolbar's tabular toggle (font-variant-numeric: tabular-nums), as <Text> takes it. Android
 * applies fontVariant only with a fontFamily or fontWeight set; every morph style here sets both.
 */
export const tabularStyle = (on?: boolean): TextStyle => (on ? { fontVariant: ['tabular-nums'] } : {});

export const justifyOf = (align: Align) => (align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center');

/** The decimal separator `locale` writes (torph's decimalSeparator). */
export const decimalSeparatorOf = (locale: string) => {
  const s = (1.5).toLocaleString(locale);
  return s.length === 3 ? s[1]! : '.';
};

export function Chips<T extends string>({ options, value, onChange, label }: { options: readonly T[]; value: T; onChange: (v: T) => void; label?: (v: T) => string }) {
  return (
    <View style={s.group}>
      {options.map((o) => (
        <Pressable key={o} onPress={() => onChange(o)} style={[s.chip, o === value && s.chipActive]} accessibilityState={{ selected: o === value }}>
          <Text style={[s.chipText, o === value && s.chipTextActive]}>{label ? label(o) : o}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Toggle({ on, label, onPress, disabled }: { on: boolean; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[s.chip, on && s.chipActive, disabled && s.disabled]} accessibilityState={{ selected: on, disabled }}>
      <Text style={[s.chipText, on && s.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

export function Primary({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={s.primary}>
      <Text style={s.primaryText}>{label}</Text>
    </Pressable>
  );
}

/** `<input type="range">`: drag along the track; the value shows beside it. */
export function Slider({ min, max, step, value, onChange, format, label }: { min: number; max: number; step: number; value: number; onChange: (v: number) => void; format?: (v: number) => string; label: string }) {
  const width = useRef(1);
  const start = useRef(0);
  const latest = useRef(onChange);
  latest.current = onChange;
  const pick = useCallback(
    (x: number) => {
      const f = Math.min(1, Math.max(0, x / width.current));
      const v = min + Math.round((f * (max - min)) / step) * step;
      latest.current(Number(v.toFixed(6)));
    },
    [min, max, step],
  );
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          start.current = e.nativeEvent.locationX;
          pick(start.current);
        },
        onPanResponderMove: (_, g) => pick(start.current + g.dx),
      }),
    [pick],
  );
  const f = (Math.min(max, Math.max(min, value)) - min) / (max - min || 1);
  return (
    <View style={s.sliderRow}>
      <View
        style={s.slider}
        onLayout={(e) => (width.current = Math.max(1, e.nativeEvent.layout.width))}
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value }}
        {...pan.panHandlers}
      >
        <View pointerEvents="none" style={s.track} />
        <View pointerEvents="none" style={[s.fill, { width: `${f * 100}%` }]} />
        <View pointerEvents="none" style={[s.thumb, { left: `${f * 100}%` }]} />
      </View>
      <Text style={s.code}>{format ? format(value) : String(value)}</Text>
    </View>
  );
}

/** Refs for every TextMorph a demo scrubs, and one call that seeks them all. */
export function useMorphRefs() {
  const refs = useRef<(TextMorphHandle | null)[]>([]);
  const at = useCallback((i: number) => (h: TextMorphHandle | null) => {
    refs.current[i] = h;
  }, []);
  const seek = useCallback((ms: number) => refs.current.forEach((h) => h?.seek(ms)), []);
  return { at, seek };
}

/**
 * scrubber.tsx, through TextMorph's public `seek(ms)`: on, each new morph (a new `resetKey`) is held
 * at its start and the slider walks it from a to b; off, the live clock resumes and every morph
 * plays on to its end.
 */
export function Scrubber({ seek, duration, resetKey }: { seek: (ms: number) => void; duration: number; resetKey: unknown }) {
  const [on, setOn] = useState(false);
  const [time, setTime] = useState(0);
  useEffect(() => {
    if (!on) return;
    setTime(0);
    seek(0);
  }, [on, resetKey, seek]);
  useEffect(() => {
    if (!on) return;
    return () => seek(NaN);
  }, [on, seek]);
  const scrub = (t: number) => {
    setTime(t);
    seek(t);
  };
  return (
    <>
      <Toggle on={on} label="Scrub" onPress={() => setOn((o) => !o)} />
      {on && <Slider label="Time into the morph" min={0} max={duration} step={1} value={Math.min(time, duration)} onChange={scrub} format={(t) => `${Math.round(t)}ms`} />}
    </>
  );
}

/** A check row: a verdict, a name and its detail. `null` verdict is pending. */
export function CheckRow({ verdict, name, detail }: { verdict: 'PASS' | 'FAIL' | 'INFO' | null; name: string; detail: string }) {
  const color = verdict === 'PASS' ? passColor : verdict === 'FAIL' ? failColor : muted;
  return (
    <View style={s.checkRow}>
      <Text style={[s.verdict, { color }]}>{verdict ?? '…'}</Text>
      <Text style={s.checkName}>{name}</Text>
      <Text style={s.checkDetail}>{detail}</Text>
    </View>
  );
}

/** A demo's frame: title, description, then its stage and bar. */
export function Demo({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <View style={s.detail}>
      <Text style={s.title}>{title}</Text>
      <Text style={s.description}>{description}</Text>
      {children}
    </View>
  );
}

/** What can't be done natively, said once in the screen. */
export function Skipped({ children }: { children: string }) {
  return <Text style={s.skipped}>Skipped: {children}</Text>;
}

export const morphText: TextStyle = { fontFamily: font.primary, fontWeight: '500', fontSize: 28, lineHeight: 36, color: ink };

export const s = StyleSheet.create({
  detail: { gap: 10, paddingVertical: 16, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: hairline },
  title: { fontFamily: font.primary, fontWeight: '600', fontSize: 18, color: ink },
  description: { fontFamily: font.primary, fontWeight: '400', fontSize: 14, lineHeight: 20, color: muted },
  skipped: { fontFamily: font.primary, fontWeight: '400', fontSize: 12, lineHeight: 17, color: muted, fontStyle: 'italic' },
  stage: { minHeight: 120, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 20, borderRadius: 12, backgroundColor: soft },
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  group: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: soft },
  chipActive: { backgroundColor: ink },
  chipText: { fontFamily: font.primary, fontWeight: '500', fontSize: 13, color: ink },
  chipTextActive: { color: '#FFFFFF' },
  disabled: { opacity: 0.4 },
  primary: { paddingVertical: 7, paddingHorizontal: 16, borderRadius: 999, backgroundColor: ink },
  primaryText: { fontFamily: font.primary, fontWeight: '600', fontSize: 13, color: '#FFFFFF' },
  input: { fontFamily: font.primary, fontSize: 15, color: ink, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, backgroundColor: soft },
  label: { fontFamily: font.primary, fontWeight: '500', fontSize: 12, color: muted },
  code: { fontFamily: font.mono, fontSize: 12, color: muted, minWidth: 52 },
  sliderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexGrow: 1, minWidth: 180 },
  slider: { flex: 1, height: 28, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: hairline },
  fill: { position: 'absolute', left: 0, height: 4, borderRadius: 2, backgroundColor: ink },
  thumb: { position: 'absolute', width: 16, height: 16, marginLeft: -8, borderRadius: 8, backgroundColor: ink },
  checks: { gap: 6 },
  checkRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  verdict: { fontFamily: font.primary, fontWeight: '700', fontSize: 12, width: 36 },
  checkName: { fontFamily: font.primary, fontWeight: '600', fontSize: 12, color: ink, width: 72 },
  checkDetail: { flex: 1, fontFamily: font.primary, fontWeight: '400', fontSize: 12, lineHeight: 17, color: muted },
});
