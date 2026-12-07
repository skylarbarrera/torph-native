# motion-compare

Checks that the native engine and the iOS/Android renderers move text the way torph does on the web. These are the tools behind the site's side-by-sides and the numbers in the README.

| Tool | Checks | Needs |
|---|---|---|
| `goldens/` | the engine against fixtures recorded from torph's source ([goldens/README.md](goldens/README.md)) | nothing (a torph checkout to re-record) |
| `testbench.ts` | torph's 83 testbench checks against the engine | nothing |
| `compare.ts` | the engine's poses against torph in Chrome, for every change in torph's corpus | a torph checkout |
| `legacy.ts` | the engine's output stays byte-identical to a saved baseline | a `compare.ts` run |
| `oracle.ts` | what iOS and Android draw, box by box, against Chrome on one clock | devices, a torph checkout |
| `testbench-device.ts` | the testbench's checks plus layout checks, on devices | devices, a Release build |
| `rest.ts`, `api.ts`, `surfaces.ts`, `bridge.ts` | text at rest vs `<Text>`, the RN API, every native surface, the frame bridges | devices |
| `bench.ts` | setup and per-frame cost of each look against classic | a device |
| `app.ts` | `counter()` against an app's counting label | devices, reference frames, the local font |

The device tools drive the example app's dev screens (`apps/react-native-example/src/dev/`). The tool serves a small harness on localhost (Android reaches it through `adb reverse`); at launch the app opens the screen the harness asks for. Paths come from flags (`--torph`, `--out`, `--ref`), with output under `tools/motion-compare/out/`.

## Engine checks (host only)

```sh
yarn verify                                       # goldens + torph's 83 testbench checks
yarn motion:compare --torph /path/to/torph        # capture from Chrome and compare (about 20 min)
yarn motion:replay                                # re-compare saved captures after an engine change (seconds)
bun tools/motion-compare/legacy.ts --save         # record the output baseline
bun tools/motion-compare/legacy.ts                # check the output is unchanged
```

`compare.ts` runs each change in torph's corpus in headless Chrome, seeks every animation it starts to fixed times (every 15 ms up to 480 ms; every 30 ms up to 1.5 s for springs), and reads each box's rect, opacity, blur and clip. The engine replays the same change from the browser's measured boxes (`cpp/engine/tests/compare-driver.cpp`) and prints its poses at the same times. Tolerances: 0.1 px, 0.02 opacity, 0.15 px blur, 2% clip. Results go to `out/report.html`.

## On devices: how a side-by-side is made

```sh
bun tools/motion-compare/oracle.ts --torph /path/to/torph --android <serial> --ios <udid> [--case <text>]
```

1. Each case is a timestamped script, `[{ t, change }, { t, sample }]`, run identically on both sides, so an interruption mid-motion reproduces exactly.
2. **Web:** the page runs on a virtual clock (timers, `requestAnimationFrame`, `performance.now`, Web Animations), advanced event by event. `Math.random` is seeded for scramble and glitch.
3. **Native:** `ref.testing.seekScript(t)` holds the view's clock at script time `t`, and `ref.testing.capture()` returns every box's id, text, opacity, frame and an image of it alone.
4. **Compared per sample, per box:** the ink centroid within 0.5 pt (from each box's own rest offset), the ink amount within 5%, ink colour, the visible text, and the root's bounds.
5. Known platform differences (line metrics, rasteriser, fallback fonts) are listed in `ALLOW` with their measured size and reason. Anything larger fails.

Output: `out/oracle/oracle.json` and `out/oracle/frames/<platform>/<case>/<t>/`. The site's side-by-side page is built from these frames.

```sh
bun tools/motion-compare/testbench-device.ts --ios <udid> --android <serial> [--per-screen 8]
bun tools/motion-compare/rest.ts --ios <udid> --android <serial>      # 0 px vs <Text> is the bar
bun tools/motion-compare/api.ts  --ios <udid> --android <serial>
bun tools/motion-compare/bridge.ts --ios <udid> --android <serial> [--negative]
```

`testbench-device.ts` runs torph's checks in the app, then plays every case on the scripted clock and checks rest, bounds, size, alignment, lines and the first frame against rest. Several devices split the cases. `bridge.ts` round-trips every frame field through the JNI and ObjC++ bridges; `--negative` must make every field fail.

## Behaviours of torph it pinned down

Each first showed up as a failing row:

- **Slot ↔ text kind change.** torph measures a box by its top edge, and a slot's box includes the ink padding, so a box that becomes a slot (or stops being one) starts its move `slotTop` px off.
- **Line clear.** With `line-height: normal`, the distance a digit slides is `offsetHeight / lines + slotTop + slotBottom` of the new value.
- **RTL paragraphs.** In-flow boxes hang from the right edge and ride the root's width animation; an arriving box's anchor is measured at the old width; a leaving box doesn't ride.
- **Padded slots leave from whole pixels.** A box whose rect differs from its layout size by 0.5 px or more is detached from its rounded offsets.
- **Staggered FLIP.** wave (enter) and blur (enter, exit) put the layout move inside the staggered keyframes.
- **Joining scripts** (Arabic, Indic, Thai) split into letters but share one box across neighbours.

## Notes

- The goldens and `compare.ts` are pinned to torph `0450bb4`. A newer torph can change behaviour: recapture and read the failures before touching tolerances.
- The example app's Metro ignores `out/`, so captures written there don't reload the app mid-run.
