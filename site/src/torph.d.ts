// Type shim for the aliased torph source (see vite.config.ts); only what this site uses.
import type { TorphApi, NumberTorphApi, Segment as CaseSegment } from "@torph/test-cases";
export type Segment = CaseSegment;
export type TorphPlugin = {
  whole?: (value: string, context: { previous: Segment[]; id: () => string }) => Segment[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
};
export declare const segmentText: TorphApi["segmentText"];
export declare const diffSegments: TorphApi["diffSegments"];
export declare const segmentNumber: NumberTorphApi["segmentNumber"];
export declare const decimalSeparator: (locale: Intl.LocalesArgument) => string;
export declare const DEFAULT_TEXT_MORPH_OPTIONS: { duration: number; ease: unknown };
export declare const classic: () => TorphPlugin;
export declare const fade: () => TorphPlugin;
