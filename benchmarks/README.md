# Torph Native performance

Android emulator results on `emulator-5590` (arm64), a debug build on Metro, 2026-12-07, from `yarn benchmark --android <serial>` (`tools/motion-compare/bench.ts`). The app's BenchCountup dev screen runs each look on "Processing payment 1,204.42" → "Processed payment 1,299.07" (rows reorders three lines; countup counts "$100" → "$1,250"); the host times it.

## Results

**Setup** is the Android renderer's setup time for a look's first change, from its `torph.setup:<look>` trace counter, 20 samples after 2 warm-ups. **Steady** is UI-thread time per frame (framestats, HandleInputStart → SyncQueued) through a stream of changes.

| Look | Setup p95 | Steady p95 |
| --- | ---: | ---: |
| classic | 6.14 ms | 6.05 ms |
| blur | 5.50 ms | |
| slot | 6.05 ms | |
| wave | 5.59 ms | |
| mask | 6.79 ms | |
| mask (tilt 30) | 5.88 ms | 4.78 ms |
| trend | 6.06 ms | |
| odometer | 5.33 ms | |
| inflate | 5.21 ms | |
| caseless | 5.69 ms | |
| tokens | 4.95 ms | |
| ripple | 4.98 ms | |
| rows | 3.10 ms | |
| countup | 3.96 ms | |
| stamp | 5.69 ms | 5.79 ms |
| typewriter | 5.39 ms | 5.73 ms |
| roll | 3.48 ms | 4.35 ms |
| reveal | 5.19 ms | 5.11 ms |
| lookalike | 5.20 ms | 5.31 ms |
| scramble | 5.83 ms | 5.16 ms |
| flap | 5.66 ms | 5.16 ms |
| smoke | 5.35 ms | 4.58 ms |
| squash | 5.34 ms | 4.44 ms |
| neon | 5.56 ms | 4.47 ms |

Every look's setup p95 is within classic's plus 2 ms, the bar the bench checks. The steady phase ran only the looks with a steady value in the table. countup's tween from "$100" to "$1,250", driven as its 23 steps, costs 4.69 ms p95 per frame, against 4.93 ms for one classic morph of that change.

These are emulator numbers from one machine, not a claim about every device; they compare looks with each other and with classic.
