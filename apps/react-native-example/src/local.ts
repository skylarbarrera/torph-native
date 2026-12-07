// The one thing that stays on one machine: a licensed face, a licensed face, in the gitignored local/
// folder (tools/motion-compare/app.ts draws with it). When local/ exists, Metro resolves
// `torph-example-local` to local/index.tsx (metro.config.js); in a fresh clone the module is empty
// and the app uses Inter.
export type LocalExtras = {
  /** The licensed face (its files live in local/android/res/font), as the parity lab's display specimen names it. */
  parityFace?: { fontFamily: string; fontWeight: number };
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
export const local: LocalExtras = (require('torph-example-local') as { default?: LocalExtras }).default ?? {};

