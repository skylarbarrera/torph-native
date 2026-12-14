#pragma once

#include <cmath>
#include <string>

#include "Motion.hpp"

namespace torph {

struct Size {
  double width = 0, height = 0;
};

/**
 * Upstream's container resize (transitionContainerSize): when the value changes, the root eases
 * from the size it has to the new text's size on both axes, with upstream's momentum carry.
 *
 * One per view, owned by whoever owns the view's size:
 * - a self-sizing native view (UIKit, Android, SwiftUI, Compose) calls `begin` when it starts a
 *   change and reports `sample(now)` as its own size;
 * - a host layout that measures apart from drawing (React Native's Yoga) calls `sizeFor` at
 *   layout and the renderer calls `tick` with the morph's clock. Until the renderer starts the
 *   change, `sizeFor` holds the old size, so the new value never shows at its final size first.
 *
 * Not thread-safe: the owner serialises calls.
 */
class ContainerSize {
public:
  /** Self-sizing: the change to `target` (the measured new text) starts at `startMs`. */
  void begin(Size target, const std::string &valueKey, const TransitionOptions &timing, double startMs,
             bool animate);
  /** The eased size at `nowMs` (the target itself when nothing eases). */
  Size sample(double nowMs) const;

  /**
   * Host layout: the size to report for `target`, given the value it measures (only a new value
   * animates; the same value under a new constraint snaps). `wallMs` times out a hold the
   * renderer never starts.
   */
  Size sizeFor(Size target, const std::string &valueKey, const TransitionOptions &timing, bool animate,
               double wallMs);
  /** Host layout's renderer: the running change began at `startMs` and it is `nowMs`. */
  void tick(double startMs, double nowMs);
  /** The latest clock time `tick` gave (NaN before any). */
  double now() const { return now_; }

  /** The size the new value lays out at, or NaN × NaN before the first layout. */
  Size target() const;
  /** Whether the size still eases (or holds a new value) at `nowMs`. */
  bool active(double nowMs) const;
  /** Whether a new value waits for the renderer to start its change. */
  bool holding() const { return holding_; }

private:
  Size snap(Size target, const std::string &valueKey);

  bool ready_ = false;
  Axis width_, height_;
  Size target_{};
  std::string valueKey_;
  double now_ = NAN;
  // A new value waiting for its change to start, the size it heads for, and the start the
  // renderer gave while it waited (only a tick during the hold starts it: earlier ones were the
  // old value's).
  bool holding_ = false;
  double holdSince_ = 0;
  Size pending_{};
  double pendingStart_ = NAN;
};

} // namespace torph
