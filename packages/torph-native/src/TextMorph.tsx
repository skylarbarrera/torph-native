import { Children, forwardRef, memo, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, processColor, type ColorValue, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { callback } from 'react-native-nitro-modules';
import { presetOf, type MaskSide, type TorphPlugin } from './plugins';
import { symbolsOf } from './number';
import { SharedText, format, type SharedValueLike } from './shared';
import { TorphNativeComponent, type TorphNativeRef } from './native';

const NO_KEYS: string[] = [];

/** A spring for `ease`; it also sets the duration. torph's `SpringParams`. */
export interface SpringParams {
  stiffness?: number;
  damping?: number;
  mass?: number;
  precision?: number;
}

/** torph's defaults (`DEFAULT_TEXT_MORPH_OPTIONS`); the engine applies the same ones. */
export const DEFAULT_TEXT_MORPH_OPTIONS = {
  locale: 'en',
  duration: 400,
  ease: 'cubic-bezier(0.19, 1, 0.22, 1)',
  disabled: false,
  respectReducedMotion: true,
  debug: false,
} as const;

/** Testing hooks, not for apps: the testbench and verify drive the clock and read frames with them. */
export type TextMorphTesting = {
  /** Holds every morph `ms` after its change; NaN resumes the live clock. */
  seek(ms: number): void;
  /** The view as drawn, padded by `padding`, as a base64 PNG. */
  snapshot(padding?: number): Promise<string>;
  /** Script mode, one virtual clock held at `t` ms; `seek(NaN)` leaves it. */
  seekScript(t: number): void;
  /** In script mode, the view and each box as JSON with PNGs. */
  capture(padding?: number): Promise<string>;
};

/** The `ref`: torph's `useTextMorph().update`, plus testing hooks under `testing`. */
export type TextMorphHandle = {
  /** Shows `value` without a React render (a number is formatted with `locale` and `decimals`). */
  update(value: string | number, cursorIndex?: number): void;
  /** Native addition, for tests only. */
  testing: TextMorphTesting;
};

/** What a mark may set over the view's style. */
export type MarkStyleProps = Pick<TextStyle, 'fontFamily' | 'fontSize' | 'fontWeight' | 'color' | 'letterSpacing'>;

/** torph's options (torph.dev/docs/options) as React Native props. */
export type TextMorphProps = {
  /** The text: a string, or a number formatted with `locale` and `decimals`. Nested strings are joined. */
  children?: React.ReactNode;
  /** Text style, as <Text> takes it (textAlign included). Layout keys (margin, flex…) go to the view. torph's `style`/`className`. */
  style?: StyleProp<TextStyle>;
  /** Milliseconds per morph (default 400). Ignored with a spring. */
  duration?: number;
  /** A CSS easing (keyword, `cubic-bezier()`, `linear()`) or a spring. */
  ease?: string | SpringParams;
  /** How text is cut up and moves: `[blur()]`, `[slot({ direction: 'down' })]`, `[wave()]`. Default classic. */
  plugins?: readonly TorphPlugin[];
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

  // ---- Native additions: not in torph (see README "Native additions") ----
  /** The text as a Reanimated shared value, in place of `children`; morphs on the UI thread without re-rendering. */
  value?: SharedValueLike<string | number>;
  /** Styles for ranges named by marker plugins, e.g. `{ 'figure.fraction': { fontSize: 44 } }` with `figure()`. */
  markStyles?: Readonly<Record<string, MarkStyleProps>>;
  /** React Native's own `<Text>` prop. */
  allowFontScaling?: boolean;
  /** React Native's own view prop. */
  testID?: string;
};

const TEXT_KEYS = new Set(['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'color', 'textAlign', 'fontVariant']);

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

/** RN's fontVariant as a space-joined string; '' = unset. */
const toVariant = (v: TextStyle['fontVariant'] | string) =>
  v == null ? '' : (typeof v === 'string' ? v.split(/\s+/) : v).filter(Boolean).join(' ');

const toWeight = (w: TextStyle['fontWeight']) => {
  if (w == null) return NaN;
  if (typeof w === 'number') return w;
  return WEIGHTS[w] ?? Number(w);
};

/** '#rrggbb' from any RN colour. */
const toHex = (c: ColorValue | undefined) => {
  const n = processColor(c ?? '#000000');
  if (typeof n !== 'number') return '#000000';
  return `#${((n >>> 0) & 0xffffff).toString(16).padStart(6, '0')}`;
};

/** Spring in the engine's syntax; it also sets the duration. */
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
    // The shared-value worklet needs the native object itself.
    const [nativeObject, setNativeObject] = useState<TorphNativeRef | null>(null);
    const { value } = props;
    // A shared value's first value is the initial prop; later ones go straight to native.
    const [initial] = useState(() => (value ? format(value.get(), locale, decimals) : undefined));
    const text = initial ?? toValue(children, locale, decimals);
    // rows' keys and mask's side travel with the change; for a shared value they run on the UI runtime.
    const rowKey = rowKeyOf(plugins);
    const maskFrom = maskFromOf(plugins);
    const sideOf = useRef({ text, side: '' });
    if (maskFrom && sideOf.current.text !== text) sideOf.current = { text, side: maskFrom({ from: sideOf.current.text, to: text }) };
    useImperativeHandle(ref, () => ({
      update: (next, cursorIndex) => native.current?.showText(format(next, locale, decimals), cursorIndex ?? NaN),
      testing: {
        seek: (ms) => native.current?.seek(ms),
        snapshot: (padding = 0) => native.current?.snapshot(padding) ?? Promise.reject(new Error('not mounted')),
        seekScript: (t) => native.current?.seek(-1 - Math.max(0, t)),
        capture: (padding = 0) => native.current?.snapshot(-1 - Math.max(0, padding)) ?? Promise.reject(new Error('not mounted')),
      },
    }));
    // Callbacks go through a ref (as in torph's React binding) so new functions don't touch the view.
    // Nitro takes function props wrapped with `callback()` (React Native would turn a bare function into `true`).
    const handlers = useRef(props);
    handlers.current = props;
    const callbacks = useRef({
      start: callback(() => handlers.current.onAnimationStart?.()),
      complete: callback(() => handlers.current.onAnimationComplete?.()),
      cancel: callback(() => handlers.current.onAnimationCancel?.()),
      ref: callback((r: TorphNativeRef) => {
        native.current = r;
        setNativeObject(r);
      }),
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
        preset={presetOf(plugins)}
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

/** mask's `from`, if it is a function (never serialised). */
function maskFromOf(plugins: readonly TorphPlugin[] | undefined): ((change: { from: string; to: string }) => MaskSide) | undefined {
  for (const p of plugins ?? []) if (p.name === 'mask' && typeof p.options?.from === 'function') return p.options.from;
  return undefined;
}

/** rows' key option, if set (never serialised). */
function rowKeyOf(plugins: readonly TorphPlugin[] | undefined): ((line: string) => string) | undefined {
  for (const p of plugins ?? []) if (p.name === 'rows' && p.key) return p.key;
  return undefined;
}
