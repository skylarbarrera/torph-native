import { Children, forwardRef, memo, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, processColor, type ColorValue, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { presetOf, type MaskSide, type TorphPlugin } from './plugins';
import { SharedText, format, type SharedValueLike } from './shared';

const NO_KEYS: string[] = [];
import { TorphNativeComponent, type TorphNativeRef } from './specs/TorphNative.nitro';

/** A spring, as torph takes it for `ease`: it sets the duration too. */
export type TextMorphSpring = { stiffness?: number; damping?: number; mass?: number; precision?: number };

/** Testing hooks, through `ref`: hold morphs at an exact time and read back the pixels. */
export type TextMorphHandle = {
  /** Shows `text` now from native code's side (no React render): callable from a worklet. */
  setText(text: string, cursorIndex?: number): void;
  /** Holds every morph `ms` after its change (virtual clock); NaN resumes the live clock. */
  seek(ms: number): void;
  /** The view as drawn, grown by `padding` on each side: a base64 PNG. */
  snapshot(padding?: number): Promise<string>;
  /**
   * Script mode: one virtual clock held at script time `t` ms. Changes made while scripted land at
   * the script's time now (no jump), so a second change mid-motion interrupts the first exactly.
   * `seek(NaN)` leaves it. (Native: `seek(-1 - t)`.)
   */
  seekScript(t: number): void;
  /**
   * Script mode: what the view shows, box by box, `padding` around it, as JSON: `{ scale, root,
   * padding, png, boxes: [{ id, text, phase, opacity, frame, png }] }`. (Native: `snapshot(-1 - padding)`.)
   */
  capture(padding?: number): Promise<string>;
};

/** The engine's built-in looks, by name (`plugins` takes them with options). */
export type TextMorphPreset = 'classic' | 'blur' | 'slot' | 'slot-down' | 'wave' | 'mask' | 'trend' | 'odometer' | 'counter' | 'inflate' | 'caseless' | 'ripple' | 'tokens' | 'rows' | 'countup' | 'stamp' | 'typewriter' | 'roll' | 'reveal' | 'lookalike' | 'scramble' | 'flap' | 'smoke' | 'squash' | 'neon';

/** What a mark may set over the view's style. */
export type MarkStyleProps = Pick<TextStyle, 'fontFamily' | 'fontSize' | 'fontWeight' | 'color' | 'letterSpacing'>;

/** torph's options (torph.dev/docs/options), as React Native props. */
export type TextMorphProps = {
  /** The text: a string, or a number formatted with `locale` and `decimals`. Nested strings are joined. */
  children?: React.ReactNode;
  /**
   * The text as a Reanimated shared value, in place of `children`: each new value morphs from the
   * UI thread, with no React render (chart scrubbing, gestures, a value animated by a worklet).
   */
  value?: SharedValueLike<string | number>;
  /** Text style, as <Text> takes it (textAlign included). Layout keys (margin, flex…) go to the view. */
  style?: StyleProp<TextStyle>;
  /**
   * Styles for the ranges a marker plugin names, over `style`, field by field: with `figure()`,
   * `{ 'figure.fraction': { fontSize: 44 } }`. Font family, size, weight, colour and letter spacing.
   */
  markStyles?: Readonly<Record<string, MarkStyleProps>>;
  /** Milliseconds per morph (default 400). Ignored with a spring. */
  duration?: number;
  /** A CSS easing (keyword, `cubic-bezier()`, `linear()`) or a spring. */
  ease?: string | TextMorphSpring;
  /** How text is cut up and moves: `[blur()]`, `[slot({ direction: 'down' })]`, `[wave()]`. Default classic. */
  plugins?: readonly TorphPlugin[];
  /** A look by name, for when `plugins` isn't set. */
  preset?: TextMorphPreset;
  /** For splitting words and formatting numbers (default "en"). */
  locale?: string;
  /** Fraction digits for a number. */
  decimals?: number;
  /** Caret position for a single-number value: caret matching instead of place matching. */
  cursorIndex?: number;
  /** Swap text without animating. */
  disabled?: boolean;
  /** Don't animate for reduced motion (default true). */
  respectReducedMotion?: boolean;
  /** Outline the boxes torph moves. */
  debug?: boolean;
  /** A morph began. */
  onAnimationStart?: () => void;
  /** A morph finished: everything at rest, the container included. */
  onAnimationComplete?: () => void;
  /** The next change cut this one short. */
  onAnimationCancel?: () => void;
  allowFontScaling?: boolean;
  testID?: string;
};

const TEXT_KEYS = new Set(['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'color', 'textAlign', 'fontVariant']);

/**
 * The locale's number separators, for markers: one source for the view and its layout. Read from
 * a formatted number (Hermes has no formatToParts).
 */
const symbolsOf = (locale: string) => {
  try {
    // The locale's own digits, whatever script, then what sits between them.
    const digits = new Set(Array.from({ length: 10 }, (_, i) => i.toLocaleString(locale)));
    const s = Array.from((1234567.5).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: true }));
    const decimal = s[s.length - 2] ?? '.';
    let group = '';
    for (let i = 0; i < s.length - 2; i++) if (!digits.has(s[i]!)) group += s[i];
    return { decimal: digits.has(decimal) ? '.' : decimal, group: Array.from(new Set(Array.from(group))).join('') || ',' };
  } catch {
    return { decimal: '.', group: ',' };
  }
};

const toMarkStyles = (styles: TextMorphProps['markStyles']) =>
  Object.entries(styles ?? {}).map(([name, m]) => ({
    name,
    fontFamily: m.fontFamily ?? '',
    fontSize: m.fontSize ?? NaN,
    fontWeight: toWeight(m.fontWeight),
    color: m.color == null ? '' : toHex(m.color),
    letterSpacing: m.letterSpacing ?? NaN,
  }));
const WEIGHTS: Record<string, number> = { normal: 400, bold: 700, ultralight: 100, thin: 100, light: 300, medium: 500, regular: 400, semibold: 600, condensedBold: 700, condensed: 400, heavy: 800, black: 900 };

/** torph's React rule: a lone number stays a number (formatted), anything else is joined text. */
const toValue = (children: React.ReactNode, locale: string, decimals?: number) => {
  const parts = Children.toArray(children);
  if (parts.length === 1 && typeof parts[0] === 'number') {
    return parts[0].toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }
  return parts.map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : '')).join('');
};

