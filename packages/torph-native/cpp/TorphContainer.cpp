#include "TorphContainer.hpp"

#include <TorphNative/private/views/HybridTorphNativeComponent.hpp>
#include <react/renderer/core/ConcreteState.h>

#include <chrono>
#include <cmath>
#include <mutex>
#include <unordered_map>

namespace margelo::nitro::torphnative::container {

using namespace facebook;

namespace {

struct Entry {
  std::weak_ptr<const react::State> state;
  torph::ContainerSize size;
  // Text set natively, standing in for the `text` prop while that prop is still `base`.
  bool overridden = false;
  std::string base, text;
  // The size the last layout was given: a tick that leaves it as is needs no commit.
  torph::Size reported{NAN, NAN};
  // The last layout's measure, for text set natively.
  std::function<Measured(const std::string&)> measure;
};

std::mutex lock;
std::unordered_map<int, Entry> entries;

double wallMs() {
  using namespace std::chrono;
  return duration<double, std::milli>(steady_clock::now().time_since_epoch()).count();
}

} // namespace

void remember(int tag, std::function<Measured(const std::string& text)> measure) {
  std::scoped_lock guard(lock);
  entries[tag].measure = std::move(measure);
}

void track(int tag, std::shared_ptr<const react::State> state) {
  std::scoped_lock guard(lock);
  entries[tag].state = std::move(state);
}

react::Size sizeFor(int tag, react::Size target, const std::string& valueKey, const torph::TransitionOptions& timing,
                    bool animate) {
  std::scoped_lock guard(lock);
  auto& e = entries[tag];
  auto size = e.size.sizeFor({target.width, target.height}, valueKey, timing, animate, wallMs());
  e.reported = size;
  return {static_cast<react::Float>(size.width), static_cast<react::Float>(size.height)};
}

namespace {
// The same data again: what matters is the commit, whose layout reads the entries above.
// Immediate: Fabric commits, lays out and mounts on this (main) thread before returning.
void relayout(const std::shared_ptr<const react::State>& state) {
  if (!state) {
    return;
  }
  using Concrete = react::ConcreteState<views::HybridTorphNativeState>;
  auto latest = std::static_pointer_cast<const Concrete>(state->getMostRecentState());
  if (!latest) {
    return;
  }
  auto data = latest->getData();
  latest->updateState(std::move(data), react::EventQueue::UpdateMode::unstable_Immediate);
}
} // namespace

void tick(int tag, double startMs, double nowMs) {
  std::shared_ptr<const react::State> state;
  {
    std::scoped_lock guard(lock);
    auto found = entries.find(tag);
    if (found == entries.end()) {
      return;
    }
    auto& e = found->second;
    e.size.tick(startMs, nowMs);
    // A held change needs the commit that starts it; else only a size that moved does.
    auto now = e.size.sample(nowMs);
    if (!e.size.holding() && now.width == e.reported.width && now.height == e.reported.height) {
      return;
    }
    state = e.state.lock();
  }
  relayout(state);
}

void setText(int tag, const std::string& base, const std::string& text) {
  std::shared_ptr<const react::State> state;
  std::function<Measured(const std::string&)> measure;
  {
    std::scoped_lock guard(lock);
    auto found = entries.find(tag);
    if (found == entries.end()) {
      return;
    }
    auto& e = found->second;
    e.overridden = true;
    e.base = base;
    e.text = text;
    state = e.state.lock();
    measure = e.measure;
  }
  if (measure) {
    // Measured as the next layout would: when the size it reports stays (a held change, a value
    // of the same size), the layout would change nothing, and the target is already known.
    auto m = measure(text);
    std::scoped_lock guard(lock);
    auto found = entries.find(tag);
    if (found == entries.end()) {
      return;
    }
    auto& e = found->second;
    auto size = e.size.sizeFor({m.target.width, m.target.height}, m.valueKey, m.timing, true, wallMs());
    if (size.width == e.reported.width && size.height == e.reported.height) {
      return;
    }
  }
  relayout(state);
}

std::string textFor(int tag, const std::string& prop) {
  std::scoped_lock guard(lock);
  auto found = entries.find(tag);
  if (found == entries.end() || !found->second.overridden) {
    return prop;
  }
  auto& e = found->second;
  if (e.base != prop) {
    // React set a new value since: the prop wins from here on.
    e.overridden = false;
    return prop;
  }
  return e.text;
}

react::Size target(int tag) {
  std::scoped_lock guard(lock);
  auto found = entries.find(tag);
  if (found == entries.end()) {
    return {NAN, NAN};
  }
  auto size = found->second.size.target();
  return {static_cast<react::Float>(size.width), static_cast<react::Float>(size.height)};
}

bool active(int tag, double nowMs) {
  std::scoped_lock guard(lock);
  auto found = entries.find(tag);
  return found != entries.end() && found->second.size.active(nowMs);
}

void forget(int tag) {
  std::scoped_lock guard(lock);
  entries.erase(tag);
}

} // namespace margelo::nitro::torphnative::container
