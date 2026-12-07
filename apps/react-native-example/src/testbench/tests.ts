// site/src/surfaces/testbench/tests.ts and number-tests.ts: the shared cases, bound to the native
// engine's segmentation (TorphSegmenter) instead of the bundled JS package.
import { engineSegmentation, type EngineSegmentation } from 'react-native-torph-native/additions';
import { CASES, NUMBER_CASES, type NumberCase, type Result, type TestCase } from '@torph/test-cases';

let engine: EngineSegmentation | null = null;
/** One engine for the whole app, as the site has one bundled package. */
export const torph = () => (engine ??= engineSegmentation());

export type BenchCase = Omit<TestCase, 'verify'> & { verify: () => Result };
export type NumberBenchCase = Omit<NumberCase, 'verify'> & { verify: () => Result };

/** A case that throws fails with the error, instead of taking the page down. */
const guarded = (run: () => Result) => (): Result => {
  try {
    return run();
  } catch (e) {
    return { pass: false, detail: `threw: ${(e as Error).message}` };
  }
};

export const TESTS: BenchCase[] = CASES.map((testCase) => ({
  ...testCase,
  verify: guarded(() => testCase.verify(torph())),
}));

export const NUMBER_TESTS: NumberBenchCase[] = NUMBER_CASES.map((testCase) => ({
  ...testCase,
  verify: guarded(() => testCase.verify(torph())),
}));

/** What `TextMorph` will render for a numeric value: numbers are formatted, strings are not. */
export function formatValue(value: string | number, locale: string, decimals?: number): string {
  return typeof value === 'number'
    ? value.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : value;
}

/** The decimal separator `locale` writes (torph's decimalSeparator). */
export function decimalSeparator(locale: string): string {
  const s = (1.5).toLocaleString(locale);
  return s.length === 3 ? s[1]! : '.';
}
