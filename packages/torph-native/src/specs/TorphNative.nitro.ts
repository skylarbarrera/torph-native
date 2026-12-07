import { Android, Apple, type HybridObject } from 'nitro-core';
import type { HybridView } from 'react-native-nitro-modules';

export * from '#nitro/TorphNative';
export * from '#nitro/TorphSegmenter';

/** A marker range's style: '' and NaN are unset. */
export interface MarkStyle {
  name: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  /** '#rrggbb' or '#aarrggbb'; '' unset. */
  color: string;
  letterSpacing: number;
}

export interface NumberSymbols {
  decimal: string;
  group: string;
}

/** React Native's binding of the native TorphTextView (apple/, android core): text that morphs, drawn with RN's own text stack. */
@Android({
  language: 'kotlin',
  implementation: { className: 'HybridTorphNative' },
})
@Apple({
  language: 'swift',
  implementation: { className: 'HybridTorphNative' },
})
export declare class TorphNative extends HybridView {
  text: string;
  /** Empty string means the system font, as RN's default. */
  fontFamily: string;
  fontSize: number;
  /** 100–900; NaN = unset (exactly as RN distinguishes unset from a value). */
  fontWeight: number;
  /** NaN = unset. */
  lineHeight: number;
  /** NaN = unset; 0 is a real value that disables kerning. */
  letterSpacing: number;
  /** '#rrggbb'. */
  color: string;
  allowFontScaling: boolean;
  /** Where lines sit in the view's width: '' (unset: the start), 'left', 'center' or 'right'. */
  textAlign: string;
  /**
   * RN's fontVariant, space-joined ('tabular-nums small-caps'); '' = unset. Applied as <Text> applies it,
   * to measurement and drawing alike.
   */
  fontVariant: string;
  /**
   * Styles for named ranges a marker plugin finds (figure: 'figure.whole', 'figure.fraction', …),
   * over this view's own style, field by field. '' and NaN leave a field as it is.
   */
  markStyles: MarkStyle[];
  /** The locale's number separators, for markers (TextMorph reads them from Intl). */
  numberSymbols: NumberSymbols;
  /**
   * The plugin list, as the engine reads it: members joined by '|', each with its options as a
   * query ('blur?amount=0.1em&stagger=0.15|figure|fill?colors=7B61FF,3AD1FF').
   */
  preset: string;
  /** For splitting words and reading numbers (upstream `locale`); '' = 'en', upstream's default. */
  locale: string;
  /** Caret position for a single-number value: caret matching instead of place matching. NaN = none. */
  cursorIndex: number;
  /**
   * rows' keys for `text`, line by line (the author's `key` run on JS); empty = each line is its
   * own key. Never the function itself: keys travel with the change.
   */
  rowKeys: string[];
  /**
   * mask's side for `text` ("below", "above", "left", "right"; the author's `from` function run on
   * JS); '' = none. Never the function itself: the side travels with the change.
   */
  maskSide: string;
  /** Swap text without animating. */
  disabled: boolean;
  /** Don't animate when the system asks for reduced motion. */
  respectReducedMotion: boolean;
  /** Outline the boxes the engine moves. */
  debug: boolean;
  /** A morph began. */
  onAnimationStart: () => void;
  /** A morph finished: everything at rest, the container included. */
  onAnimationComplete: () => void;
  /** The next change cut a morph short. */
  onAnimationCancel: () => void;
  /** Morph duration in ms; NaN = the default (400). A preset with its own spring sets its own. */
  duration: number;
  /** CSS easing: a keyword, cubic-bezier() or linear(); '' = the default. */
  ease: string;
  /**
   * Shows `text` now, from native code's side: callable on the UI thread (a Reanimated worklet),
   * with no React render. Layout follows at once. It stands in for the `text` prop until that
   * prop changes. `cursorIndex` NaN = none.
   */
  showText(text: string, cursorIndex: number): void;
  /** As showText, with rows' keys for `text`, line by line (computed by a worklet on the UI runtime). */
  showTextWithKeys(text: string, cursorIndex: number, rowKeys: string[]): void;
  /** As showTextWithKeys, with mask's side for `text` (its `from` worklet's result on the UI runtime). */
  showTextWithSide(text: string, cursorIndex: number, rowKeys: string[], side: string): void;
  /**
   * Testing: freezes every morph `ms` after its change, on a virtual clock (each change
   * lands long after the last, so the old value is at rest). NaN = the live clock.
   */
  seek(ms: number): void;
  /** Testing: the view as drawn on screen, grown by `padding` on each side, as a base64 PNG. */
  snapshot(padding: number): Promise<string>;
}

/**
 * The engine's own segmentation, as upstream exports it (segmentText, diffSegments, segmentNumber):
 * what the testbench's checks run against. One engine per object, so a fresh ID never repeats one
 * already handed out. Segments travel as JSON ({ id, string, kind? }), as their IDs hold NULs
 * (upstream's '\0pclassic\0…' and '\0n…' namespaces).
 */
@Android({
  language: 'kotlin',
  implementation: { className: 'HybridTorphSegmenter' },
})
@Apple({
  language: 'swift',
  implementation: { className: 'HybridTorphSegmenter' },
})
export declare class TorphSegmenter extends HybridObject {
  public constructor();
  /** Segment[] as JSON. `locale` '' = 'en'. */
  segmentText(value: string, locale: string): string;
  /** `previous`: Segment[] as JSON. Returns { segments, splits: [id, Segment[]][] } as JSON. */
  diffSegments(previous: string, value: string, locale: string): string;
  /** `previous`: NumberSegment[] as JSON ('' = none). `cursorIndex` NaN = none. NumberSegment[] as JSON. */
  segmentNumber(value: string, previous: string, cursorIndex: number, decimal: string): string;
}
