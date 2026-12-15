# Torph Native

[torph](https://github.com/lochie/torph)'s animated text morphing, drawn natively on iOS and Android, for React Native, SwiftUI/UIKit and Jetpack Compose/Views.

torph's engine (segmenting, diffing, timing and every plugin's motion) is ported to C++20 and shared by both platforms; each platform draws the frames with its own text stack.

## Installation

### React Native

React Native 0.88+ on the New Architecture, iOS 16+, Android API 28+ (Android 9). torph is a [Nitro](https://nitro.margelo.com) view built against Nitro V1, which is in alpha: install the exact Nitro version below (Nitro's `latest` tag is 0.x, which won't work).

```shell
yarn add react-native-torph react-native-nitro-modules@1.0.0-alpha.nightly.138.g43e09c161101 nitro-core@1.0.0-alpha.nightly.138.g43e09c161101
```

1. Android: in `android/build.gradle`, set `minSdkVersion` to 28 or higher.
2. iOS: set the app's deployment target to iOS 16.0 (Xcode: the app target → General → Minimum Deployments; the build setting is `IPHONEOS_DEPLOYMENT_TARGET`).
3. iOS: Nitro V1 builds with Swift Package Manager, not CocoaPods (Swift 6.4+, so a current Xcode). From the app's folder, run `npx react-native spm add --deintegrate` once: it moves the template's CocoaPods setup to SwiftPM. After adding or upgrading a native package, run `npx react-native spm update`.

Then build and run as usual. Reanimated is optional; install it to pass a shared value as `value`.

### Native apps

For Compose or Views (Android API 28+, compileSdk 37), add one artifact; it carries the native engine for every ABI, so no NDK is needed:

```kotlin
dependencies {
  implementation("io.github.skylarbarrera:torph-compose:0.1.0") // Compose; includes torph-core
  // implementation("io.github.skylarbarrera:torph-core:0.1.0")  // Views only
}
```

Until it's on Maven Central, publish it locally with `./gradlew publishToMavenLocal` in `packages/torph-native/android-publish` and add `mavenLocal()` to your repositories.

SwiftUI or UIKit (iOS 16+, tvOS 16+, visionOS 1+, Mac Catalyst): in Xcode, choose **File → Add Package Dependencies…**, enter `https://github.com/skylarbarrera/torph-native`, and add the `TorphCore` library to your app target. In a `Package.swift`:

```swift
dependencies: [
  .package(url: "https://github.com/skylarbarrera/torph-native", branch: "main"),
],
targets: [
  .target(name: "MyApp", dependencies: [.product(name: "TorphCore", package: "torph-native")]),
]
```

Then `import TorphCore`. There's no AppKit view, so a Mac app uses it through Mac Catalyst.

## Usage

React Native:

```tsx
import { useState } from "react";
import { Pressable, View } from "react-native";
import { TextMorph } from "react-native-torph";

export default function App() {
  const [copied, setCopied] = useState(false);
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
      <Pressable onPress={() => setCopied((c) => !c)}>
        <TextMorph style={{ fontSize: 32 }}>{copied ? "Copied" : "Copy"}</TextMorph>
      </Pressable>
    </View>
  );
}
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
import { TextMorph, blur } from "react-native-torph";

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

Not in torph. On React Native they're in `react-native-torph/additions`; in Swift and Kotlin, in marked sections. Details are in [docs/api.md](docs/api.md#native-additions).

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
