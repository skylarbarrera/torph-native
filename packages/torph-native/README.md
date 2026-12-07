# react-native-torph-native

Native text morphing for React Native: a port of [torph](https://github.com/lochie/torph) by Lochie Axon.

The morph engine and every look are ported from torph's web library and checked frame by frame against it. torph is MIT licensed; its notice is kept in [LICENSE](LICENSE).

## Installation


```sh
npm install react-native-torph-native react-native-nitro-modules
```

> `react-native-nitro-modules` is required as this library relies on [Nitro Modules](https://nitro.margelo.com/).


## Usage

torph's `<TextMorph>`, drawn natively: the same options, the same motion (checked frame by frame against torph on the web: `tools/motion-compare`).

```tsx
import { TextMorph, blur, slot, wave } from "react-native-torph-native";

<TextMorph style={{ fontSize: 16, color: "#fff" }}>{label}</TextMorph>
<TextMorph plugins={[blur()]}>{copied ? "Copied" : "Copy"}</TextMorph>
<TextMorph locale="de" decimals={2} ease={{ stiffness: 150, damping: 19 }}>{1234.5}</TextMorph>
```

| Prop | Default | |
| --- | --- | --- |
| `children` | | The text. A lone number is formatted with `locale` and `decimals`. |
| `style` | | Text style, as `<Text>` takes it; layout keys go to the view. |
| `duration` | `400` | Milliseconds per morph. Ignored with a spring. |
| `ease` | `cubic-bezier(0.19, 1, 0.22, 1)` | A CSS easing, or `{ stiffness, damping, mass, precision }`, which sets the duration. |
| `plugins` | `[classic()]` | One or more plugins; see [Plugins](#plugins). Looks, trend and `words()` compose as upstream's: a look that restyles text (`blur`, `slot`, `wave`, `mask`, `counter`) does so by an override that wins unless an earlier plugin handles that phase, so `[classic(), wave()]` and `[wave(), classic()]` both move text by wave; the last plugin that spreads classic owns its kinds; `trend` adds its flash (`[mask(), trend()]`). Markers and `fill` sit beside them and never change what moves. |
| `markStyles` | | Styles for the ranges a marker names, over `style`, field by field: font family, size, weight, colour, letter spacing. With `figure()`: `'figure.prefix'`, `'figure.whole'`, `'figure.group'`, `'figure.point'`, `'figure.fraction'`, `'figure.suffix'`. |
| `locale` | `"en"` | Splitting words and reading and formatting numbers. |
| `decimals` | | Fraction digits for a number. |
| `cursorIndex` | | Caret position for a single number: caret matching. |
| `disabled` | `false` | Swap text without animating. |
| `respectReducedMotion` | `true` | Don't animate for reduced motion. |
| `debug` | `false` | Outline the boxes that move. |
| `onAnimationStart` / `onAnimationComplete` / `onAnimationCancel` | | A morph began; finished (all at rest, the size too); was cut short. |

The view's own size eases with the text, as torph's root does, so the layout around it follows.

### Plugins

Every factory is exported from the package root; each one's options are typed in `src/plugins.ts`.

- **Ported from torph:** `classic()`, `blur({ amount, rise, stagger })`, `slot({ direction })`, `wave({ height, stagger })`, `mask({ stagger, cascade, letters, from, tilt, bounce, clear })` (with `tilt` and every side for `from`), `trend({ up, down })`, `odometer({ trend })`, `words()`, `inflate()`, `caseless()`, `tokens()`, `ripple()`, `rows({ key })`, `countup()`, `stamp()`, `typewriter()`, `roll()`, `reveal()`, `lookalike()`, `scramble()`, `flap()`, `smoke()`, `squash()`, `neon()`.
- **Added here:** `counter({ mode })`, a counting label's digit roll; `figure()`, a marker (below); `fill({ colors })`, a decoration (below).

#### Not supported

| Plugin | Why |
| --- | --- |
| `glitch` | Its colour copies, and how text arrives after an interrupted morph, don't match Chrome yet. |
| `redline` | The old text lingers beside the new; a host would have to measure and lay out that lingering text. |
| `shatter`, `dissolve` | Excluded: shatter cuts letters with polygon masks, and dissolve's shader needs Android API 33+. |

### Plugins beyond torph's: markers and fills

Two roles join torph's looks and trend:
- A **marker** names ranges of the text.
- A **decoration** paints over the text.

Neither changes what moves, so a list composes exactly as upstream's does.

```tsx
<TextMorph
  plugins={[counter(), figure(), fill({ colors: ['#7B61FF', '#3AD1FF'] })]}
  markStyles={{ 'figure.point': { fontSize: 44 }, 'figure.fraction': { fontSize: 44 } }}
  style={{ fontFamily: 'Inter', fontWeight: '600', fontSize: 64, textAlign: 'center', width: '100%' }}
>
  {balance}
</TextMorph>
```

**`figure()`** finds each figure by its characters and the locale's separators:
- a prefix of signs and currency;
- the whole part, with its grouping separators;
- the point and the fraction;
- a suffix (`%`, `)` or currency).

One C++ definition serves every surface: the view, the layout pass, and shared values on the UI thread.

**Colour-only mark changes** repaint in place with no morph. **A size change** eases the view's size like any new value.

**`fill()`** fills the text left to right across its lines (one colour fills it solid), replacing glyph colour. Trend's flash isn't drawn under a fill yet. Motion across several figures in one string isn't supported: `counter`'s place slides need exactly one figure.

### From the UI thread: shared values

Give `value` a Reanimated shared value instead of children. Each new value goes straight to the native view on the UI thread, with no React render, and the layout around it follows in the same frame. Use it for chart scrubbing, gestures, or a value a worklet animates. Reanimated is an optional peer dependency.

```tsx
const balance = useSharedValue(1234.5);
<TextMorph value={balance} locale="en" decimals={2} style={styles.hero} />
// on the UI thread, e.g. in a gesture:  balance.value = 1299.75
```

A worklet can also call the handle directly: `ref.current.setText(text)`. Text set this way stands in for the `children` text until `children` changes.

Testing hooks, through `ref` (`TextMorphHandle`): `seek(ms)` holds every morph at that time on a virtual clock, `snapshot(padding)` returns what the screen shows as a base64 PNG.

Not available natively: `willChange`, `as`, `className` (web only).

## Without React Native

The component is a thin binding over a native view, `TorphTextView`, which apps can use directly. The core has no React Native dependency.

| Layer | iOS | Android |
| --- | --- | --- |
| Engine: matching, motion, size | `cpp/engine` (C++20) | the same |
| Core view | `TorphCore` module (`apple/`, `apple-core/`) | `android-core/`: `torph.core`, `libtorphcore.so` |
| SwiftUI / Compose | `TorphText` (in `TorphCore`) | `android-compose/`: `torph.compose.TorphText` |
| React Native binding | `apple-react/`, `apple-react-kit/`, `apple-fabric/` | `com.margelo.nitro.torphnative`, `libtorphnative.so` |

The same plugins, mark styles and separators on every surface:

```swift
import TorphCore

let morph = TorphTextView()
morph.style = TorphTextStyle(fontFamily: "SN Pro", fontSize: 36, fontWeight: 600)
morph.plugins = [.counter(), .figure]
morph.markStyles = ["figure.fraction": TorphMarkStyle(fontSize: 24)]
morph.setText("$1,234.56")      // later: morph.setText("$12,345.67") morphs
```

```kotlin
import torph.core.*

val morph = TorphTextView(context).apply {
  style = TorphTextStyle(typeface = ResourcesCompat.getFont(context, R.font.snpro_semibold), fontSize = 36f)
  plugins = listOf(TorphPlugin.counter(), TorphPlugin.figure)
  markStyles = mapOf("figure.fraction" to TorphMarkStyle(fontSize = 24f))
  setText("$1,234.56")
}
```

```swift
TorphText(balance, style: TorphTextStyle(fontFamily: "SN Pro", fontSize: 36, fontWeight: 600))
  .plugins([.blur()])
  .markStyle("figure.fraction", TorphMarkStyle(fontSize: 24))
```

```kotlin
TorphText(balance, style = TorphTextStyle(fontSize = 36f), plugins = listOf(TorphPlugin.blur()))
```

`TorphPlugin` is open: add your own as static members (Swift) or companion extensions (Kotlin), or name any engine member with `TorphPlugin(named:)` / `TorphPlugin(member)`.

Android packaging: `android-core` and `android-compose` are plain Gradle library projects an Android app includes. The React Native module builds on `:torph-core` when the app's build has it. Otherwise it compiles the same sources in, so autolinking needs nothing extra.

Sizing: on its own, the view sizes itself (`intrinsicContentSize` on iOS, `onMeasure` on Android) and eases that size from value to value, so Auto Layout or the parent layout follows each frame. Set `animatesSize = false` for a fixed slot. Under React Native, Yoga owns the size instead (`externalSizing`): the shadow node measures each value and eases it on the morph's clock. In each environment exactly one thing moves the size.

Styling: the core styles text with the platform's own APIs (`TorphSystemStyler`). The React Native binding plugs in React Native's own styling, so at rest the view is pixel-identical to `<Text>` (`tools/motion-compare/rest.ts`).

The example app has plain screens with no React Native:
- iOS: launch with `-torphCore YES` for UIKit and SwiftUI.
- Android: `adb shell am start -n torphnative.example/.NativeCoreActivity` for Views, or `.ComposeCoreActivity` for Compose.

## Contributing

- [Development workflow](CONTRIBUTING.md#development-workflow)
- [Sending a pull request](CONTRIBUTING.md#sending-a-pull-request)
- [Code of conduct](CODE_OF_CONDUCT.md)

## License

MIT. Includes code ported from [torph](https://github.com/lochie/torph), Copyright (c) 2025 Lochie Axon, under its MIT license; both notices are in [LICENSE](LICENSE).

---

Made with [create-react-native-library](https://github.com/callstack/react-native-builder-bob)
