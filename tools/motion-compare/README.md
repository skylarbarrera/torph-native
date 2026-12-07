# motion-compare

Frame-by-frame check that the native engine (`packages/torph-native/cpp/engine`) moves text exactly as Torph does on the web. For every change in Torph's own test corpus, it captures the web's poses and the engine's poses at the same times, compares them, and writes a report.

Current result, at torph `c4c2359`: **500/500** (125 changes × classic, slot, blur, wave). That is about 175,000 poses, with the worst error 0.033px. Opacity, blur and clip match exactly.

| Tool | Checks | Needs |
|---|---|---|
| `compare.ts` | the engine's poses against torph in Chrome, every change in torph's corpus | a torph checkout |
| `legacy.ts` | the engine's output for every saved case is byte-identical to the baseline | `out/cases` from a `compare.ts` run |
| `testbench.ts` | torph's 83 testbench checks against the engine, on the host | nothing |
| `goldens/` | the engine against fixtures recorded from torph's TypeScript ([goldens/README.md](goldens/README.md)) | nothing to compare; a torph checkout to record |
| `oracle.ts`, `visual.ts` | what iOS and Android draw, box by box and frame by frame, against Chrome | devices, a torph checkout |
| `testbench-device.ts` | the testbench's 83 checks plus layout and ink checks, on devices | devices, a Release build |
| `rest.ts`, `api.ts`, `surfaces.ts`, `bridge.ts` | text at rest vs `<Text>`, the RN API, every native surface, the frame bridges | devices |
| `app.ts` | `counter()` against an app's counting label | devices, reference frames, `apps/react-native-example/local/` (the font) |

Device tools drive the example app's dev screens (`apps/react-native-example/src/dev/`): they serve a harness on localhost (Android through `adb reverse`) and the app opens the screen the harness names at launch. Paths come from flags (`--torph`, `--out`, `--ref`) with defaults under `tools/motion-compare/out/`; `ANDROID_HOME` locates `adb`.

## Run it

```sh
# 1. Capture from Torph in headless Chrome, then compare (≈20 min for every look)
yarn motion:compare --torph ~/src/torph

# 2. After an engine change: replay the saved captures, no browser (≈7 s)
yarn motion:replay
```

Both build the driver first (`cmake` target `torph_compare_driver` in `out/engine-build`, outside the package). Both exit 1 if anything fails or is skipped.

| Flag | Default | |
|---|---|---|
| `--torph <dir>` | (required to capture) | A torph checkout. The engine is pinned to `c4c2359…`; any other commit gets a warning. |
| `--replay [dir]` | `out/cases` | Compare against saved captures instead of capturing. |
| `--preset a,b` | every look | `classic,slot,blur,wave,mask,mask?cascade=line,mask?letters=true,mask?from=auto,trend,mask\|trend`: the engine's preset names, options as a query, a plugin list joined by `\|`. |
| `--case <text>` | all | Keep cases whose label contains this text (case-insensitive). |
| `--out <dir>` | `tools/motion-compare/out` | |
| `--tol-px` | `0.1` | Position and width (px). |
| `--tol-opacity` | `0.02` | |
| `--tol-blur` | `0.15` | Blur radius (px). |
| `--tol-clip` | `0.02` | Clip inset, as a share of the box. |
| `--font` | `16px -apple-system, …` | |
| `--chrome <path>` | system Chrome | Any Chromium. Playwright drives it; no browser download. |

## Upstream's checks: `testbench.ts`

```sh
bun tools/motion-compare/testbench.ts [--torph ~/src/torph] [--case <text>]
```

