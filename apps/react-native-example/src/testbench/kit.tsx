// The testbench's shared pieces: styles.module.scss as React Native styles, its buttons, the
// scrubber (scrubber.tsx) and a range slider.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View, type TextStyle } from 'react-native';
import type { TextMorphHandle } from 'react-native-torph-native';
import { color, font } from '../theme';
import type { Align, DecimalsKey, EasingKey, Locale, Speed } from './config';

export * from './config';
export { decimalSeparator as decimalSeparatorOf } from './tests';

export const ink = color.white(0.9);
export const muted = color.white(0.35);
export const hairline = color.white(0.08);
export const soft = color.bodyLight;
export const passColor = color.pass;
export const failColor = color.fail;
export const ghostColor = color.fail;

/** kerning-demo.tsx's fonts, as bundled here: Inter, SN Pro and the system face. */
export const FONTS = { inter: font.primary, 'sn pro': font.secondary, system: undefined } as const;
export type FontKey = keyof typeof FONTS;

export type TextShared = { speed: Speed; easing: EasingKey; align: Align };
export type NumberShared = TextShared & { locale: Locale; decimals: DecimalsKey; tabular?: boolean };

/** font-variant-numeric: tabular-nums. Android applies it only with a family or weight set. */
export const tabularStyle = (on?: boolean): TextStyle => (on ? { fontVariant: ['tabular-nums'] } : {});

