// Native additions: everything here is not in torph. Each one's reason is in the README's
// "Native additions" section.
//
//   import { figure, type MarkStyleProps } from 'react-native-torph-native/additions';

// Styled parts: a marker plugin names ranges, and TextMorph's `markStyles` prop styles them.
export { figure } from './plugins';
export { type MarkStyleProps } from './TextMorph';

// App-specific plugins.
export { counter, fill, type CounterOptions, type FillOptions } from './plugins';

// mask's sides, as its `from` takes them (torph keeps the type private).
export { type MaskSide } from './plugins';

// TextMorph's `value` prop: a Reanimated shared value.
export { type SharedValueLike } from './shared';

// A segmentation engine with its own ID counter (the main entry's segmentText etc. share one).
export { engineSegmentation, type EngineSegmentation } from './segmenter';

// Testing: the type of `ref.current.testing` (seek, seekScript, snapshot, capture).
export { type TextMorphTesting } from './TextMorph';

// The Nitro view and segmenter the components are built on.
export * from './specs/TorphNative.nitro';
