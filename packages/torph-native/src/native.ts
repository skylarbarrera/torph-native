// The Nitro view and hybrid object the components are built on, created from the spec in
// ./specs/TorphNative.nitro.ts and nitrogen's generated view config.
import { getHostComponent, getHybridObjectConstructor, type HybridRef } from 'react-native-nitro-modules';
import TorphNativeConfig from '#nitro/TorphNativeConfig.json';
import type { TorphNativeMethods, TorphNativeProps, TorphSegmenter as TorphSegmenterSpec } from './specs/TorphNative.nitro';

export type { MarkStyle, NumberSymbols, TorphNative, TorphNativeMethods, TorphNativeProps } from './specs/TorphNative.nitro';

/** The native view. Its callbacks (`hybridRef`, `onAnimation*`) are wrapped with Nitro's `callback()`. */
export const TorphNativeComponent = getHostComponent<TorphNativeProps, TorphNativeMethods>('TorphNative', () => TorphNativeConfig);

/** What `hybridRef` receives: the view's props and methods, callable from JS or a worklet. */
export type TorphNativeRef = HybridRef<TorphNativeProps, TorphNativeMethods>;

/** The engine's segmentation (`new TorphSegmenter()`). */
export type TorphSegmenter = TorphSegmenterSpec;
export const TorphSegmenter = getHybridObjectConstructor<TorphSegmenterSpec>('TorphSegmenter');
