# Verification

How torph-native is checked against torph. Every tool named here is in [`tools/motion-compare`](../tools/motion-compare/README.md), which documents its flags and output.

## On the host

```sh
yarn verify    # goldens (72 cases) and torph's testbench checks (83)
yarn test      # the library's unit tests and the Web Animations sampler
```

- **Goldens** (`tools/motion-compare/goldens`): torph's own TypeScript runs each plugin in happy-dom on a virtual clock, with a fixed text measure and a seeded `Math.random`. The recorder writes every animation torph asks for. The engine replays the same changes, and every box's pose and every effect's timing must match.
- **Testbench** (`tools/motion-compare/testbench.ts`): torph's 83 `verify` checks from `packages/test-cases`, run against the engine's own segmentation, diffing and number parsing.
- **Legacy guard** (`legacy.ts`): every saved case's full engine output must stay byte-identical across a change (1250/1250).
- **Against Chrome** (`compare.ts`): every change in torph's corpus, captured from torph in headless Chrome and replayed through the engine, pose by pose (500/500 across classic, slot, blur and wave).

## A side-by-side

A side-by-side starts from one script: timestamped changes and sample times on a scripted clock, so a second change mid-motion lands at the same instant everywhere. Chrome runs torph under a virtual clock that fakes timers and pins every Web Animation. The iOS simulator and the Android emulator run the same script through `TextMorph`'s test clock (`ref.testing.seekScript`). At each sample, both sides report every moving box: position, size, opacity, ink and an image of it alone. The boxes are matched by torph's IDs and compared box by box against fixed tolerances. Where the platforms truly differ, such as a rasteriser's weight or how a 3D turn reads edge-on, the difference is allow-listed in `oracle.ts` with its reason and its measured size, and anything outside the list fails.

`oracle.ts` runs the script; `visual.ts` is the earlier frame-by-frame filmstrip. The site (`yarn site:dev`) shows torph beside the device recordings.

## On devices

The device tools drive the React Native example's dev screens (`apps/react-native-example/src/dev/`). Each tool serves a harness on localhost (Android through `adb reverse`), and the app opens the screen the harness names at launch.

| Tool | What must hold | Current result |
| --- | --- | --- |
| `rest.ts` | each look at rest draws exactly what `<Text>` draws | 0 differing px, iOS and Android |
| `testbench-device.ts` | the 83 checks, plus rest, bounds, size, alignment, jumps, the join at the end and ink, from the view's own capture | iOS 83/83; Android 80/83 (3 known ink cases) |
| `api.ts` | every React Native option and callback | |
| `surfaces.ts` | the plugin API on UIKit, SwiftUI, Views and Compose | |
| `bridge.ts` | every frame field crosses each bridge intact | |
| `bench.ts` | per-look frame cost ([benchmarks](../benchmarks/README.md)) | |

`app.ts` checks `counter()` against an app's counting label. It needs that app's reference frames and the licensed font, kept in the gitignored `apps/react-native-example/local/`.
