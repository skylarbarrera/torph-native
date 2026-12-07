# react-native-example

[torph.dev/testbench](https://torph.dev/testbench) as a React Native app: the same cases, controls and demos, on the native engine. Each case's checks run on launch through the engine's segmentation; **Run checks** plays every case on a scripted clock and checks the layout around each change. **Styled parts** shows `figure()` and `markStyles`.

```sh
yarn install
yarn example:react-native           # Metro
yarn example:react-native:ios       # first time: cd apps/react-native-example && npx react-native spm update
yarn example:react-native:android
```

iOS builds with Swift Package Manager; `ios/Podfile` only lets the React Native CLI find the project. The cases are the repo's `packages/test-cases`. Inter and SN Pro are under the SIL Open Font License (`licenses/`).

**Dev** (top right) opens the screens `tools/motion-compare` drives: the labs, the parity specimens, the countup bench and the device runner (`src/dev/`). A harness on localhost opens them directly at launch. The gitignored `local/` holds one licensed face for `tools/motion-compare/app.ts`; without it the app uses Inter.

Not ported from the web testbench: the DOM checks, **Copy issue**, the kerning and long-text demos' DOM measurements, and the bundle-size footer.
