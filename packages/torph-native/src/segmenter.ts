// The engine's own segmentation, in upstream's shapes (torph's segmentText, diffSegments and
// segmentNumber, as packages/test-cases injects them): what the testbench's checks run against.
// No JavaScript reimplementation: every result is the native engine's, through TorphSegmenter.
import { TorphSegmenter } from './specs/TorphNative.nitro';

export type EngineSegment = { id: string; string: string; kind?: string };
export type EngineNumberSegment = { id: string; string: string; kind: 'digit' | 'symbol' };
export type EngineDiff = { segments: EngineSegment[]; splits: Map<string, EngineSegment[]> };

export type EngineSegmentation = {
  segmentText: (value: string, locale?: Intl.LocalesArgument) => EngineSegment[];
  diffSegments: (oldSegments: EngineSegment[], newText: string, locale?: Intl.LocalesArgument) => EngineDiff;
  segmentNumber: (value: string, prevSegments?: EngineNumberSegment[], cursorIndex?: number, decimalChar?: string) => EngineNumberSegment[];
};

const localeOf = (locale?: Intl.LocalesArgument) =>
  locale === undefined ? '' : typeof locale === 'string' ? locale : Array.isArray(locale) ? String(locale[0] ?? '') : locale.toString();

const encode = (segments: readonly EngineSegment[]) =>
  JSON.stringify(segments.map((s) => (s.kind ? { id: s.id, string: s.string, kind: s.kind } : { id: s.id, string: s.string })));

/**
 * One engine, as upstream has one module: its ID counter carries from call to call, so a fresh ID
 * never repeats one already handed out. IDs are the engine's: text IDs are the text ("hello",
 * "space-5", "hello:2"), plugin IDs '\0pclassic\0<n>' and bare numbers' '\0n<n>', upstream's own
 * namespaces; only the counter values differ, and upstream's checks compare IDs, never read them.
 */
export function engineSegmentation(): EngineSegmentation {
  const native = new TorphSegmenter();
  return {
    segmentText: (value, locale) => JSON.parse(native.segmentText(value, localeOf(locale))) as EngineSegment[],
    diffSegments: (oldSegments, newText, locale) => {
      const out = JSON.parse(native.diffSegments(encode(oldSegments), newText, localeOf(locale))) as {
        segments: EngineSegment[];
        splits: [string, EngineSegment[]][];
      };
      return { segments: out.segments, splits: new Map(out.splits) };
    },
    segmentNumber: (value, prevSegments, cursorIndex, decimalChar = '.') =>
      JSON.parse(native.segmentNumber(value, prevSegments ? encode(prevSegments) : '', cursorIndex ?? NaN, decimalChar)) as EngineNumberSegment[],
  };
}
