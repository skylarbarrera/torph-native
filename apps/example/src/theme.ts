import { Platform } from 'react-native';

/** torph.dev's tokens (site/src/styles/modules/variables.scss). 1rem = 16. */
export const color = {
  body: '#000000',
  bodyLight: 'rgba(255, 255, 255, 0.04)',
  text: '#a8a8a8',
  muted: '#6b6b6b',
  border: '#1c1c1c',
  primary: '#ffce44',
  card: '#131313',
  white: '#ffffff',
  code: 'rgba(255, 255, 255, 0.06)',
} as const;

export const font = {
  /** Site chrome. */
  primary: 'Inter',
  /** Demos ("SN Pro", with SF Pro Rounded as the site's fallback). */
  secondary: 'SN Pro',
  mono: Platform.select({ ios: 'Menlo', default: 'monospace' }),
} as const;

export const rem = (n: number) => n * 16;