Runs every `TestCase.verify` and `NumberCase.verify` from torph's `packages/test-cases` (the repo's copy, or `--torph`'s) against the engine's own `segment`, `diff` and `number` (`testbench-driver.cpp`, one run per call, Intl.Segmenter's pieces fed back as `compare.ts` does). The ID counter carries from call to call, as upstream's module-level counters do. IDs keep upstream's namespaces (`\0pclassic\0<n>`, `\0n<n>`); only counter values differ, which the checks never read. Current result: **83/83** (51 text, 32 numbers). On device, `testbench-device.ts` runs the same checks through `engineSegmentation()` (the `TorphSegmenter` hybrid object).

## On device: `visual.ts`

`compare.ts` checks the engine's numbers. `visual.ts` checks what iOS and Android actually draw, against what the web draws, frame by frame.

```sh
# Metro running on 8097, the example app installed on each device
bun tools/motion-compare/visual.ts --torph ~/src/torph --android emulator-5590 --ios <simulator udid> [--case copy]
```

How it works:

1. The harness serves cases on `localhost:8098`. Android gets it through `adb reverse`; the iOS simulator shares localhost.
2. It relaunches the app. On launch the app finds the harness and opens its Lab screen.
3. The Lab shows each change and holds it at each requested time with `TextMorph`'s `seek(ms)` (a virtual clock: no frame loop). It reads the screen back with `snapshot(padding)` (Android `PixelCopy`, iOS `drawHierarchy`) and posts every frame back.
4. Chrome captures the same cases at each device's pixel density, using the app's own font files.

Output is `out/visual/visual.html` (a filmstrip of web, Android and iOS per time) and `out/visual/visual.json`.

What's measured, per frame, on ink (1 − luminance) on white:

- the centroid's offset in points
- ink amount (opacity and coverage)
- sharpness (edge energy per unit of ink, which blur lowers)

Each platform is measured from its **own** resting frame. Rasterisers differ: Chrome on macOS draws text about 17% heavier than Android at every weight. The static difference is reported per case, and the motion is what gets compared.

Cases live in `visual.ts` (`CASES`): the site's own looks (classic, blur, slot, wave, mask, trend, odometer), in the site's fonts, plus a few static probes (weights, RTL at rest).

Odometer is checked here, not in `compare.ts`: on the web a wheel is a column of digits in one box, which the per-box comparison doesn't model; the device frames show the turn itself.

The example app's Metro ignores `out/` (`metro.config.js`): files written there would otherwise reload the app mid-run.

## On one clock, box by box: `oracle.ts`

```sh
bun tools/motion-compare/oracle.ts --torph ~/src/torph --android emulator-5590 --ios <simulator udid> [--case interrupt]
```

`visual.ts`'s successor: both sides run the same timestamped script, `[{ t, change: "…" }, { t, sample: true }, …]` (ms from the script's start, after the case's first value `a` settles), so a second change mid-motion reproduces exactly.

- **Web:** a virtual clock in the page. `setTimeout`/`setInterval`/`requestAnimationFrame`, `performance.now` and `Date.now` are fake; every Web Animation is paused at birth and placed from the clock, and finished for real once the clock passes its end (so `finished` and `onfinish` fire as torph waits on them). Time advances event by event (the next timer, else the next 60 Hz frame), with microtasks and events flushed after each.
- **Native:** `TextMorph`'s `seekScript(t)` (native `seek(-1 - t)`) holds one virtual clock at script time `t`; a change made while scripted lands at that time, with no jump. `capture(padding)` (native `snapshot(-1 - padding)`) returns JSON: root bounds, the composited frame, and per box (a moving piece, or the whole text at rest) its id, text, phase, opacity, frame and an image with every other box hidden (`TorphScriptProbe`). `seek(ms ≥ 0)` and `snapshot(padding ≥ 0)` are unchanged.
- **Compared per sample:** each box (matched by torph's id, else text, phase and order): centroid within 0.5 pt of the web's beyond the platform's rest offset; ink within 5 points of the box's own full ink; spatial colour (device image aligned on the web's, ±1 px): of the pixels inked on both sides, ≥95% whose ink colour (255 − rgb as a unit vector) agrees within 24/255 per channel (the strict per-channel share is reported); centroids are compared from each box's own rest offset, which is checked on its own; the visible text (every visible box's characters); the root's bounds within 0.5 pt beyond the rest difference.
- **Allowances** (`ALLOW`): each known platform difference with its reason, printed with how often it was used. Anything else fails, as do a missing device capture, an unknown preset or a box without an image.
- Cases: `visual.ts`'s 19, plus interruptions (classic, blur, mask: a second change at 120 ms). Output: `out/oracle/oracle.json` and `out/oracle/frames/<platform>/<case>/<t>/{frame,box-N}.png`.

### 3D looks

`roll-turn`, `roll-down`, `interrupt-roll`, `reveal-turn`, `interrupt-reveal`, `mask-tilt`, `mask-left`, `mask-right-tilt`, `interrupt-mask-tilt`. A case's `options` go to the web factory and, as a query, to the engine member (`mask?from=right&tilt=30`). roll mints a face ID per value from a counter that the web's placeholder first value advances once more, so roll faces pair by text. reveal's ink is a share of each box's fullest frame for the glyph it shows (it swaps glyphs mid-morph). The allowances these cases use (`edge-on`, `layer-ink`, `turn-rest`, `turn-interp`, `sides-edge`) are measured in `ALLOW`.

### Glyph programs (C6)

`lookalike-step`, `interrupt-lookalike`, `scramble-in`, `interrupt-scramble`, `flap-board`, `interrupt-flap`. scramble is compared glyph for glyph: for scramble, reveal and flap the page starts the script on a 60 Hz frame and seeds `Math.random` with mulberry32(1), and the native renderer, when its script clock starts, reseeds the engine the same way and puts its frame grid at the script's start (`chainFrames`: a chained turn starts on the first frame at or past the last one's end). The page's clock finishes an animation only in a frame (as a browser settles `finished` in its frame update), puts frame k at k·(1000/60), and treats times within a microsecond as equal.

### 2D transforms (C5): smoke, squash

`smoke-wisp`, `smoke-rise` (rise 2), `interrupt-smoke`, `squash-hop`, `squash-drop` (stretch 0.3, hop 8px), `interrupt-squash`. Both looks write whole transform lists (rotate, skewX, uneven scale) that the engine interpolates as CSS Transforms 2 does: function by function while the lists match, the rest by 2D matrix decomposition (Chrome's: translate, rotate, an xy shear, scale). The frame carries the result as a 2D linear part about a per-box origin (`Frame::ma…mOriginY`, squash's baseline). squash's hop given in px ("8px") is CSS px, scaled to device px on Android (`TransitionOptions::cssPx`).

### Glyph copies (C8): neon, glitch

`neon-on`, `interrupt-neon` (and, until glitch was cut, `glitch-cut`, `interrupt-glitch`). neon's halo is two blurred copies of the glyphs under them (the text's colour); glitch's chromatic split is two tinted glyph copies, and its cuts are drawn from Math.random, which the page seeds with mulberry32(1) at the script's start as for scramble. Each glitch cut's `translate(…) skewX(…)` is a C5 transform list in the engine, so its skew reaches the screen through the 2D linear part (`Frame::ma…md`, about the box's centre), as smoke's and squash's do.

### glitch is cut

Allow-list entries these looks added: `blur-tail` (smoke's heavy blur) and `end-frame` (a sample on a morph's end).

Its engine plugin stays, goldens-tested (3/3), but it has no public surface: the JS, Swift and Kotlin factories are gone, and so are its lab, bench and oracle rows. It is still oracle-testable with `--case glitch`.
- The ligature gap behind its first failure is fixed (see "Ligature cases").
- Retried after that fix, it still fails on both platforms:
  - The split copies' colour is 66–89% chroma against Chrome's. The left copy is clipped on device where Chrome shows it.
  - After the interruption, arriving letters sit up to 6.7pt from Chrome's for about 300ms.

### Ligature cases

These are `lig-classic`, `lig-classic-fi`, `lig-stamp`, `lig-ripple`, `lig-lookalike` and `lig-typewriter`: fi, fl and ffi in SN Pro, in whole-word and per-letter looks.
- Before the fix, every look but typewriter differed from Chrome on both platforms.
- The cause: a box the engine joins over the previous change's segments (a ligature, a run) that leaves before it was ever drawn whole had no source on either renderer. It vanished at the change instead of fading.
- Both renderers now build such a box from its parts. Android's `joinedOf` and iOS's `earlierSegmentWithIdentifier:` read the joined ID greedily against the IDs drawn last.
- Rest is untouched: rest.ts stays at 0 px.

## The testbench on devices: `testbench-device.ts`

```sh
bun tools/motion-compare/testbench-device.ts --ios <udid> --android <serial> [--only <text>] [--per-screen N]
```

Launches a Release build of the example app into its runner (`apps/react-native-example/src/dev/runner.tsx`): iOS through `-torphRunPort/-torphRunShard/-torphRunShards` launch arguments, Android through `adb reverse tcp:8099`. The runner runs torph's 83 verify checks, then plays every case on the scripted clock and checks rest, bounds, size, alignment, lines, jumps, the join at the end and tabular digits from the view's own capture, and posts each change's rest and first-frame PNGs for the host's ink check. Several devices split the cases. Current result: iOS 83/83; Android 80/83, the 3 failures being the known ink cases.

## The legacy guard: `legacy.ts`

```sh
bun tools/motion-compare/legacy.ts --save   # record the baseline (out/legacy/baseline.json)
bun tools/motion-compare/legacy.ts          # rebuild the driver, compare every saved case
```

Every saved `compare.ts` case's full driver output (poses at every sampled time, IDs, groups) must stay byte-identical: a pass count can hide one case getting better while another gets worse. Current result: 1250/1250.

## Frame bridges: `bridge.ts`

```sh
bun tools/motion-compare/bridge.ts --android emulator-5590 --ios <simulator udid>   # Metro on
```

Two Frames with every field set to a distinct value (frame 1 = frame 0 + 100; bools, phase and `rollDir` swapped) go through each bridge's real writer and are read back by field name: JNI `packFrames` → Kotlin `TorphFrame` (any debuggable build, once per process); ObjC++ `TorphMorphFrame initWithFrame:` → Swift (launched with `-torphBridgeTest YES`). Results go to the log under `TorphBridge`. React Native's snapshot path carries pixels only, no Frame fields. Run it before appending any Frame field. `--negative` is the control: both writers give each frame the other frame's values and swap `turnX` and `turnY` (Android: `settings put global torph_bridge_negative 1`, set by the tool; iOS: `-torphBridgeNegative YES`), and each platform must FAIL on every field (the tool checks all 43 by name; iOS logs the result in numbered parts, as the unified log cuts a line near 1 KB).

## The other device checks: `rest.ts` and `api.ts`

```sh
bun tools/motion-compare/rest.ts --android emulator-5590 --ios <udid>   # at rest vs <Text>: 0 px is the bar
bun tools/motion-compare/api.ts  --android emulator-5590 --ios <udid>   # every option and callback
```

`rest.ts`: the app opens its parity screen (12 specimens: fonts, tracking, line height, emoji, RTL, a joining script, wrapping, scaling). It shows them as `<Text>` and then as `TextMorph` in each look, and the harness diffs the device's own screenshots. Exit 1 on any differing pixel.

Run `rest.ts`, `api.ts` and `surfaces.ts` after any change to the native views. A refactor should leave every number unchanged.

## Against a host app: `app.ts`

`counter` is matched to an iOS app's own counting label (a reference counting label), not to torph on the web.

```sh
bun tools/motion-compare/app.ts --ref <frames dir> --ios <udid>         # pixel for pixel
bun tools/motion-compare/app.ts --ref <frames dir> --android <serial>   # glyph positions and ink
```

- The reference frames come from the app's real renderer, compiled as a small standalone simulator app outside this repo and frozen at fixed times through its test clock. Each case directory holds `<ms>.png` plus `cases.json`, `meta.json` and the label's per-element poses.
- iOS result: 12 cases × 22 times, 0 differing pixels (>24/255), at most 3/255 anywhere. The cases cover roll, rollFollowingValueDirection and shift; places gained and lost; the home balance (centred, 64/44pt cents, the "7." nudge); and the gradient fill.
- Android draws with its own rasteriser, so the reference is drawn at the emulator's 2.625x and compared geometrically. Every glyph is within 0.83pt at every frame, with ink 96–105% of the label's.
- On iOS, React Native resolves the font by its PostScript name (`FTRegolaNeue-Bold`); a family name silently falls back to the system font.
- Keep a case's view plus padding inside the screen. PixelCopy stretches a region that runs off the window: Android cases are 330pt wide with 30pt padding.

## The plugin API on every surface: `surfaces.ts`

```sh
bun tools/motion-compare/surfaces.ts --ios <udid> --android <serial>   # UIKit, SwiftUI, Views, Compose
bun tools/motion-compare/api.ts --ios <udid> / --android <serial>      # React Native (25 checks)
```

Each platform's probe drives the public builders through the same steps on "$1,204.42" with `[counter(), figure()]` and the cents styled smaller:
- **Size:** equals a plain text view of the same runs.
- **A colour-only mark:** repaints with no morph.
- **The same under a fill:** changes nothing.
- **A smaller cents size:** eases through the widths between.
- **Toggling the marker and the locale:** reshapes to each reference.

The probes are the iOS app with `-torphSurfaces YES` and the Android `SurfacesActivity`. React Native's checks, in the API lab, add:
- plugin order through the serializer;
- fill with trend in both orders, and with one colour;
- a widening shared value easing Yoga's width.

## What it writes

- `out/report.html`: one row per case, with the worst error per metric. Hover a cell to see when and on which segment.
- `out/report.json`: the same data, without the frames.
- `out/series.json`: every frame, web and engine side by side. Use it to plot or diff one case.
- `out/cases/<preset>--<case>.in`: the exact driver input. To replay a single case:
  `tools/motion-compare/out/engine-build/torph_compare_driver < tools/motion-compare/out/cases/classic--rtl-text-hebrew-1.in`
- `out/cases/<preset>--<case>.json`: that case's web capture, which `--replay` reads.

## How it works

1. **Web side (`capture.js`, runs in the page).**
   - Torph rests as plain text, with no boxes to measure. So the first value arrives from a placeholder (`·`), and every arrival animation is paused at its end. The root's own resize animation is *finished* instead, because Torph reads a resize in flight off the wall clock.
   - The change under test then runs. Only the animations it starts are seeked, to each time: every 15ms up to 480ms, or every 30ms up to 1.5s for spring presets.
   - At each time it reads every box's rect (the inner mover for number slots), opacity, blur, and `clip-path` inset. A number slot's fixed mask is not read as a clip.
   - It also reads the font metrics the engine needs: line height, the slot padding (Torph's ink clip), and paragraph direction.
2. **Engine side (`torph_compare_driver`, `cpp/engine/tests/compare-driver.cpp`).**
   - The driver replays the same change through `Session`, using the browser's measured boxes, segmentation, and joining-script characters. It prints each segment's on-screen pose at the same times.
   - Segmentation is on demand: the driver prints `missing <text>` and the harness answers with `Intl.Segmenter`.
3. **Compare (`compare.ts`).**
   - IDs correspond in order, because matching is proven equal by the engine's own fixtures. A split word's letters are `<word>:<n>` on both sides.
   - Compared per frame: centre x/y, width (skipped while rotated), opacity, blur and clip.
   - A pose invisible on both sides (faded or fully clipped) is not compared. A pose visible on the web with no engine segment fails the case.

Driver input, one key per line; strings are UTF-16 hex, and `-` means empty:

```
preset <name>
font <fontSize> <lineHeight|0=normal> <slotTop> <slotBottom>
rtl <0|1>
decimal <text>   currency <text>   shaped <text>
from <text>
seg <n> { <text> <byWord> <count> <piece>… }
a <text> <n> { x y w h }        letters <n> { box unit x y w h }
b <text> <n> { x y w h }        times <n> { ms }
end
```

## Upstream behaviours it pinned down

Each of these first showed up as a failing row:

- **Slot↔text kind change.** Torph measures a box by its top edge, and a slot's box includes the ink padding. A box that turns into a slot, or out of one, therefore starts its move `slotTop` px off. Engine: `TransitionOptions::slotTop`.
- **Line clear.** With `line-height: normal`, the clear a digit slides is `offsetHeight / lines + slotTop + slotBottom` for the *new* value. Engine: `lineClear = 0` applies that rule.
- **RTL paragraphs.** The root takes `dir="auto"`, so in-flow boxes hang from the right edge and ride the root's width animation. An arriving box's anchor is measured while the root still has the old width. A leaving box is placed on its own and does not ride. Engine: `TransitionOptions::rtl`.
- **Padded slots leave from whole pixels.** A box whose rect differs from its layout size by ≥0.5px is detached from its rounded offsets.
- **Staggered FLIP.** Wave (enter) and blur (enter, exit) put the layout move inside the staggered keyframes. Engine: `Hook::flipStagger`.
- **Joining scripts** (Arabic, Indic, Thai, …) split into letters but share one box across neighbours. The driver applies the same joins.

## Gotchas

- When editing the engine in another checkout and syncing it in, use `rsync -rlpgoD --checksum`, **not** `rsync -a`. `-a` restores old mtimes, so CMake skips the rebuild and replay tests a stale driver.
- The pinned commit matters. A newer torph can change behaviour, so recapture and read the failures before changing tolerances.
- This compares geometry, opacity, blur and clip, not pixels. Pixel parity of glyphs at rest is covered separately on device.
