// Match JavaScript arithmetic: no fused multiply-add, so the bezier search decides as torph does.
// In the source rather than as -ffp-contract=off, so every build of this file gets it (SwiftPM
// refuses unsafe flags from a remote package). GCC builds pass the flag (CMakeLists.txt).
#if defined(__clang__)
#pragma clang fp contract(off)
#endif
#include "Container.hpp"

#include <cmath>

namespace torph {

namespace {
// A hold the renderer never starts (no morph mounted, a dropped view) lets go after this.
constexpr double kHoldMs = 500;
} // namespace

Size ContainerSize::snap(Size target, const std::string &valueKey) {
  width_ = Axis(target.width);
  height_ = Axis(target.height);
  target_ = target;
  valueKey_ = valueKey;
  holding_ = false;
  pendingStart_ = NAN;
  ready_ = true;
  return target;
}

void ContainerSize::begin(Size target, const std::string &valueKey, const TransitionOptions &timing,
                          double startMs, bool animate) {
  if (!ready_ || !animate) {
    snap(target, valueKey);
    return;
  }
  if (valueKey == valueKey_) {
    // The same value under a new constraint: upstream's root just reflows.
    if (target.width != target_.width || target.height != target_.height) snap(target, valueKey);
    return;
  }
  auto [duration, curve] = morphEase(timing);
  width_.retarget(target.width, startMs, duration, curve);
  height_.retarget(target.height, startMs, duration, curve);
  target_ = target;
  valueKey_ = valueKey;
}

Size ContainerSize::sample(double nowMs) const {
  if (!ready_) return {NAN, NAN};
  return {width_.sample(nowMs).value, height_.sample(nowMs).value};
}

Size ContainerSize::sizeFor(Size target, const std::string &valueKey, const TransitionOptions &timing, bool animate,
                            double wallMs) {
  // The first layout, or a view that doesn't morph: nothing to ease from.
  if (!ready_ || !animate) return snap(target, valueKey);
  if (valueKey == valueKey_) {
    // The same value laid out again under a new constraint: upstream's root just reflows.
    if (target.width != target_.width || target.height != target_.height) return snap(target, valueKey);
  } else if (holding_ && !std::isnan(pendingStart_)) {
    // The renderer started this change: ease from wherever the size is now (momentum kept).
    auto [duration, curve] = morphEase(timing);
    width_.retarget(target.width, pendingStart_, duration, curve);
    height_.retarget(target.height, pendingStart_, duration, curve);
    target_ = target;
    valueKey_ = valueKey;
    holding_ = false;
    pendingStart_ = NAN;
  } else if (!holding_ && !active(std::isnan(now_) ? 0 : now_) && sample(std::isnan(now_) ? 0 : now_).width == target.width &&
             sample(std::isnan(now_) ? 0 : now_).height == target.height) {
    // A new value at the size the view already has, at rest: nothing to ease or to hold for
    // (a hero that fills its width, a scrub between values of one width).
    return snap(target, valueKey);
  } else if (!holding_) {
    // A new value, not yet started: keep the size it had.
    holding_ = true;
    holdSince_ = wallMs;
    pending_ = target;
  } else if (wallMs - holdSince_ > kHoldMs) {
    return snap(target, valueKey);
  } else {
    pending_ = target;
  }
  return sample(std::isnan(now_) ? 0 : now_);
}

void ContainerSize::tick(double startMs, double nowMs) {
  now_ = nowMs;
  if (holding_) pendingStart_ = startMs;
}

Size ContainerSize::target() const {
  if (!ready_) return {NAN, NAN};
  return holding_ ? pending_ : target_;
}

bool ContainerSize::active(double nowMs) const {
  if (!ready_) return false;
  return holding_ || !width_.sample(nowMs).settled || !height_.sample(nowMs).settled;
}

} // namespace torph
