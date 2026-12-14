# Engine

A C++20 port of torph's text and number matching, motion and plugins (torph 0.2.0, `packages/torph/src`). It has no dependency on React Native, fonts or the operating system: the host passes in UTF-16 text, ICU word and grapheme boundaries, currency classification and the locale's decimal separator, and draws the frames it gets back.

## Files

- `Engine`: segmentation, ID allocation and diffing, as torph's `segmentText`, `diffSegments` and `segmentNumber`.
- `Motion`: easing (keywords, `cubic-bezier()`, `linear()`, `steps()`), springs, momentum and the transition planner.
- `Presets`: each plugin as data the planner runs: for each segment kind, an enter, persist and exit hook made of tweens.
- `Tween`: value tweens, such as `countup`'s.
- `Session`: what a renderer uses. `setText()` returns segments; the renderer measures one box per segment and passes them to `layout()`, then draws `sample(now)` until `active(now)` is false.
- `Marks`: the parts a marker names, for `markStyles`.
- `Container`: the view's eased size.

Each renderer owns one session and uses it from one thread. Keep text as UTF-16 code units, unpaired surrogates included, as torph's character morphing splits with `split("")`.

Floating-point contraction is off in every build, so the bezier solver makes the same decisions as JavaScript: each source file sets `#pragma clang fp contract(off)`, and GCC builds pass `-ffp-contract=off`. Don't add a file without the pragma.

One intended difference: a critically damped spring uses its analytic limit, where torph divides by zero at a damping ratio of exactly 1.

Tests are described in [DEVELOPMENT.md](../../DEVELOPMENT.md#engine-tests).
