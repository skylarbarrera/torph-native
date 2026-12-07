#pragma once

#include <functional>
#include <memory>
#include <string>

#include <react/renderer/core/State.h>
#include <react/renderer/graphics/Size.h>

#include "Container.hpp"

/**
 * React Native's side of the container size (the model is engine Container.hpp): the view eases
 * to each new value's size as upstream's transitionContainerSize does.
 * The shadow node measures the target and reports the eased size to Yoga; the renderer owns the
 * clock and ticks, and each tick re-applies state synchronously on the main thread (no JS hop).
 * Until the renderer starts a change, the old size is held so the new value never flashes at its
 * final size; an unstarted hold is released after a short timeout.
 */
namespace margelo::nitro::torphnative::container {

/** What the shadow node measures for a text: its size, the value it is and how its change is timed. */
struct Measured {
  facebook::react::Size target;
  std::string valueKey;
  torph::TransitionOptions timing;
};

/**
 * Shadow node, at layout: how to measure another text in this layout's context (props,
 * constraints), so text set natively can be measured before, or instead of, a commit.
 */
void remember(int tag, std::function<Measured(const std::string& text)> measure);

/** Shadow node, at adopt: where to re-apply state for this view. */
void track(int tag, std::shared_ptr<const facebook::react::State> state);

/**
 * Shadow node, at layout: the size to report for `target` (the measured text), given the
 * value it measures (`valueKey`: only a new value animates; a new constraint just snaps) and
 * how the morph is timed. `animate` false snaps (not morphing, or no motion).
 */
facebook::react::Size sizeFor(int tag, facebook::react::Size target, const std::string& valueKey,
                              const torph::TransitionOptions& timing, bool animate);

/** Renderer, main thread: the change began at `startMs` and it is `nowMs`. Lays out at once. */
void tick(int tag, double startMs, double nowMs);

/** Renderer: the size the new value lays out at (its text's own), or {NaN, NaN} if unknown. */
facebook::react::Size target(int tag);

/** Renderer: whether the size is still easing (or holding) at `nowMs`; tick until it isn't. */
bool active(int tag, double nowMs);

/**
 * Native code set the text (a Reanimated shared value on the UI thread, a native call): `text`
 * stands in for the `text` prop while that prop is still `base`, so the node measures what is
 * shown. The renderer reads the new target right after: measured here in the last layout's
 * context, it lays out at once only if the size the view reports changes. Main thread.
 */
void setText(int tag, const std::string& base, const std::string& text);

/** Shadow node, at layout: the text to measure for the `text` prop `prop` (an override, or the prop). */
std::string textFor(int tag, const std::string& prop);

/** Renderer, when the view goes. */
void forget(int tag);

} // namespace margelo::nitro::torphnative::container
