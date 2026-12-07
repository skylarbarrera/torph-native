# goldens

Fixtures of what each upstream torph plugin asks of the platform, recorded from torph's own TypeScript, for the C++ engine to be tested against. No browser: torph runs in happy-dom (as its own vitest suite does) on a virtual clock, with a fake text measure and a seeded `Math.random`.

## Run it

```sh
# once, in the torph checkout: happy-dom comes from its devDependencies
(cd ~/src/torph && pnpm install --frozen-lockfile)

# record every plugin (about 2 s): writes fixtures/<plugin>.json
bun tools/motion-compare/goldens/record.ts [torphDir]           # torphDir defaults to ~/src/torph

bun tools/motion-compare/goldens/record.ts --plugin mask,rows   # some plugins only
bun tools/motion-compare/goldens/record.ts --check              # re-record in memory; exit 1 if any file would change
```

It warns when `packages/torph/src` (working tree included) differs from the pinned commit `c4c2359669224593597d5987d4be106fe6646f6b`. Such fixtures carry HEAD's sha in `commit` and a `sourceDiffersFromPinned` field.

Each case runs in its own `bun` child process (`record.ts --child <torph> <plugin> <index>`), so torph's module-level state starts fresh every time. Plugin IDs such as `\u0000prows\u00004` come from a counter that never resets, so a case's IDs don't depend on which cases ran before it.

## Compare the engine

```sh
bun tools/motion-compare/goldens/compare.ts [--plugin classic,inflate] [--case text] [--verbose] [--engine dir]
bun test tools/motion-compare/goldens/waapi.test.ts   # the Web Animations sampler it uses
```

Replays each case through the engine (`torph_goldens_driver`, same fake measure) and compares every box's visual centre, width, opacity and scale (0.1 px, 0.01) with upstream's, rebuilt from the recorded `animate` calls (`waapi.ts`) over the recorder's flow layout, at every event time and on a 5 ms grid. Boxes match by text, leaving or not, and order. Exact: which boxes are on screen, when the morph is active, and for keyframe effects the count, delays, durations, easings, fills and offsets per change. Every case runs the engine with resting poses handed on, as happy-dom reads them (see below; it changes nothing for a first change from rest). After an interruption, a mismatch on a box the engine's tween path restarted is waived and counted. A leaving box that is fully transparent on one side may be missing on the other (an invisible difference in lifetime), and those are counted too. A value tween (countup) is checked for its start in order: the destination to the reader, then every step's timer; each step is then replayed as its own change at its time. `--override <list>` drives the engine with another plugin list, to see the comparator catch it; `--dump <ms>` prints both sides' boxes at one time.

Step 6 (C5, C10, C6): rotateX and rotateY (0.05°), the perspective and transform origin while a box is turned (0.1 px), and mask's sideways clip (`clip-path: inset(0 0 0 0)`) are compared too, as values rather than projected. A translation inside a lens is its pre-projection offset on both sides. A box shows its substitute (reveal's old character) as its text. A leaving slot box that has slid all the way out of its band, or past its own edges under the sideways clip, draws nothing; the driver reports it as transparent. Upstream has removed it by then, and the engine keeps it until the change ends.

Step 8: smoke and squash (C5 in 2D). A transform list that rotates, skews or scales unevenly is sampled as CSS Transforms 2 interpolates lists (matrix decomposition past the first mismatched function) into a 2D linear part about the box's transform-origin (discrete, as upstream animates it), and that matrix (0.01), the centre it moves the box to, and `filter: blur()` (0.05 px) are compared. A linear part that is only a uniform scale is compared as the scale. `calc()` lengths of px and em terms with multipliers (`calc(0px - 0.6em * 0.7)`) parse. An animation cancelled at the very time it was made never renders (torph copying a split word's motion onto letters that leave at once): it is set aside from the effect counts, and counted.

Step 7: lookalike, scramble and flap. Their glyph writes come from the engine's C6 schedule. scramble draws from mulberry32(1) on the recorder's 16ms frame grid, so its glyphs match exactly. An event within 1e-9 ms of a sample time counts as having happened: flap's chained faces end at sums such as 300.00000000000006.

