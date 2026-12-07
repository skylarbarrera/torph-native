// Shared-value input: a Reanimated shared value drives the native view on the UI thread, with no
// React render. Reanimated is optional: this file only loads it when a `value` is given.
import type { TorphNativeRef } from './specs/TorphNative.nitro';

/** A Reanimated shared value (structurally, so Reanimated stays an optional dependency). */
export type SharedValueLike<T> = { value: T; get(): T };

type Reanimated = { useAnimatedReaction: <T>(prepare: () => T, react: (v: T, prev: T | null) => void, deps?: unknown[]) => void };
let reanimated: Reanimated | undefined;
try {
  // Metro treats a require inside try as optional: apps without Reanimated still bundle.
  reanimated = require('react-native-reanimated');
} catch {
  reanimated = undefined;
}

/** Whether `f` is a Reanimated worklet (the Babel plugin marks each with its hash). */
function isWorklet(f: (...args: never[]) => unknown): boolean {
  return typeof f === 'function' && ('__workletHash' in f || '__initData' in f);
}

/** torph's React rule, as a worklet: a number is formatted, anything else is its string. */
export function format(v: string | number, locale: string, decimals?: number): string {
  'worklet';
  return typeof v === 'number' ? v.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : String(v);
}

/** Pushes each new value of `value` to the native view, on the UI thread. Renders nothing. */
export function SharedText({
  value,
  native,
  locale,
  decimals,
  cursorIndex,
  rowKey,
  maskFrom,
}: {
  value: SharedValueLike<string | number>;
  native: TorphNativeRef;
  locale: string;
  decimals?: number;
  cursorIndex?: number;
  /** rows' key option: called on the UI runtime with each line, so it must be a worklet. */
  rowKey?: (line: string) => string;
  /** mask's `from` function: called on the UI runtime with each change, so it must be a worklet. */
  maskFrom?: (change: { from: string; to: string }) => string;
}) {
  if (!reanimated) throw new Error('TextMorph: `value` takes a Reanimated shared value; install react-native-reanimated.');
  if (rowKey && !isWorklet(rowKey))
    throw new Error("TextMorph: rows({ key }) with a shared `value` runs on the UI thread, so `key` must be a worklet: start it with 'worklet'.");
  if (maskFrom && !isWorklet(maskFrom))
    throw new Error("TextMorph: mask({ from }) with a shared `value` runs on the UI thread, so `from` must be a worklet: start it with 'worklet'.");
  const cursor = cursorIndex ?? NaN;
  reanimated.useAnimatedReaction(
    () => value.value,
    (v, prev) => {
      'worklet';
      if (v === prev) return;
      const text = format(v, locale, decimals);
      const keys = rowKey ? text.split('\n').map(rowKey) : [];
      if (maskFrom) native.showTextWithSide(text, cursor, keys, maskFrom({ from: prev === null || prev === undefined ? '' : format(prev, locale, decimals), to: text }));
      else if (rowKey) native.showTextWithKeys(text, cursor, keys);
      else native.showText(text, cursor);
    },
    [native, locale, decimals, cursor, rowKey, maskFrom],
  );
  return null;
}
