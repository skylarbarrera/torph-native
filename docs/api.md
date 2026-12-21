# API map: torph → torph-native

Upstream is torph 0.2.0 at `0450bb4` (`torph`, `torph/react`, `torph/plugins/*`). Swift and Kotlin use the same names in their own idiom: labelled parameters, `UIColor`/ARGB `Int` for colours, and plugins without options as constants (`.caseless`).

Status:
- **same**: matches torph.
- **renamed → fixed**: ours had another name and now uses torph's.
- **missing**: torph has it and we don't; the note says why.
- **native addition**: not in torph. Each is also listed in the README's "Native additions".

Counts, by table row: same 45 · renamed → fixed 8 · missing 13 · native addition 14 · removed 1 (RN `preset`).

## `TextMorph` props (`torph/react` `TextMorphProps`)

| torph | React Native | Swift | Kotlin | Status |
| --- | --- | --- | --- | --- |
| `children: ReactNode` (a lone number is formatted) | `children` | `TextMorph(_ text:)`, `setText(_:)` | `TextMorph(text)`, `setText(text)` | same (Swift and Kotlin take a `String`; see `decimals`) |
| `style` | `style` (RN `TextStyle`) | `style: TorphTextStyle` | `style: TorphTextStyle` | same |
| `className` | — | — | — | missing: web only (CSS) |
| `as` | — | — | — | missing: web only (DOM element) |
| `duration = 400` | `duration` | `TextMorphOptions.duration` | `TextMorphOptions.duration` | renamed → fixed (Swift and Kotlin had `durationMs`) |
| `ease = "cubic-bezier(0.19, 1, 0.22, 1)"` (string or `SpringParams`) | `ease` | `options.ease` (string) | `options.ease` (string) | same (Swift and Kotlin write a spring as `"spring(stiffness, damping, mass, precision)"`) |
| `locale = "en"` (`Intl.LocalesArgument`) | `locale` (string) | `options.locale` | `options.locale` | same (a BCP 47 string, not an array or `Intl.Locale`) |
| `decimals` | `decimals` | — | — | same on RN; missing on Swift and Kotlin: they take text, so format the number before passing it |
| `cursorIndex` | `cursorIndex` | `cursorIndex:` | `cursorIndex` | renamed → fixed (Swift and Kotlin had `cursor`) |
| `disabled = false` | `disabled` | `options.disabled` | `options.disabled` | same |
| `respectReducedMotion = true` | `respectReducedMotion` | `options.respectReducedMotion` | `options.respectReducedMotion` | same |
| `debug = false` | `debug` | `options.debug` | `options.debug` | same |
| `willChange` | — | — | — | missing: a CSS compositing hint; native frames are already drawn on the GPU |
| `plugins = [classic()]` | `plugins` | `.plugins(_:)`, `view.plugins` | `plugins`, `view.plugins` | same |
| `onAnimationStart` | `onAnimationStart` | `onAnimationStart` | `onAnimationStart` | same |
| `onAnimationComplete` | `onAnimationComplete` | `onAnimationComplete` | `onAnimationComplete` | same |
| `onAnimationCancel` | `onAnimationCancel` | `onAnimationCancel` | `onAnimationCancel` | same (added to SwiftUI and Compose `TextMorph`; the views already had it) |
| — | `preset` | — | — | removed from RN: a by-name copy of `plugins` |

## Imperative API and components

| torph | React Native | Swift | Kotlin | Status |
| --- | --- | --- | --- | --- |
| `TextMorph` (component) | `TextMorph` | `TextMorph` (SwiftUI), `TextMorphView` (UIKit) | `TextMorph` (Compose), `TextMorphView` (Views) | same (Swift and Kotlin also have `TextMorphView`, the UIKit and Android Views view) |
| `useTextMorph(options) → { ref, update }` | `ref.update(value, cursorIndex?)` | `setText(_:cursorIndex:)` | `setText(text, cursorIndex)` | renamed → fixed on RN (was `ref.setText`). There's no hook: RN has no element to attach a controller to, so `update` is on the `TextMorph` ref. The views keep `setText`, as `UILabel`/`TextView` do |
| `MorphController` | — | — | — | missing: it drives a DOM element |
| `DEFAULT_AS` | — | — | — | missing: web only |
| `DEFAULT_TEXT_MORPH_OPTIONS` | `DEFAULT_TEXT_MORPH_OPTIONS` | `TextMorphOptions()` | `TextMorphOptions()` | same (added to RN; same values) |
| `TextMorphProps` (type) | `TextMorphProps` | — | — | same |
| `TextMorphOptions` (type) | — | `TextMorphOptions` | `TextMorphOptions` | same (RN has no separate type: the props are the options) |

