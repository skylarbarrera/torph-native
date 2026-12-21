# react-native-torph

[torph](https://github.com/lochie/torph)'s text morphing, drawn natively on iOS and Android. Overview and the SwiftUI and Compose packages: the [repository README](https://github.com/skylarbarrera/torph-native#readme). How each name maps to torph's: [docs/api.md](https://github.com/skylarbarrera/torph-native/blob/main/docs/api.md).

## Install (React Native)

React Native 0.86+ on the New Architecture, iOS 16+, Android API 28+ (Android 9). torph is a [Nitro](https://nitro.margelo.com) view: it works with `react-native-nitro-modules` 0.35.10 through 0.37.x, so an app that already has a Nitro library (react-native-mmkv 4, react-native-nitro-fetch) keeps its version. On iOS with React Native 0.88+, use Nitro 0.36 or later: Nitro 0.35 doesn't install on React Native 0.88's iOS runtime.

```shell
yarn add react-native-torph react-native-nitro-modules
```

1. Android: in `android/build.gradle`, set `minSdkVersion` to 28 or higher.
2. iOS: set the app's deployment target to iOS 16.0 (Xcode: the app target → General → Minimum Deployments; the build setting is `IPHONEOS_DEPLOYMENT_TARGET`).
3. iOS: run `pod install` in `ios/` (Expo's prebuild runs it). The library builds with CocoaPods.

Then build and run as usual. Reanimated is optional; install it to pass a shared value as `value`.

## React Native: `<TextMorph>`

```tsx
import { TextMorph, blur } from "react-native-torph";

<TextMorph plugins={[blur()]} ease={{ stiffness: 150, damping: 19 }}>{label}</TextMorph>
```

| Prop | Default | |
| --- | --- | --- |
| `children` | | The text. A lone number is formatted with `locale` and `decimals`. |
| `style` | | Text style, as `<Text>` takes it. Layout keys go to the view. |
| `plugins` | `[classic()]` | See [Plugins](#plugins). |
| `duration` | `400` | Milliseconds per morph. Ignored with a spring. |
| `ease` | `cubic-bezier(0.19, 1, 0.22, 1)` | A CSS easing, or a spring `{ stiffness, damping, mass, precision }`, which sets the duration. |
| `locale` | `"en"` | For splitting words and reading and formatting numbers. |
| `decimals` | | Fraction digits for a number. |
| `cursorIndex` | | Caret position in a single number: matches by caret instead of by place. |
| `disabled` | `false` | Swap text without animating. |
| `respectReducedMotion` | `true` | Don't animate when the system asks for reduced motion. |
| `debug` | `false` | Outline the boxes that move. |
| `onAnimationStart` | | A morph began. |
| `onAnimationComplete` | | A morph finished: everything at rest, the view's size included. |
| `onAnimationCancel` | | A new value cut a morph short. |

Native additions (not in torph):

| Prop | Default | |
| --- | --- | --- |
| `value` | | A Reanimated shared value, in place of `children`. See [Shared values](#shared-values). |
| `markStyles` | | Styles for the parts a marker names, over `style`: `fontFamily`, `fontSize`, `fontWeight`, `color`, `letterSpacing`. Type `MarkStyleProps` from `/additions`. |
| `allowFontScaling` | `true` | As on `<Text>`. |
| `testID` | | As on any view. |

Not available natively: `willChange`, `as` and `className`.

### Shared values

Give `value` a Reanimated shared value to morph from the UI thread with no React render. The layout around the view follows in the same frame. Reanimated is an optional peer dependency.

```tsx
const balance = useSharedValue(1234.5);
<TextMorph value={balance} decimals={2} style={styles.hero} />
// on the UI thread: balance.value = 1299.75
```

With a shared value, `rows({ key })` and a `mask({ from })` function run on the UI thread, so each must be a worklet.

### Handle

A `ref` gives a `TextMorphHandle`, the counterpart of torph's `useTextMorph().update`. `update(value, cursorIndex?)` shows `value` without a React render (a number is formatted with `locale` and `decimals`); it stands in for `children` until `children` changes. Test hooks are under `ref.testing` (type `TextMorphTesting` from `/additions`), described in [DEVELOPMENT.md](DEVELOPMENT.md).

## Plugins

Every torph factory is exported from the package root, and its options are typed in [`src/plugins.ts`](src/plugins.ts). Options and defaults match torph's.

| Plugin | Options |
| --- | --- |
| `classic()` | |
| `blur()` | `amount`, `rise`, `stagger` |
| `slot()` | `direction: "up" \| "down"` |
| `wave()` | `height`, `stagger` |
| `mask()` | `stagger`, `cascade: "word" \| "line"`, `letters`, `from`, `tilt`, `bounce`, `clear` |
| `inflate()` | `overshoot`, `stagger` |
| `caseless()` | |
| `ripple()` | `spread` |
| `stamp()` | `lift` |
| `typewriter()` | `keystroke` |
| `smoke()` | `rise` |
| `squash()` | `stretch`, `hop` |
| `neon()` | `color` |
| `roll()` | `direction` |
| `reveal()` | `stagger` |
| `lookalike()` | `families`, `rate` |
| `scramble()` | `glyphs`, `rate`, `stagger` |
| `flap()` | `glyphs`, `flips` |
| `trend()` | `up`, `down` |
| `odometer()` | `trend: "auto" \| "up" \| "down"` |
| `countup()` | `time`, `steps` |
| `words()` | |
| `tokens()` | |
| `rows()` | `key` |

Composition follows torph. A look that restyles text (`blur`, `slot`, `wave`, `mask`) does so by an override that wins unless an earlier plugin handles that phase, so `[classic(), wave()]` and `[wave(), classic()]` both move text by wave. `trend` adds its flash to any look: `[mask(), trend()]`.

Three plugins are not in torph. They're exported from `react-native-torph/additions`:

| Plugin | Options | |
| --- | --- | --- |
| `figure()` | | A marker: names a number's parts `figure.prefix`, `.whole`, `.group`, `.point`, `.fraction` and `.suffix` for `markStyles`. |
| `fill()` | `colors` | Fills the text left to right with a gradient, replacing its colour. One colour fills it solid. |
| `counter()` | `mode: "roll" \| "direction" \| "shift" \| "none"` | An odometer for counting labels: digits on wheels behind a fading window, on one 350 ms spring. |

Neither `figure()` nor `fill()` changes what moves. Under a fill, `trend`'s flash isn't drawn. `counter`'s place slides need exactly one figure in the text.

## iOS: `TorphCore`

```swift
import TorphCore

// SwiftUI
TextMorph(balance, style: TorphTextStyle(fontFamily: "Inter", fontSize: 36, fontWeight: 600))
  .plugins([.odometer(), .figure])
  .markStyle("figure.fraction", TorphMarkStyle(fontSize: 24))

// UIKit
let view = TextMorphView()
view.style = TorphTextStyle(fontFamily: "Inter", fontSize: 36, fontWeight: 600)
view.plugins = [.odometer(), .figure]
view.markStyles = ["figure.fraction": TorphMarkStyle(fontSize: 24)]
view.setText("$1,234.56")
```

- **`TextMorph(_:style:options:cursorIndex:animatesSize:onAnimationStart:onAnimationComplete:onAnimationCancel:)`**, with the modifiers `.plugins(_:)`, `.markStyle(_:_:)`, `.options(_:)` and `.numberSymbols(_:)`.
- **`TextMorphView`**: `style`, `plugins`, `markStyles`, `options`, `numberSymbols`, `animatesSize`, `preferredMaxLayoutWidth`, `onAnimationStart`, `onAnimationComplete`, `onAnimationCancel`, and `setText(_:cursorIndex:)`. Test hooks (`seek`, `snapshot`) are in its `Testing` extension.
- **`TorphTextStyle`**: `fontFamily`, `fontSize`, `fontWeight`, `lineHeight`, `letterSpacing`, `color`, `allowFontScaling`, `textAlign`, `fontVariant`.
- **`TextMorphOptions`**: `duration`, `ease` (a CSS easing or `spring(stiffness, damping, mass, precision)`), `locale`, `disabled`, `respectReducedMotion`, `debug`.
- **`TorphNumberSymbols`**: the separators `figure()` reads; by default the locale's.

## Android: `torph.core` and `torph.compose`

`io.github.skylarbarrera:torph-compose` (Compose) or `torph-core` (Views), API 28+. The AAR holds `libtorphcore.so` for `arm64-v8a`, `armeabi-v7a`, `x86_64` and `x86` (16 KB page aligned, C++ STL linked in) and its own R8 rules. The artifacts are built by [`android-publish`](android-publish/build.gradle); the example apps include `android-core` and `android-compose` as source projects instead.

On Android 9–11 (API 28–30) every look runs, with these differences from Android 12+:

- Blur is drawn with a mask filter on the glyphs instead of `RenderEffect`, so it costs more per frame.
- A piece whose glyphs change with their neighbours (a font's contextual alternates, such as Inter's raised `:` between digits) is found from the ink its run leaves uncovered instead of from shaped glyphs.
- A ligature is found from its advances instead of its glyph count.
- On Android 9 only, a moving piece's first frame can sit up to a pixel from where it rests, from how that version rasterizes text in a moved layer.

```kotlin
// Compose
TextMorph(
  balance,
  style = TorphTextStyle(fontSize = 36f),
  plugins = listOf(TorphPlugin.odometer(), TorphPlugin.figure),
  markStyles = mapOf("figure.fraction" to TorphMarkStyle(fontSize = 24f)),
)

// Views
val view = TextMorphView(context).apply {
  style = TorphTextStyle(typeface = ResourcesCompat.getFont(context, R.font.inter_semibold), fontSize = 36f)
  plugins = listOf(TorphPlugin.odometer(), TorphPlugin.figure)
  markStyles = mapOf("figure.fraction" to TorphMarkStyle(fontSize = 24f))
  setText("$1,234.56")
}
```

- **`TextMorph(text, modifier, style, options, plugins, cursorIndex, onAnimationStart, onAnimationComplete, onAnimationCancel, markStyles, numberSymbols, animatesSize)`**.
- **`TextMorphView`**: the same properties as on iOS, with `maxTextWidth` for `preferredMaxLayoutWidth`, and `setText(text, cursorIndex)`.
- **`TorphTextStyle`**: as on iOS, plus `typeface`; `color` is an ARGB `Int`.

## Plugins on iOS and Android

`TorphPlugin` has a member for each plugin, named as in React Native with the same options: `.blur(amount:rise:stagger:)` in Swift, `TorphPlugin.blur(amount, rise, stagger)` in Kotlin. Plugins without options are constants (`.classic`, `.figure`). The additions (`figure`, `fill`, `counter`) sit in a marked `Native additions` section.

`TorphPlugin` is open: add your own as static members (Swift) or companion extensions (Kotlin), or name any engine plugin with `TorphPlugin(named:)` / `TorphPlugin(member)`.

## Sizing

On its own, the view sizes itself (`intrinsicContentSize` on iOS, `onMeasure` on Android) and eases that size from value to value; set `animatesSize = false` for a fixed slot. Under React Native, Yoga owns the size instead: the shadow node measures each value and eases it on the morph's clock.

## Layout of the package

| | iOS | Android |
| --- | --- | --- |
| Engine | `cpp/engine` (C++20) | the same |
| Core view | `apple/`, `apple-core/` (`TorphCore`) | `android-core/` (`torph.core`) |
| SwiftUI / Compose | `TextMorph` in `TorphCore` | `android-compose/` (`torph.compose`) |
| React Native | `apple-react/`, `apple-react-kit/`, `apple-fabric/` | `android/` |

The React Native module builds on `android-core` when the app's build includes it, and compiles the same sources in otherwise, so autolinking needs nothing extra. At rest, the React Native view styles text exactly as `<Text>` does.

## License

MIT. Includes code ported from [torph](https://github.com/lochie/torph), Copyright (c) 2025 Lochie Axon, under its MIT license; both notices are in [LICENSE](LICENSE).
