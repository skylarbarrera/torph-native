# Torph Native

[torph](https://github.com/lochie/torph)'s animated text morphing, drawn natively on iOS and Android, for React Native, SwiftUI/UIKit and Jetpack Compose/Views.

torph's engine (segmenting, diffing, timing and every plugin's motion) is ported to C++20 and shared by both platforms; each platform draws the frames with its own text stack.

## Installation

```shell
yarn add react-native-torph-native react-native-nitro-modules nitro-core
```

React Native 0.88+ on the New Architecture. For SwiftUI or UIKit (iOS 16+), add `packages/torph-native` as a Swift package (`TorphCore`). For Compose or Views (Android API 31+), use the Gradle projects `packages/torph-native/android-core` and `android-compose`.

## Usage

React Native:

```tsx
import { TextMorph } from "react-native-torph-native";

<TextMorph>Hello world</TextMorph>;
```

SwiftUI:

```swift
TextMorph("Hello world", style: TorphTextStyle(fontSize: 32))
```

Compose:

```kotlin
TextMorph("Hello world", style = TorphTextStyle(fontSize = 32f))
```

Props and options are in the [package README](packages/torph-native/README.md).

### Numbers

Numeric words morph by place value, as in torph: digits slide along the block axis and the symbols around them travel with the places they belong to.

```tsx
// 1,204 → 1,318 rolls the hundreds and tens, leaves the thousands alone
<TextMorph>{`$${total.toLocaleString("en")}`}</TextMorph>;
```

For a field somebody is typing in, pass the caret position so the update matches by position rather than by place value:

```tsx
<TextMorph cursorIndex={caret}>{value}</TextMorph>
```

### Plugins

Plugins change how text is cut up and how it moves, with torph's factories and option names:

```tsx
import { TextMorph, blur } from "react-native-torph-native";

<TextMorph plugins={[blur()]}>{copied ? "Copied" : "Copy"}</TextMorph>;
```

```swift
TextMorph(label).plugins([.blur()])
```

```kotlin
TextMorph(label, plugins = listOf(TorphPlugin.blur()))
```

Available: `classic`, `blur`, `slot`, `wave`, `mask`, `trend`, `odometer`, `inflate`, `caseless`, `tokens`, `ripple`, `rows`, `countup`, `stamp`, `typewriter`, `roll`, `reveal`, `lookalike`, `scramble`, `flap`, `smoke`, `squash`, `neon` and `words`. Frame costs per look are in [benchmarks](benchmarks/README.md).

### Spring Animations

```tsx
<TextMorph ease={{ stiffness: 200, damping: 20 }}>Hello world</TextMorph>
```

## Differences from torph

The API keeps torph's names, options and defaults. [docs/api.md](docs/api.md) maps every name. In short:

- `TorphPlugin` describes a plugin the engine runs, so you can't write plugin hooks.
- Not supported: `glitch`, `redline`, `shatter` and `dissolve`.
- Web only: `className`, `as`, `willChange` and `MorphController`.
- `useTextMorph` is `ref.update(value, cursorIndex)` on React Native, and `setText` on the native views.
- Swift and Kotlin take text, not numbers, and write a spring `ease` as `"spring(…)"`.
- Text wraps at the width it's offered, as each platform's `Text` does. torph's root is `nowrap`, so on the web a line breaks only at a newline.

## Native additions

Not in torph. On React Native they're in `react-native-torph-native/additions`; in Swift and Kotlin, in marked sections. Details are in [docs/api.md](docs/api.md#native-additions).

- `figure()` and `markStyles` style a number's parts, such as a smaller fraction.
- `counter()` and `fill()`: a counting-label odometer and a gradient fill.
- `value` takes a Reanimated shared value, so a morph can start on the UI thread.
- `engineSegmentation()` and `ref.testing` are for the testbench and verification, not apps.

## See it

The site runs torph from a local checkout: `~/src/torph`, or set `TORPH_DIR`.

```sh
TORPH_DIR=/path/to/torph yarn site:dev   # http://localhost:5173: torph beside native recordings, and the testbench
yarn example:react-native   # Metro for the React Native testbench, then:
yarn example:react-native:ios    # first time: cd apps/react-native-example && npx react-native spm update
yarn example:react-native:android
yarn example:swiftui        # opens the SwiftUI example in Xcode
yarn example:compose        # installs the Compose example
```

`apps/react-native-example` is torph.dev/testbench as a React Native app. Its **Dev** button opens the screens the verification tools drive.

# Contributing

## Install dependencies

```sh
yarn install
```

## Dev

```sh
yarn dev          # Metro for the React Native example, the library from source
yarn site:dev
```

## Verify

```sh
yarn typecheck
yarn test
yarn verify       # the engine against torph's recorded morphs (72 cases) and torph's 83 testbench checks
```

How the side-by-sides and device checks are produced: [docs/verification.md](docs/verification.md). Engine internals: [DEVELOPMENT.md](packages/torph-native/DEVELOPMENT.md). `yarn sync-cases` re-copies `packages/test-cases` from a torph checkout.

# Acknowledgements

- The engine and every plugin are a port of [torph](https://github.com/lochie/torph) by Lochie Axon. MIT licensed; both notices are in [LICENSE](LICENSE).
- The test cases (`packages/test-cases`) and the site's testbench are copied from torph, and torph's web morph is the reference every native result is checked against.
