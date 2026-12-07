// Copied verbatim from torph (github.com/lochie/torph) packages/test-cases/src/index.ts at commit 0450bb4.
// MIT, Copyright (c) 2025 Lochie Axon. Do not edit: re-sync with apps/example/scripts/sync-test-cases.sh.
export { ALL_TAGS, CASES } from "./cases";
export { ALL_NUMBER_TAGS, NUMBER_CASES } from "./number-cases";
export {
  combineResults,
  renderSegments,
  textAlignment,
  verifyCharMorph,
  verifyCycleStability,
  verifyGraphemeMorph,
  verifyIdsKeepText,
  verifyKinds,
  verifyKindsAfterMorph,
  verifyNoMorph,
  verifyTextPlaces,
  verifyWordAbsent,
  verifyWordPersistence,
} from "./verify";
export {
  alignment,
  verifyAlignment,
  verifyNoLateralShift,
  verifyNumberCycleStability,
  verifyPersistedCount,
  verifyPlaces,
  verifyUniqueIds,
} from "./number-verify";
export type { AlignOptions } from "./number-verify";
export type {
  DiffResult,
  NumberCase,
  NumberSegment,
  NumberTorphApi,
  Result,
  Segment,
  TestCase,
  TorphApi,
} from "./types";
