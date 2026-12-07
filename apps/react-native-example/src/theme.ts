import { Platform } from 'react-native';

/** torph.dev's tokens: site/src/styles/modules/variables.scss and the testbench's styles.module.scss. */
export const color = {
  body: '#000000',
  bodyLight: 'rgba(255, 255, 255, 0.04)',
  text: '#a8a8a8',
  border: '#1c1c1c',
  primary: '#ffce44',
  pass: 'rgb(74, 222, 128)',
  fail: 'rgb(248, 113, 113)',
  entered: 'rgb(96, 165, 250)',
  /** White at an opacity, as the testbench's rgba(255, 255, 255, a). */
  white: (a: number) => `rgba(255, 255, 255, ${a})`,
} as const;

export const font = {
  primary: 'Inter',
  secondary: 'SN Pro',
  mono: Platform.select({ ios: 'Menlo', default: 'monospace' }),
} as const;

/** 1rem. */
export const rem = (n: number) => n * 16;
