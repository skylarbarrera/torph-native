# Development

Working on the library. For the API, see [README.md](README.md).

## Layout

The engine in [`cpp/engine`](cpp/engine) is plain C++20 with no dependency on React Native, fonts or the operating system; its [README](cpp/engine/README.md) describes its files and the contract with a renderer. Everything else draws what it returns:

- `apple-core/`: the engine's Objective-C++ face (`TorphMorpher`) and TextKit layout.
- `apple/`: `TextMorphView`, `TextMorph` and the Core Text renderer, in Swift.
- `android-core/`: `TextMorphView`, the renderer, and the engine's JNI bridge (`libtorphcore.so`).
- `android-compose/`: the Compose `TextMorph`.
- `src/`, `apple-react*/`, `apple-fabric/`, `android/`, `cpp/Torph*`: the React Native binding, a [Nitro](https://nitro.margelo.com/) view (react-native-nitro-modules 0.35). `nitrogen/generated` is generated from `src/specs` and `nitro.json` by `yarn nitrogen`.
- iOS builds the binding with CocoaPods (`TorphNative.podspec`): one pod and one Swift module, `TorphNative`, holding the engine, the core (`apple-core`, `apple`) and the binding. Under Swift Package Manager (the root `Package.swift`) the core is its own targets, so `apple/` imports `TorphCoreKit` only `#if SWIFT_PACKAGE`. An app's own Swift can't `import TorphNative` (a Nitro module, built with C++ interop); the UIKit and SwiftUI API is for apps that add the Swift package.

## Engine tests

From `cpp/engine`:

```sh
cmake -S . -B build -DTORPH_ENGINE_TESTS=ON
cmake --build build
ctest --test-dir build --output-on-failure
bun tests/goldens.ts build/torph_engine_driver
```

- `ctest` runs the unit tests: easing, springs, plugins, composition, effects, marks and the container.
- `tests/goldens.json` holds every segmentation call torph's testbench makes, with torph's outputs; `tests/goldens.ts` replays them.
- `tests/*-goldens.tsv` hold torph's easing, momentum and anchor values, read at run time.
- `torph_goldens_driver` replays a morph recorded from torph, for [`tools/motion-compare/goldens`](../../tools/motion-compare/goldens); `torph_compare_driver` replays one change and prints every pose.
- `-DTORPH_ENGINE_SANITIZERS=ON` adds AddressSanitizer and UndefinedBehaviorSanitizer.

To regenerate the goldens from a torph checkout:

```sh
bun tests/export-motion.ts /path/to/torph
bun tests/export-anchors.ts /path/to/torph
EXPORT_GOLDENS=tests/goldens.json bun tests/corpus.ts /path/to/torph build/torph_engine_driver
```

## Test hooks

These let a test hold a morph at an exact time and read back what is drawn, to compare the native views with torph in Chrome frame by frame. None runs unless called, and none changes how a morph looks. On React Native they're on `ref.testing`; on the native views, in the `Testing` extension (Swift) or section (Kotlin).

- `seek(ms)`: freezes every morph `ms` after its change, on a virtual clock that starts after the live one so the old value is at rest. `NaN` resumes the live clock. The view's size follows the same clock.
- `seekScript(t)` (`seek(-1 - t)` natively): script mode, one virtual clock held at `t`. A change made in script mode lands at the script's current time, so a second change mid-morph interrupts the first exactly as it would live. It also restarts scramble's 60 Hz frame grid and reseeds its random draws.
- `snapshot(padding)`: the screen around the view, grown by `padding` on each side, as a base64 PNG.
- `capture(padding)` (`snapshot(-1 - padding)` natively), in script mode: JSON with the view's bounds and composited frame, and for each box its id, text, phase, opacity, frame, glyph boxes and an image of it alone. See `TorphScriptProbe` on each platform.
- `tweenTrace`: the order a value tween (`countup`) announces its destination and schedules its steps.
- `TorphSegmenter` (Nitro) and `engineSegmentation()`: the engine's `segmentText`, `diffSegments` and `segmentNumber` in torph's shapes, so torph's testbench checks can run against them.

### Engine options for comparison

- `TransitionOptions::restPose`: an interrupted box hands on its resting pose, as the goldens recorder reads it mid-animation.
- `TransitionOptions::chainFrames`: a chained effect starts on the frame after the previous one ends, as a browser does; off, exactly at its end, as the recorder does.
- `Transition::seed` / `Session::seed`: reseed scramble's random draws to match torph's `Math.random`.
- `effectsStarted()`: the effects the last update started, to compare with torph's `animate` calls.

### Frame bridge round trip

Checks that every field of the engine's `Frame` reaches the renderer unchanged across the language bridge: two frames are built with every field set to a distinct value, and each property the renderer reads is checked against its field.

- iOS: `apple/TorphBridgeTest.swift`. Launch with `-torphBridgeTest YES`; `-torphBridgeNegative YES` swaps two fields and must fail. Results are logged under `TorphBridge`.
- Android: `TorphFrame.roundTrip`. Runs in debug builds, or when the global setting `torph_bridge_test` is 1; `torph_bridge_negative` is the negative control.
