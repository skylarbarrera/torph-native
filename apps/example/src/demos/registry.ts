import type { ComponentType } from 'react';
import { ExampleAction, ExampleCopy, ExampleNumber, ExampleRewrite } from './home';
import {
  CurrencySwap,
  Delta,
  Dimensions,
  Earned,
  Filters,
  Greetings,
  HexColour,
  Install,
  RelativeTime,
  ResultsSummary,
  Streaming,
  Units,
  Versions,
  Wallet,
} from './inline';

/**
 * One row per demo, in torph.dev's own order (site/src/surfaces/examples/entries.tsx).
 * To port a demo: write it in a file here, give its row a `Component`, and drop the
 * `needs` it no longer has. The examples screen, badges and counts follow.
 */
export type Demo = {
  /** The site's component name: grep it in site/src/surfaces/demos. */
  id: string;
  /** The site's caption, e.g. "mask plugin". */
  label?: string;
  Component?: ComponentType;
  /** What the native lib lacks for an exact port; shown as a badge. */
  needs?: readonly string[];
};

export const DEMOS: readonly Demo[] = [
  { id: 'Install', Component: Install },
  { id: 'BubbleSlider', needs: ['gesture port'] },
  { id: 'RangeShove', needs: ['gesture port'] },
  { id: 'SpinDial', needs: ['gesture port'] },
  { id: 'NumoraField', label: 'Numora input', needs: ['text input', 'cursorIndex'] },
  { id: 'Streaming', label: 'mask plugin', Component: Streaming },
  { id: 'ExampleCopy', label: 'blur plugin', Component: ExampleCopy },
  { id: 'HexColour', Component: HexColour },
  { id: 'Wallet', Component: Wallet },
  { id: 'Delta', label: 'trend plugin', Component: Delta },
  { id: 'Earned', label: 'odometer plugin', Component: Earned },
  { id: 'Filters', Component: Filters },
  { id: 'Greetings', Component: Greetings },
  { id: 'RelativeTime', Component: RelativeTime },
  { id: 'Versions', label: 'mask plugin', Component: Versions },
  { id: 'HoldToConfirm', needs: ['gesture port'] },
  { id: 'Units', Component: Units },
  { id: 'CurrencySwap', Component: CurrencySwap },
  { id: 'ExampleAction', Component: ExampleAction },
  { id: 'Dimensions', Component: Dimensions },
  { id: 'ResultsSummary', Component: ResultsSummary },
  { id: 'ExampleRewrite', label: 'mask plugin', Component: ExampleRewrite },
  { id: 'ExampleTicker', needs: ['chart port'] },
  { id: 'ExampleChart', label: 'odometer plugin', needs: ['odometer', 'chart port'] },
  { id: 'Download', label: 'odometer plugin', needs: ['odometer'] },
  { id: 'ReorderList', needs: ['gesture port'] },
  { id: 'PullToCount', needs: ['gesture port'] },
  { id: 'RatingSlider', needs: ['gesture port'] },
  { id: 'SplitBar', needs: ['physics port'] },
  { id: 'ExampleResize', needs: ['resize frame'] },
  { id: 'SquishyNumber', needs: ['physics port'] },
  { id: 'SqueezeToAbbreviate', needs: ['physics port'] },
  { id: 'Showcase: auth', label: 'slot plugin', needs: ['showcase port'] },
  { id: 'Showcase: boarding', label: 'flap plugin', needs: ['flap'] },
  { id: 'SloshGauge', needs: ['physics port'] },
  { id: 'ExampleNumber', Component: ExampleNumber },
];

/** The homepage's four cards (site/src/surfaces/homepage/examples). */
export const HOME_DEMOS: readonly ComponentType[] = [ExampleAction, ExampleCopy, ExampleRewrite, ExampleNumber];

export const status = (d: Demo) => (!d.Component ? 'planned' : d.needs?.length ? 'partial' : 'ported');
