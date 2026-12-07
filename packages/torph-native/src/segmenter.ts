// The native engine's segmentation in upstream's shapes and names (segmentText, diffSegments,
// segmentNumber), used by the testbench's checks.
import { TorphSegmenter } from './specs/TorphNative.nitro';

export type Segment = { id: string; string: string; kind?: string };
export type NumberSegment = { id: string; string: string; kind: 'digit' | 'symbol' };
export type DiffResult = { segments: Segment[]; splits: Map<string, Segment[]> };

/** Native addition: one engine's segmentation, with its own ID counter. */
export type EngineSegmentation = {
  segmentText: (value: string, locale?: Intl.LocalesArgument) => Segment[];
  diffSegments: (oldSegments: Segment[], newText: string, locale?: Intl.LocalesArgument) => DiffResult;
  segmentNumber: (value: string, prevSegments?: NumberSegment[], cursorIndex?: number, decimalChar?: string) => NumberSegment[];
};

const localeOf = (locale?: Intl.LocalesArgument) =>
  locale === undefined ? '' : typeof locale === 'string' ? locale : Array.isArray(locale) ? String(locale[0] ?? '') : locale.toString();

const encode = (segments: readonly Segment[]) =>
  JSON.stringify(segments.map((s) => (s.kind ? { id: s.id, string: s.string, kind: s.kind } : { id: s.id, string: s.string })));

/**
 * Native addition. One engine instance, so its ID counter carries across calls and fresh IDs never repeat.
 * ID formats match upstream; only counter values may differ.
 */
export function engineSegmentation(): EngineSegmentation {
  const native = new TorphSegmenter();
  return {
    segmentText: (value, locale) => JSON.parse(native.segmentText(value, localeOf(locale))) as Segment[],
    diffSegments: (oldSegments, newText, locale) => {
      const out = JSON.parse(native.diffSegments(encode(oldSegments), newText, localeOf(locale))) as {
        segments: Segment[];
        splits: [string, Segment[]][];
      };
      return { segments: out.segments, splits: new Map(out.splits) };
    },
    segmentNumber: (value, prevSegments, cursorIndex, decimalChar = '.') =>
      JSON.parse(native.segmentNumber(value, prevSegments ? encode(prevSegments) : '', cursorIndex ?? NaN, decimalChar)) as NumberSegment[],
  };
}

let shared: EngineSegmentation | undefined;
const engine = () => (shared ??= engineSegmentation());

/** torph's `segmentText`, run by the native engine; its third argument (the plugin list) isn't taken. */
export const segmentText: EngineSegmentation['segmentText'] = (value, locale) => engine().segmentText(value, locale);
/** torph's `diffSegments`, run by the native engine; its fourth argument (`DiffOptions`) isn't taken. */
export const diffSegments: EngineSegmentation['diffSegments'] = (oldSegments, newText, locale) => engine().diffSegments(oldSegments, newText, locale);
/** torph's `segmentNumber`, run by the native engine. */
export const segmentNumber: EngineSegmentation['segmentNumber'] = (value, prevSegments, cursorIndex, decimalChar) =>
  engine().segmentNumber(value, prevSegments, cursorIndex, decimalChar);