## Plugins (`torph/plugins/*` and `torph`'s built-ins)

Each factory takes torph's options with torph's defaults. RN exports each options type under torph's name (`BlurOptions` …).

| torph | Options (default) | RN | Swift / Kotlin | Status |
| --- | --- | --- | --- | --- |
| `classic()` | | `classic()` | `.classic` | same |
| `blur()` | `amount = "0.1em"`, `rise = "0.35em"`, `stagger = 0.15` | `blur()` | `.blur(amount:rise:stagger:)` | same |
| `caseless()` | | `caseless()` | `.caseless` | same |
| `countup()` | `time = 1000`, `steps = 24` | `countup()` | `.countup(time:steps:)` | same |
| `flap()` | `glyphs = " A–Z0–9:"`, `flips = 6` | `flap()` | `.flap(glyphs:flips:)` | same |
| `inflate()` | `overshoot = 0.2`, `stagger = 0.1` | `inflate()` | `.inflate(overshoot:stagger:)` | same |
| `lookalike()` | `families` (torph's), `rate = 45` | `lookalike()` | `.lookalike(families:rate:)` | same |
| `mask()` | `tilt = 0`, `stagger = 0.04`, `cascade = "word"`, `letters = false`, `from = "below"`, `bounce = false`, `clear = 0.25` | `mask()` | `.mask(…)`, `.mask(from: closure, …)` | same (with a shared `value`, a `from` function must be a worklet) |
| `neon()` | `color = "currentColor"` | `neon()` | `.neon(color:)` | same |
| `odometer()` | `trend: Trend = "auto"` | `odometer()`, type `Trend` | `.odometer(trend:)` | same (`Trend` type added to RN) |
| `reveal()` | `stagger = 0.08` | `reveal()` | `.reveal(stagger:)` | same |
| `ripple()` | `spread = 0.06` | `ripple()` | `.ripple(spread:)` | same |
| `roll()` | `direction = "up"` | `roll()` | `.roll(direction:)` | same |
| `rows()` | `key = (line) => line` | `rows()` | `.rows`, `.rows(key:)` | same (with a shared `value`, `key` must be a worklet) |
| `scramble()` | `glyphs = "a–z0–9"`, `rate = 40`, `stagger = 0.08` | `scramble()` | `.scramble(glyphs:rate:stagger:)` | same |
| `slot()` | `direction = "up"` | `slot()` | `.slot(direction:)` | renamed → fixed (Swift and Kotlin had `slot(down: Bool)`) |
| `smoke()` | `rise = 1.4` | `smoke()` | `.smoke(rise:)` | same |
| `squash()` | `stretch = 0.5`, `hop = "0.6em"` | `squash()` | `.squash(stretch:hop:)` | same |
| `stamp()` | `lift = 1.8` | `stamp()` | `.stamp(lift:)` | same |
| `tokens()` | | `tokens()` | `.tokens` | same |
| `trend()` | `up = "#4ade80"`, `down = "#ff6b6b"` | `trend()` | `.trend(up:down:)` | same |
| `typewriter()` | `keystroke = 45` | `typewriter()` | `.typewriter(keystroke:)` | same |
| `wave()` | `height = "0.6em"`, `stagger = 0.12` | `wave()` | `.wave(height:stagger:)` | same |
| `words()` | | `words()` | `.words` | same |
| `glitch()` | `colors = ["#ff2a6d", "#05d9e8"]`, `cuts = 7` | — | — | missing: the engine runs it, but its colour copies and its recovery from an interrupted morph don't match the browser yet |
| `redline()` | `linger = 1.5`, `removed`, `added` | — | — | missing: struck-out text stays beside the new text, which the host would have to lay out |
| `shatter()` | `spread = 0.5` | — | — | missing: it cuts letters with polygon masks, which have no cheap native equivalent |
| `dissolve()` | `grain = 0.3` | — | — | missing: its shader needs Android API 33 |
| `fade()`, `groups()`, `numbers()`, `scale()` | | — | — | missing: building blocks for writing your own plugin's hooks; the native engine runs plugins it knows, not JS hooks |

## Types and helpers (`torph`)

| torph | React Native | Swift / Kotlin | Status |
| --- | --- | --- | --- |
| `TorphPlugin` | `TorphPlugin` | `TorphPlugin` | same name. It describes a plugin the engine runs, not torph's hooks object |
| `ClaimContext`, `SegmentContext`, `MotionContext`, `RunContext`, `Hooks`, `HookSet`, `KindSpec`, `RunHooks`, `Motion` | — | — | missing (9): for writing plugin hooks, which native can't run |
| `SpringParams` | `SpringParams` | — (string ease) | renamed → fixed (RN had `TextMorphSpring`) |
| `segmentText` | `segmentText` | `TorphSegmenter.segmentText` (JSON) | same (added to RN on the engine; its plugin-list argument isn't taken) |
| `diffSegments` | `diffSegments` | `TorphSegmenter.diffSegments` (JSON) | same (added to RN on the engine; `DiffOptions` isn't taken) |
| `segmentNumber` | `segmentNumber` | `TorphSegmenter.segmentNumber` (JSON) | same (added to RN on the engine) |
| `Segment` | `Segment` | — | renamed → fixed (was `EngineSegment`) |
| `NumberSegment` | `NumberSegment` | — | renamed → fixed (was `EngineNumberSegment`) |
| `DiffResult` | `DiffResult` | — | renamed → fixed (was `EngineDiff`) |
| `DiffOptions` | — | — | missing: plugin lists and a caret aren't passed through the segmenter binding |
| `decimalSeparator` | `decimalSeparator` | `TorphNumberSymbols.of(locale).decimal` | same (added to RN) |
| `isNumericWord` | — | — | missing: the engine has it in C++, with no binding |
| `BlurOptions` … `WaveOptions` | same names | labelled parameters | same |

## Native additions

RN: `import { … } from "react-native-torph/additions"`. Swift: the `// MARK: - Native additions` and `// MARK: - Testing` extensions. Kotlin: the `Native additions` and `Testing` sections.

| Addition | React Native | Swift | Kotlin | Why |
| --- | --- | --- | --- | --- |
| `figure()` | `figure()` | `.figure` | `TorphPlugin.figure` | Styled parts: names a number's parts |
| `markStyles` | prop, type `MarkStyleProps` | `.markStyle(_:_:)`, `view.markStyles`, `TorphMarkStyle` | `markStyles`, `TorphMarkStyle` | Styled parts: styles the named parts |
| number separators | — | `TorphNumberSymbols`, `.numberSymbols(_:)` | `TorphNumberSymbols`, `numberSymbols` | Styled parts: the separators `figure` reads |
| `counter()` | `counter()` | `.counter(mode:)` | `TorphPlugin.counter(mode)` | A counting label's odometer, on one spring |
| `fill()` | `fill()` | `.fill(colors:)` | `TorphPlugin.fill(colors)` | A gradient fill |
| shared value | `value` prop, `SharedValueLike` | — | — | Reanimated: morph from the UI thread |
| `MaskSide` | type | — | — | torph keeps the type private |
| `engineSegmentation()` | `engineSegmentation()`, `EngineSegmentation` | `TorphSegmenter` | `TorphSegmenter` | An engine with its own ID counter, for the testbench |
| Nitro objects | `TorphNativeComponent`, `TorphSegmenter` … | — | — | What the RN component is built on |
| test hooks | `ref.testing.seek/seekScript/snapshot/capture`, `TextMorphTesting` | `seek(_:)`, `snapshot(padding:)`, `tweenTrace` | `seek`, `snapshot`, `tweenTrace` | Testbench and verify: a virtual clock and frames |
| RN view props | `allowFontScaling`, `testID` | — | — | React Native's own |
| sizing | — | `animatesSize`, `preferredMaxLayoutWidth`, `externalSizing`, `drop()` | `animatesSize`, `maxTextWidth`, `externalSizing` | A native view sizes itself; the RN host sizes it through Yoga |
| styling | — | `TorphTextStyle`, `TorphTextStyler` | `TorphTextStyle`, `TorphTextStyler` | Native has no CSS: a style struct and a hook to style text |
| engine string | — | `TextMorphOptions.preset`, `TorphPlugin(named:)` | `TextMorphOptions.preset`, `TorphPlugin(member)` | The plugin list as the engine reads it; `plugins` is the usual way |
