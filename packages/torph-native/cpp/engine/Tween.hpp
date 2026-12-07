#pragma once
// C7, value tweens (upstream plugins/countup and index.ts play()/passing()).
#include "Engine.hpp"

namespace torph {
// One value on the way, and when it shows (ms after the tween starts).
struct TweenFrame {
  Text value;
  double at;
};
// upstream countup's tween(from, to): the values a figure counts through,
// evenly spaced in time over `timeMs` and eased in value (1 − (1 − t)³), each
// formatted as the destination is (its decimals, its grouping, its prefix and
// suffix; English separators), the last the destination itself, repeats
// dropped. Empty: no tween (either side not a figure, or the same number).
std::vector<TweenFrame> countupFrames(const Text &from, const Text &to,
                                      double timeMs = 1000, int steps = 24);

// What a tween does as it starts, in upstream's order: the reader hears the
// destination (syncAccessibleText) before any step is scheduled (setTimeout per
// frame, `at` ms from the start).
struct TweenEvent {
  enum Kind { Announce, Schedule } kind;
  Text text; // Announce: the destination; Schedule: the step's value
  double at = 0;
};

// One view's tween, on the caller's clock (the renderer's: seekable). Each
// step is its own morph from what's shown (upstream passing()); a new value
// cancels the steps still to come and tweens from what is shown then; the
// tween as a whole completes or cancels once.
class ValueTween {
  std::vector<TweenFrame> frames;
  double startedAt = 0;
  size_t next = 0;
  bool live = false;

public:
  // A new destination: the events of its start, in order (none when there is
  // nothing to tween: the value then morphs directly).
  std::vector<TweenEvent> start(const Text &destination,
                                std::vector<TweenFrame> steps, double nowMs);
  // The next step due by `nowMs`, each once and in order.
  std::optional<Text> due(double nowMs);
  // When the next step is due (NaN: none).
  double nextAt() const;
  // Steps still to come.
  bool pending() const { return live && next < frames.size(); }
  // Whether it is running: started and not yet past its last step.
  bool running() const { return live; }
  // A new value arrived: the steps still to come are dropped. Returns whether
  // a tween was running (it cancels, once).
  bool cancel();
};
} // namespace torph