Step 8: neon and glitch (C8). text-shadow is compared as values: neon's glow (its inner shadow's blur radius, 0.1 px, and its alpha, 0 for `none`) and glitch's split (its first shadow's x offset, 0.1 px); clip-path inset's top and bottom too (0.01). `steps()` easings are sampled as CSS does. glitch's cuts are drawn from mulberry32(1) in upstream's order, so they match exactly. glitch's `translate(…) skewX(…)` is a transform list, so its skew is compared through the matrix as smoke's and squash's are. Keyframes read back by `getKeyframes()` (a split word's motion copied onto its letters) carry `computedOffset`, which isn't counted as a property.

## Fixture format

```jsonc
{
  "commit": "c4c2359…",          // the source the trace came from
  "plugin": "mask",
  "options": { "duration": 400, "respectReducedMotion": false },   // TextMorph options, every case
  "measure": { "advancePx": 10, "lineHeightPx": 20, "fontSizePx": 16, "rootOrigin": {"x":0,"y":0}, "canvas": null },
  "clock": { "frameMs": 16, "maxMs": 20000, "order": "…" },
  "random": { "algorithm": "mulberry32", "seed": 1 },
  "cases": [{
    "label": "\"hello world\" → \"hello there\" tilt 30",
    "plugins": ["mask({\"tilt\":30})"],   // TextMorph's `plugins`, exactly; nothing else is added
    "pluginOptions": { "tilt": 30 },
    "changes": [{ "t": 0, "value": "hello world" }, { "t": 100, "value": "hello there" }],
    "random": { "draws": 0 },            // Math.random() calls consumed in the whole case
    "truncated": true,                   // only if the case hadn't come to rest by maxMs
    "trace": [ /* events, in the order they happened */ ],
    "end": { "t": 600, "a11y": "hello there", "children": [ /* targets */ ], "text": "…" }
  }]
}
```

The first change, at t=0, is the static first render. Every case also has one interruption: a further change issued at a fixed virtual time while the first is still moving.

### Targets

Every element is described the same way:

```json
{ "el": 7, "role": "box", "id": "world", "kind": "row", "text": "world", "exiting": true, "lingering": true }
```

- `el`: a handle, stable within the case, numbered in the order the recorder first saw the element.
- `role`: `root`, `box` (a `torph-item`), `break` (a `<br>` item), `mover` (a slot's inner span), `sr` (the accessible text node), `text` (the plain-text run torph draws at rest, or its hidden measuring twin), or `other`.
- `id` and `kind`: the box's `torph-id` and `torph-kind`. For a mover, these are its box's.
- `text`: `textContent` when the event was recorded.
- `exiting` and `lingering`: present only when the attribute is set.

### Events

Every event has `t`, the virtual time in ms, and `type`:

| type | fields | when |
|---|---|---|
| `update` | `value` | The driver calls `morph.update(value)`. |
| `morph-start`, `morph-complete`, `morph-cancel` | | torph's `onAnimationStart`, `onAnimationComplete` and `onAnimationCancel`. |
| `animate` | `anim`, `target`, `keyframes`, `options` | `element.animate(...)`. Keyframes and options are recorded exactly as passed: property-indexed objects stay objects, and `offset`, `easing` and `composite` stay where torph put them. A numeric `options` is written as `{duration}`. Non-finite numbers are written as strings (`"Infinity"`). |
| `cancel`, `finish`, `pause`, `play`, `reverse` | `anim` | Animation `anim` was cancelled by torph, or reached its end on the clock. |
| `seek` | `anim`, `currentTime` | torph set `currentTime`, as it does when it resumes a container resize or copies a split word's motion onto its letters. |
| `rate` | `anim`, `rate` | `updatePlaybackRate` (cut-short lingering exits). |
| `timer` | `id`, `delay`, `site` | `setTimeout` or `setInterval` called from torph's source. `site` is the file, relative to `packages/torph/src`. |
| `timer-fire`, `timer-clear` | `id` | That timer fired, or was cleared before it fired. |
| `raf` | `id`, `at`, `site` | `requestAnimationFrame`. `at` is the frame it will run in. |
| `rng` | `draws` | `Math.random()` was called. `draws` is the running total so far. |
| `add`, `remove`, `transient` | `target` | A child of the root was inserted or removed. A move is not an event; `order` shows it. `transient` is a child that was added and removed again between two recorded events, such as the hidden measuring twin. |
| `order` | `children` | The root's child nodes, as `el` handles, after any `add`, `remove` or move. |
| `text` | `target` | A box's or mover's text changed, for glyph-swapping plugins (scramble, flap, reveal, lookalike). `target.text` is the new text. |
| `a11y` | `text` | The accessible text node's content was written, even with an unchanged value. |
| `style`, `attr` | `target`, `name`, `value` | The root's, a box's or a mover's `style` attribute changed (box widths, detached exits' `left`/`top`, the root's held size), or one of `torph-exiting`, `torph-lingering`, `torph-slot`, `torph-kind`, `dir`, `torph-root` changed. `torph-moving` is not recorded. |

The order of calls is exact for `animate`, animation state changes, timers, `raf`, `update` and `morph-*`. DOM events (`add`, `remove`, `order`, `text`, `a11y`, `style`, `attr`) and `rng` are coalesced. Each batch is written just before the next exact event, and after every clock step, and shows the DOM as it is at that moment. So in `countup`, `a11y` comes before the first step's `timer` because torph wrote the accessible text before it scheduled that timer. Within one batch, the events follow the order of the first mutation of each kind.

## What is deterministic, and how

- **Clock.** `setTimeout`, `setInterval`, `requestAnimationFrame`, `performance.now()` and `Date.now()` all run on one virtual clock. The loop always runs the earliest thing due. When several are due at the same time, it runs a driver change first, then a timer, then an animation that finishes, then a frame. Ties within each go in registration order. After every callback, the microtask queue is drained completely before anything else runs. That way, promise chains such as reveal's `.finished.then(animate)`, flap's chain of faces and the engine's `allSettled(...).then(check)` run at the exact virtual time their promise settled.
- **Frames.** A `requestAnimationFrame` callback runs on the first 16 ms frame strictly after it was requested. Its timestamp is that frame's time.
- **Animations.** `element.animate` returns a recorder-made `Animation` that runs on the virtual clock. It finishes at `startTime + (delay + duration × iterations + endDelay) / playbackRate`. `cancel()` rejects `finished` with an `AbortError` and replaces it. `onfinish`, `oncancel`, `currentTime`, `updatePlaybackRate`, `effect.getKeyframes()` (in Chrome's form), `getTiming()` and `getComputedTiming()` all work. `getAnimations()` on an element, with or without `subtree`, and on the document returns the animations still in effect, in creation order: running or paused ones, and finished ones that fill `forwards` or `both`.
- **Random.** `Math.random` is mulberry32 with seed 1, the same in every case. Only glitch (keyframes) and scramble (glyphs) draw from it. Feed the native engine the same stream, in order. `rng` events show where the draws happen.
- **Text measure.** Every UTF-16 code unit is 10 px wide and every line is 20 px tall, and the root sits at (0, 0). Box rects come from a small flow layout. In-flow children of the root go left to right, `<br>` starts a new line, and a box's width is its `style.width` (which torph sets from the measure) or else its text length × 10. Absolutely placed exits use their `left`, `top`, `width` and `height`. `Range` rects, `offset*` and `getBoundingClientRect` all read from this layout. The root carries `font-size: 16px; line-height: 20px`. There is no canvas, so there is no ligature shaping and no slot ink, and slot clips are 0 (`line.clear` is the line height).
- **Environment.** `CSS.supports("transition-timing-function", x)` returns true, as Chrome's does for every easing torph builds; happy-dom would refuse them all. `respectReducedMotion` is off.

Running the recorder twice produces byte-identical files (`--check` verifies this).

## Known differences from a browser

- **Mid-animation poses read as rest.** `getComputedStyle` in happy-dom does not apply running animations. When a change interrupts a running one, torph reads the box's transform and opacity as their resting inline values, and its rewritten first keyframes start from there. In a browser they would start from the pose on screen. The interruption cases are exact about structure: what is cancelled, what is created, what is resumed or seeked, and when. They are not exact about the starting poses. A native comparison should feed its engine resting poses at that moment too, or compare only the structure.
- **Transforms don't move layout reads.** Rects ignore transforms, which matches torph's own measure because it subtracts the computed translate.
- **No replaced-animation removal.** Chrome drops a finished, filling animation once a later one overrides it entirely. Here it stays in `getAnimations()` until it is cancelled.
- **Exact finish times.** An animation's `finished` settles at its exact end time. A browser would settle it at the next frame.