export const justifyOf = (align: Align) => (align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center');

/** `.btn` in a `.group`: one segmented control. */
export function Chips<T extends string>({ options, value, onChange, label }: { options: readonly T[]; value: T; onChange: (v: T) => void; label?: (v: T) => string }) {
  return (
    <View style={s.group}>
      {options.map((o, i) => (
        <Pressable
          key={o}
          onPress={() => onChange(o)}
          style={[s.btn, i > 0 && s.btnSeparated, o === value && s.btnActive]}
          accessibilityRole="button"
          accessibilityState={{ selected: o === value }}
        >
          <Text style={[s.btnText, o === value && s.btnTextActive]}>{label ? label(o) : o}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** A lone `.btn`, `.btnActive` while on. */
export function Toggle({ on, label, onPress, disabled }: { on: boolean; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[s.btn, s.btnAlone, on && s.btnActive, disabled && s.disabled]}
      accessibilityRole="button"
      accessibilityState={{ selected: on, disabled }}
    >
      <Text style={[s.btnText, on && s.btnTextActive]}>{label}</Text>
    </Pressable>
  );
}

/** `.primaryBtn`. */
export function Primary({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.primary, pressed && { transform: [{ scale: 0.97 }] }]} accessibilityRole="button">
      <Text style={s.primaryText}>{label}</Text>
    </Pressable>
  );
}

/** `.pass` / `.fail` / `.pending`. */
export function Verdict({ result }: { result: { pass: boolean } | null | undefined }) {
  return (
    <Text style={[s.verdict, !result ? s.pending : result.pass ? s.pass : s.fail]}>{!result ? '…' : result.pass ? 'PASS' : 'FAIL'}</Text>
  );
}

/** `<input type="range">` with its value beside it. */
export function Slider({ min, max, step, value, onChange, format, label }: { min: number; max: number; step: number; value: number; onChange: (v: number) => void; format?: (v: number) => string; label: string }) {
  const width = useRef(1);
  const start = useRef(0);
  const latest = useRef(onChange);
  latest.current = onChange;
  const pick = useCallback(
    (x: number) => {
      const f = Math.min(1, Math.max(0, x / width.current));
      latest.current(Number((min + Math.round((f * (max - min)) / step) * step).toFixed(6)));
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
    <View style={s.range}>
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

/** Refs for every TextMorph a panel scrubs, and one call that seeks them all. */
export function useMorphRefs() {
  const refs = useRef<(TextMorphHandle | null)[]>([]);
  const at = useCallback((i: number) => (h: TextMorphHandle | null) => {
    refs.current[i] = h;
  }, []);
  const seek = useCallback((ms: number) => refs.current.forEach((h) => h?.testing.seek(ms)), []);
  return { at, seek };
}

/**
 * scrubber.tsx, through TextMorph's `seek(ms)`: holds each new morph (a new `resetKey`) at its
 * start and lets the slider walk it from a to b. Off, the live clock resumes and every morph plays
 * on to its end.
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
  return (
    <>
      <Toggle on={on} label="Scrub" onPress={() => setOn((o) => !o)} />
      {on && (
        <Slider
          label="Time into the morph"
          min={0}
          max={duration}
          step={1}
          value={Math.min(time, duration)}
          onChange={(t) => {
            setTime(t);
            seek(t);
          }}
          format={(t) => `${Math.round(t)}ms`}
        />
      )}
    </>
  );
}

/** A `.checkRow`: verdict, name, detail. INFO for a measurement with no verdict. */
export function CheckRow({ verdict, name, detail }: { verdict: 'PASS' | 'FAIL' | 'INFO' | null; name: string; detail: string }) {
  return (
    <View style={s.checkRow}>
      {verdict === 'INFO' ? <Text style={[s.verdict, s.pending]}>INFO</Text> : <Verdict result={verdict ? { pass: verdict === 'PASS' } : null} />}
      <Text style={s.checkName}>{name}</Text>
      <Text style={s.checkDetail}>{detail}</Text>
    </View>
  );
}

/** `.detailHeader`: the title and its tags. */
export function Header({ title, tags, active, onTag }: { title: string; tags?: readonly string[]; active?: string; onTag?: (tag: string) => void }) {
  return (
    <View style={s.detailHeader}>
      <Text style={s.title}>{title}</Text>
      {tags && tags.length > 0 && (
        <View style={s.tags}>
          {tags.map((tag) => (
            <Pressable key={tag} onPress={onTag ? () => onTag(tag) : undefined} disabled={!onTag} style={[s.tag, tag === active && s.tagActive]}>
              <Text style={[s.tagText, tag === active && s.tagTextActive]}>{tag}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

/** A demo's `.detail`: its header and description, then the stage and bar. */
export function Demo({ title, description, tags, active, onTag, children }: { title: string; description: string; tags?: readonly string[]; active?: string; onTag?: (tag: string) => void; children: ReactNode }) {
  return (
    <View style={s.detail}>
      <Header title={title} tags={tags} active={active} onTag={onTag} />
      <Text style={s.description}>{description}</Text>
      {children}
    </View>
  );
}

/** What the web version measures that has no native counterpart, said once. */
export function Skipped({ children }: { children: string }) {
  return <Text style={s.skipped}>Web only: {children}</Text>;
}

/** The stage's type: `.stage` sets SN Pro 1.5rem, weight 500, line-height 1.5, white. */
export const morphText: TextStyle = { fontFamily: font.secondary, fontWeight: '500', fontSize: 24, lineHeight: 36, color: '#ffffff' };

export const s = StyleSheet.create({
  // ── Controls ──
  group: { flexDirection: 'row', alignSelf: 'flex-start', borderRadius: 5, overflow: 'hidden', borderWidth: 1, borderColor: hairline },
  btn: { paddingVertical: 6, paddingHorizontal: 9, justifyContent: 'center' },
  btnAlone: { borderRadius: 5, borderWidth: 1, borderColor: hairline },
  btnSeparated: { borderLeftWidth: 1, borderLeftColor: hairline },
  btnActive: { backgroundColor: color.white(0.08) },
  btnText: { fontFamily: font.primary, fontWeight: '500', fontSize: 10, letterSpacing: 0.3, textTransform: 'uppercase', color: color.white(0.25) },
  btnTextActive: { color: color.white(0.7) },
  disabled: { opacity: 0.4 },
  primary: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 5, backgroundColor: color.primary },
  primaryText: { fontFamily: font.primary, fontWeight: '600', fontSize: 10.5, letterSpacing: 0.4, textTransform: 'uppercase', color: '#000000' },

  // ── Detail ──
  detail: { gap: 12 },
  detailHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  title: { fontFamily: font.secondary, fontWeight: '600', fontSize: 17.6, color: ink },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  tag: { paddingVertical: 2.5, paddingHorizontal: 6.5, borderRadius: 4, backgroundColor: color.white(0.06) },
  tagActive: { backgroundColor: color.white(0.14) },
  tagText: { fontFamily: font.primary, fontWeight: '500', fontSize: 9.6, letterSpacing: 0.4, textTransform: 'uppercase', color: muted },
  tagTextActive: { color: color.white(0.85) },
  description: { fontFamily: font.primary, fontSize: 12.8, lineHeight: 19.2, color: muted },
  skipped: { fontFamily: font.primary, fontSize: 11, lineHeight: 16.5, color: color.white(0.25) },
  stage: { minHeight: 176, justifyContent: 'center', paddingVertical: 40, paddingHorizontal: 24, borderRadius: 16, backgroundColor: soft, overflow: 'hidden' },
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6.4 },
  spacer: { flexGrow: 1 },
  step: { fontFamily: font.primary, fontSize: 11.2, color: color.white(0.3), fontVariant: ['tabular-nums'] },
  verdict: { fontFamily: font.primary, fontWeight: '700', fontSize: 9.6, letterSpacing: 0.4, paddingVertical: 2.5, paddingHorizontal: 6.5, borderRadius: 4, overflow: 'hidden' },
  pass: { color: color.pass, backgroundColor: 'rgba(74, 222, 128, 0.15)' },
  fail: { color: color.fail, backgroundColor: 'rgba(248, 113, 113, 0.15)' },
  pending: { color: color.white(0.3), backgroundColor: color.white(0.06) },
  assertion: { fontFamily: font.mono, fontSize: 11.2, lineHeight: 16.8, color: color.white(0.3) },

  // ── Checks and inspectors ──
  checks: { gap: 5, paddingVertical: 12, paddingHorizontal: 13.6, borderRadius: 12, backgroundColor: color.white(0.03), borderWidth: 1, borderColor: color.white(0.06) },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  checkName: { width: 60, paddingTop: 2, fontFamily: font.mono, fontSize: 9.9, letterSpacing: 0.4, color: muted },
  checkDetail: { flex: 1, fontFamily: font.mono, fontSize: 10.9, lineHeight: 16.3, color: color.white(0.3) },
  inspector: { gap: 9.6, paddingVertical: 13.6, paddingHorizontal: 16, borderRadius: 12, backgroundColor: color.white(0.03), borderWidth: 1, borderColor: color.white(0.06) },
  inspectorRow: { flexDirection: 'row', gap: 9.6, alignItems: 'flex-start' },
  label: { width: 52, paddingTop: 3, fontFamily: font.primary, fontWeight: '600', fontSize: 9.6, letterSpacing: 0.5, textTransform: 'uppercase', color: color.white(0.25) },
  chips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  chip: { flexDirection: 'row', alignItems: 'baseline', gap: 5, paddingVertical: 2.5, paddingHorizontal: 6.5, borderRadius: 4, backgroundColor: color.white(0.06) },
  chipText: { fontFamily: font.mono, fontSize: 11.2, color: color.white(0.5) },
  chipEm: { fontFamily: font.mono, fontSize: 8.8, color: color.white(0.25), maxWidth: 112 },
  chipPersisted: { backgroundColor: 'rgba(74, 222, 128, 0.1)' },
  chipPersistedText: { color: color.pass },
  chipPersistedEm: { color: 'rgba(74, 222, 128, 0.5)' },
  chipNew: { backgroundColor: 'rgba(96, 165, 250, 0.1)' },
  chipNewText: { color: color.entered },
  chipNewEm: { color: 'rgba(96, 165, 250, 0.5)' },

  // ── Inputs ──
  input: { fontFamily: font.primary, fontSize: 12.8, color: color.white(0.8), paddingVertical: 6.4, paddingHorizontal: 9.6, borderRadius: 6, borderWidth: 1, borderColor: color.white(0.1), backgroundColor: color.white(0.04) },
  mono: { fontFamily: font.mono },
  field: { flexGrow: 1, flexBasis: 192, gap: 4 },
  code: { fontFamily: font.mono, fontSize: 10, color: muted, minWidth: 44, fontVariant: ['tabular-nums'] },
  range: { flexDirection: 'row', alignItems: 'center', gap: 6.4, flexGrow: 1, minWidth: 160 },
  slider: { flex: 1, height: 28, justifyContent: 'center' },
  track: { height: 3, borderRadius: 2, backgroundColor: color.white(0.12) },
  fill: { position: 'absolute', left: 0, height: 3, borderRadius: 2, backgroundColor: color.primary },
  thumb: { position: 'absolute', width: 14, height: 14, marginLeft: -7, borderRadius: 7, backgroundColor: color.primary },
});

/** The text colour placeholders take (`::placeholder`). */
export const placeholder = color.white(0.2);