/** RN's fontVariant (an array, or a space-separated string), space-joined; '' = unset. */
const toVariant = (v: TextStyle['fontVariant'] | string) =>
  v == null ? '' : (typeof v === 'string' ? v.split(/\s+/) : v).filter(Boolean).join(' ');

const toWeight = (w: TextStyle['fontWeight']) => {
  if (w == null) return NaN;
  if (typeof w === 'number') return w;
  return WEIGHTS[w] ?? Number(w);
};

/** '#rrggbb' from any RN colour (the native side reads six hex digits). */
const toHex = (c: ColorValue | undefined) => {
  const n = processColor(c ?? '#000000');
  if (typeof n !== 'number') return '#000000';
  return `#${((n >>> 0) & 0xffffff).toString(16).padStart(6, '0')}`;
};

/** The engine's spring (torph's own math, verified against it): it also sets the duration. */
const toEase = (ease: TextMorphProps['ease']) => {
  if (!ease) return '';
  if (typeof ease === 'string') return ease;
  const { stiffness = 100, damping = 10, mass = 1, precision = 0.001 } = ease;
  return `spring(${stiffness}, ${damping}, ${mass}, ${precision})`;
};

/** Text that morphs to each new value, drawn natively with React Native's own text stack. */
export const TextMorph = memo(
  forwardRef<TextMorphHandle, TextMorphProps>(function TextMorph(props, ref) {
    const {
      children,
      style,
      duration,
      ease,
      plugins,
      preset,
      locale = 'en',
      decimals,
      cursorIndex,
      disabled = false,
      respectReducedMotion = true,
      debug = false,
      allowFontScaling = true,
      testID,
      markStyles,
    } = props;
    const native = useRef<TorphNativeRef | null>(null);
    // For a shared value: the worklet needs the native object itself, once it exists.
    const [nativeObject, setNativeObject] = useState<TorphNativeRef | null>(null);
    const { value } = props;
    // A shared value's first value is the prop the view starts from; later ones go native.
    const [initial] = useState(() => (value ? format(value.get(), locale, decimals) : undefined));
    const text = initial ?? toValue(children, locale, decimals);
    // rows' keys travel with the change: run here for the prop, on the UI runtime for a shared value.
    const rowKey = rowKeyOf(plugins);
    // mask's `from` function: its side travels with the change, as rows' keys do.
    const maskFrom = maskFromOf(plugins);
    const sideOf = useRef({ text, side: '' });
    if (maskFrom && sideOf.current.text !== text) sideOf.current = { text, side: maskFrom({ from: sideOf.current.text, to: text }) };
    useImperativeHandle(ref, () => ({
      setText: (text, cursorIndex) => native.current?.showText(text, cursorIndex ?? NaN),
      seek: (ms) => native.current?.seek(ms),
      snapshot: (padding = 0) => native.current?.snapshot(padding) ?? Promise.reject(new Error('not mounted')),
      seekScript: (t) => native.current?.seek(-1 - Math.max(0, t)),
      capture: (padding = 0) => native.current?.snapshot(-1 - Math.max(0, padding)) ?? Promise.reject(new Error('not mounted')),
    }));
    // Callbacks are read through a ref, as torph's React binding does: a new function each
    // render doesn't touch the native view, and none freezes on the props it saw first.
    const handlers = useRef(props);
    handlers.current = props;
    const callbacks = useRef({
      start: () => handlers.current.onAnimationStart?.(),
      complete: () => handlers.current.onAnimationComplete?.(),
      cancel: () => handlers.current.onAnimationCancel?.(),
      ref: (r: TorphNativeRef) => {
        native.current = r;
        setNativeObject(r);
      },
    }).current;
    const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle;
    const align = flat.textAlign === 'left' || flat.textAlign === 'center' || flat.textAlign === 'right' ? flat.textAlign : '';
    const view: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(flat)) if (!TEXT_KEYS.has(k)) view[k] = v;
    const element = (
      <TorphNativeComponent
        hybridRef={callbacks.ref}
        testID={testID}
        style={view as ViewStyle}
        text={text}
        rowKeys={rowKey ? text.split('\n').map(rowKey) : NO_KEYS}
        maskSide={maskFrom ? sideOf.current.side : ''}
        fontFamily={flat.fontFamily ?? ''}
        fontSize={flat.fontSize ?? 14}
        fontWeight={toWeight(flat.fontWeight)}
        lineHeight={flat.lineHeight ?? NaN}
        letterSpacing={flat.letterSpacing ?? NaN}
        color={toHex(flat.color)}
        allowFontScaling={allowFontScaling}
        textAlign={align}
        fontVariant={toVariant(flat.fontVariant)}
        markStyles={toMarkStyles(markStyles)}
        numberSymbols={symbolsOf(locale)}
        preset={plugins ? presetOf(plugins) : (preset ?? 'classic')}
        duration={duration ?? NaN}
        ease={toEase(ease)}
        locale={locale}
        cursorIndex={cursorIndex ?? NaN}
        disabled={disabled}
        respectReducedMotion={respectReducedMotion}
        debug={debug}
        onAnimationStart={callbacks.start}
        onAnimationComplete={callbacks.complete}
        onAnimationCancel={callbacks.cancel}
      />
    );
    if (!value || !nativeObject) return element;
    return (
      <>
        {element}
        <SharedText value={value} native={nativeObject} locale={locale} decimals={decimals} cursorIndex={cursorIndex} rowKey={rowKey} maskFrom={maskFrom} />
      </>
    );
  }),
);

/** mask's `from`, if it is a function: the author's (never serialised). */
function maskFromOf(plugins: readonly TorphPlugin[] | undefined): ((change: { from: string; to: string }) => MaskSide) | undefined {
  for (const p of plugins ?? []) if (p.name === 'mask' && typeof p.options?.from === 'function') return p.options.from;
  return undefined;
}

/** rows' key option, if the list has one: the author's function (never serialised). */
function rowKeyOf(plugins: readonly TorphPlugin[] | undefined): ((line: string) => string) | undefined {
  for (const p of plugins ?? []) if (p.name === 'rows' && p.key) return p.key;
  return undefined;
}
