// Pieces that stay on one machine: the gitignored apps/example/local/ folder. When it exists, Metro
// resolves `torph-example-local` to local/index.tsx (metro.config.js); in a fresh clone the module
// is empty and the app runs on what ships: no extra routes, Inter for the brand face.
import type { ComponentType } from 'react';
import type { TextStyle } from 'react-native';

export type LocalExtras = {
  /** Screens only this machine has, by route name. */
  routes?: Record<string, ComponentType>;
  /** Visual-lab harness names (tools/motion-compare) that open those routes. */
  harness?: Record<string, string>;
  /** A face we may not ship (its files live in local/android/res/font). */
  brandFont?: TextStyle;
  /** The same face as the parity lab's display specimen names it. */
  parityFace?: { fontFamily: string; fontWeight: number };
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
export const local: LocalExtras = (require('torph-example-local') as { default?: LocalExtras }).default ?? {};

/** The heavy display face: the local one when present, else Inter. */
export const brandFont: TextStyle = local.brandFont ?? { fontFamily: 'Inter', fontWeight: '600' };
