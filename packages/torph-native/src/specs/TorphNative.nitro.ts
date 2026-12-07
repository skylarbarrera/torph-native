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

/** Native morphing text view, drawn with React Native's own text stack. */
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
  /** '' = the system font. */
  fontFamily: string;
  fontSize: number;
  /** 100–900; NaN = unset. */
  fontWeight: number;
  /** NaN = unset. */
  lineHeight: number;
  /** NaN = unset; 0 is a real value that disables kerning. */
  letterSpacing: number;
  /** '#rrggbb'. */
  color: string;
  allowFontScaling: boolean;
  /** '' (start), 'left', 'center' or 'right'. */
  textAlign: string;
  /** RN's fontVariant, space-joined ('tabular-nums small-caps'); '' = unset. */
  fontVariant: string;
  /** Styles for ranges named by marker plugins (e.g. 'figure.fraction'), over the view's style. */
  markStyles: MarkStyle[];
  /** The locale's number separators, used by markers. */
  numberSymbols: NumberSymbols;
  /** Plugin list, e.g. 'blur?amount=0.1em&stagger=0.15|figure|fill?colors=7B61FF,3AD1FF'. */
  preset: string;
  /** For splitting words and reading numbers; '' = 'en'. */
  locale: string;
  /** Caret position for a single-number value: caret matching instead of place matching. NaN = none. */
  cursorIndex: number;
  /** rows' key per line of `text`, computed in JS; empty = each line is its own key. */
  rowKeys: string[];
  /** mask's side for `text` ("below", "above", "left", "right"), computed in JS; '' = none. */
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
  /** Morph duration in ms; NaN = default (400). Springs set their own. */
  duration: number;
  /** CSS easing: a keyword, cubic-bezier() or linear(); '' = the default. */
  ease: string;
  /** Shows `text` without a React render (callable from a worklet), until the `text` prop changes. */
  showText(text: string, cursorIndex: number): void;
  /** As showText, with rows' keys per line. */
  showTextWithKeys(text: string, cursorIndex: number, rowKeys: string[]): void;
  /** As showTextWithKeys, with mask's side. */
  showTextWithSide(text: string, cursorIndex: number, rowKeys: string[], side: string): void;
  /** Testing: freezes morphs `ms` after their change; NaN = live clock; -1 - t = script mode at t. */
  seek(ms: number): void;
  /** Testing: the view as a base64 PNG, padded; -1 - padding = script-mode capture as JSON. */
  snapshot(padding: number): Promise<string>;
}

/** The engine's segmentation as upstream exports it. Segments travel as JSON since IDs contain NULs. */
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
