#include "Motion.hpp"
#include <cassert>
#include <cmath>
#include <iomanip>
#include <iostream>
#include <limits>
#include <stdexcept>
using namespace torph;
#include "golden-data.hpp"
#include <set>
void close(double a, double b, double epsilon = 1e-8) {
  if (!std::isfinite(a) || std::abs(a - b) > epsilon) {
    std::cerr << std::setprecision(17) << "Expected " << b << ", got " << a
              << '\n';
    std::abort();
  }
}
Text u16(const std::string &s) { return Text(s.begin(), s.end()); }
std::vector<Text> u16s(const std::vector<std::string> &v) {
  std::vector<Text> out;
  for (auto &s : v)
    out.push_back(u16(s));
  return out;
}
std::set<Text> u16set(const std::vector<std::string> &v) {
  auto out = u16s(v);
  return {out.begin(), out.end()};
}
Box box(const Text &id, double x, double y = 0) {
  return {{id, id, {}}, x, y, 10, 20};
}
const Frame &find(const std::vector<Frame> &f, const Text &id) {
  for (auto &v : f)
    if (v.box.segment.id == id)
      return v;
  throw std::runtime_error("missing frame");
}
int main() {
  const auto goldens = loadGoldens(TORPH_TEST_DATA);
  auto &easingGoldens = goldens.easing;
  auto &carryGoldens = goldens.carry;
  auto &springGoldens = goldens.springs;
  auto &sampleGoldens = goldens.samples;
  auto &nearestGoldens = goldens.nearest;
  auto &exitGoldens = goldens.exits;
  // Guard against an empty or truncated data file passing vacuously.
  assert(easingGoldens.size() == 1111 && carryGoldens.size() == 2706 &&
         springGoldens.size() == 6 && sampleGoldens.size() == 44 &&
         nearestGoldens.size() == 4388 && exitGoldens.size() == 400);
  for (auto &r : easingGoldens) {
    auto f = parseEasing(r.ease);
    assert(f);
    if (std::abs((*f)(r.t) - r.value) > 1e-8)
      std::cerr << r.ease << " t=" << r.t << "\n";
    close((*f)(r.t), r.value);
    close(slopeAt(*f, r.t), r.slope, 1e-7);
  }
  for (auto &r : carryGoldens) {
    auto c = carry(*parseEasing(r.ease), r.velocity);
    close(c.k, r.k, 1e-7);
    close(c.curve(r.t), r.value);
  }
  for (auto &r : springGoldens) {
    auto s = spring(r.params);
    close(s.durationMs, r.duration, 0);
    assert(s.points.size() == r.points.size());
    for (size_t i = 0; i < s.points.size(); ++i)
      close(s.points[i], r.points[i], 0);
    close(s.curve(1), 1);
  }
  for (auto &r : sampleGoldens) {
    auto points =
        sampleEasing(carry(*parseEasing(r.ease), 8).curve, r.duration);
    assert(points.size() == r.points.size());
    for (size_t i = 0; i < points.size(); ++i)
      close(points[i], r.points[i], 0);
  }
  for (auto &s : {"steps(4, end)", "var(--ease)", "wobble(2)", "", "linear()",
                  "linear(0, nan)", "linear(0 20,1)", "cubic-bezier(1,2,3)"})
    assert(!parseEasing(s));
  auto base = *parseEasing("ease-in");
  close(carry(base, std::numeric_limits<double>::quiet_NaN()).k, 0);
  close(carry(base, std::numeric_limits<double>::infinity()).k,
        carry(base, 8).k);
  close(carry(base, -std::numeric_limits<double>::infinity()).k, 0);
  auto critical = spring({100, 20, 1, .001});
  assert(critical.durationMs > 0 && critical.durationMs < 10000);
  for (auto v : critical.points)
    assert(std::isfinite(v) && v >= 0 && v <= 1);
  for (auto p : {SpringParams{0, 10, 1, .001}, SpringParams{100, -1, 1, .001},
                 SpringParams{100, 10, 0, .001}}) {
    bool rejected = false;
    try {
      spring(p);
    } catch (const std::invalid_argument &) {
      rejected = true;
    }
    assert(rejected);
  }
  // Repeated identical targets preserve the curve's phase rather than starving
  // it.
  Axis axis(0);
  axis.retarget(100, 0, 400, base);
  for (int t = 1; t < 400; t += 16) {
    auto before = axis.sample(t);
    axis.retarget(100, t, 400, base);
    close(axis.sample(t).value, before.value);
  }
  close(axis.sample(400).value, 100);
  assert(axis.sample(400).settled);
  // New targets start at the sampled value and carry forward momentum.
  Axis moving(0);
  moving.retarget(100, 0, 400, base);
  auto old = moving.sample(200);
  moving.retarget(200, 200, 400, base);
  close(moving.sample(200).value, old.value);
  assert(moving.sample(200).velocity >= old.velocity - .001);
  auto carried = carry(base, old.velocity * 400 / (200 - old.value));
  auto points = sampleEasing(carried.curve, 400);
  const double progress = .125;
  const double point = progress * (points.size() - 1);
  const auto lo = static_cast<size_t>(std::floor(point));
  const double sampled =
      points[lo] + (points[lo + 1] - points[lo]) * (point - lo);
  close(moving.sample(250).value, old.value + (200 - old.value) * sampled);
  moving.retarget(-20, 250, 400, base);
  assert(std::isfinite(moving.sample(250).velocity));
  close(moving.sample(650).value, -20);
  moving.retarget(50, 700, 0, base);
  close(moving.sample(700).value, 50);
  assert(moving.sample(700).settled);
  Axis delayed(0);
  delayed.animate(0, 1, 0, 200, [](double t) { return t; }, 100);
  close(delayed.sample(50).value, 0);
  close(delayed.sample(200).value, .5);
  close(delayed.sample(300).value, 1);
  TransitionOptions options;
  options.easing = [](double t) { return t; };
  Transition transition;
  transition.reset({box(u"a", 0)});
  transition.update({box(u"a", 100), box(u"b", 30)}, 0, options);
  auto start = transition.sample(0);
  close(find(start, u"a").box.x, 0);
  close(find(start, u"b").opacity, 0);
  auto middle = transition.sample(200);
  close(find(middle, u"a").box.x, 50);
  close(find(middle, u"b").opacity, .5);
  // Interrupted arrival and persistent motion must be continuous on both axes.
  transition.update({box(u"a", 200, 80), box(u"b", 50)}, 200, options);
  auto interrupted = transition.sample(200);
  close(find(interrupted, u"a").box.x, 50);
  close(find(interrupted, u"b").opacity, .5);
  auto before = transition.sample(250);
  transition.update({box(u"a", 200, 80), box(u"b", 50)}, 250, options);
  auto after = transition.sample(250);
  close(find(before, u"a").box.x, find(after, u"a").box.x);
  // A leaving box's ID coming back: upstream never reuses an element marked
  // exiting (reconcileChildren, utils/dom.ts), so the old box carries on
  // leaving, renamed, with no jump, and a new one arrives under the ID.
  transition.update({box(u"a", 200, 80)}, 300, options, {{u"b", {80, 0}}});
  auto exiting = transition.sample(350);
  assert(find(exiting, u"b").phase == Phase::Exit);
  transition.update({box(u"a", 200, 80), box(u"b", 70)}, 350, options);
  auto returned = transition.sample(350);
  const Frame *gone = nullptr;
  for (auto &f : returned)
    if (f.box.segment.text == u"b" && f.phase == Phase::Exit)
      gone = &f;
  assert(gone && gone->box.segment.id != u"b");
  close(gone->opacity, find(exiting, u"b").opacity);
  close(gone->box.x, find(exiting, u"b").box.x);
  assert(find(returned, u"b").phase == Phase::Enter);
  close(find(returned, u"b").opacity, 0);
  transition.update({}, 500, options);
  assert(transition.active(550));
  assert(transition.sample(600).empty());
  // An emptied value holds the view's size for the morph's duration (upstream
  // holdContainerSize, utils/animate.ts): the morph completes then, not when
  // the last box has gone.
  assert(transition.active(600));
  assert(!transition.active(900));
  options.reducedMotion = true;
  transition.update({box(u"c", 7)}, 650, options);
  close(find(transition.sample(650), u"c").opacity, 1);
  assert(!transition.active(650));
  bool duplicate = false;
  try {
    transition.update({box(u"x", 0), box(u"x", 3)}, 700, options);
  } catch (const std::invalid_argument &) {
    duplicate = true;
  }
  assert(duplicate);
  assert(find(transition.sample(700), u"c").box.x == 7);
  // Anchors: every row produced by upstream's own flip.ts.
  for (auto &r : nearestGoldens) {
    auto got = nearestAnchor(r.index, u16s(r.ids), u16set(r.persistent),
                             r.backwardFirst);
    assert(got.has_value() == r.found);
    if (r.found)
      assert(*got == u16(r.anchor));
  }
  for (auto &r : exitGoldens) {
    auto got = exitAnchors(u16s(r.ids), u16set(r.leaving), u16set(r.newIds));
    assert(got.size() == r.anchors.size());
    for (auto &pair : r.anchors) {
      auto &a = got.at(u16(pair.id));
      assert(a.has_value() == pair.found);
      if (pair.found)
        assert(*a == u16(pair.anchor));
    }
  }
  options.reducedMotion = false; // the cases above end in reduced motion
  {
    // A new box starts where its backward anchor's move says it was, then
    // slides home with it.
    Transition t;
    t.reset({box(u"a", 0), box(u"b", 10)});
    t.update({box(u"a", 20), box(u"n", 30), box(u"b", 40)}, 0, options);
    close(find(t.sample(0), u"n").box.x, 30 - 20);
    close(find(t.sample(200), u"n").box.x, 10 + 20 * .5);
    close(find(t.sample(400), u"n").box.x, 30);
    // With nothing persisting before it, the anchor is the next one after.
    Transition first;
    first.reset({box(u"a", 0)});
    first.update({box(u"n", 0, 5), box(u"a", 12, 5)}, 0, options);
    close(find(first.sample(0), u"n").box.x, -12);
    close(find(first.sample(0), u"n").box.y, 0);
    // Nothing persisting at all: it simply arrives in place.
    Transition alone;
    alone.reset({box(u"a", 0)});
    alone.update({box(u"z", 9)}, 0, options);
    close(find(alone.sample(0), u"z").box.x, 9);
  }
  {
    // A leaving box travels with its forward-first anchor while it fades.
    Transition t;
    t.reset({box(u"a", 0), box(u"x", 10), box(u"b", 20)});
    t.update({box(u"a", 0), box(u"b", 5)}, 0, options);
    close(find(t.sample(0), u"x").box.x, 10);
    close(find(t.sample(80), u"x").box.x, 10 - 15 * .2);
    assert(find(t.sample(80), u"x").phase == Phase::Exit);
    // Backward when nothing persists after it.
    Transition last;
    last.reset({box(u"a", 0), box(u"x", 10)});
    last.update({box(u"a", -30)}, 0, options);
    close(find(last.sample(50), u"x").box.x, 10 - 30 * .125);
    // No anchor: it fades where the line last put it.
    Transition none;
    none.reset({box(u"x", 10)});
    none.update({box(u"y", 0)}, 0, options);
    close(find(none.sample(50), u"x").box.x, 10);
    // An explicit destination still wins.
    Transition told;
    told.reset({box(u"a", 0), box(u"x", 10), box(u"b", 20)});
    told.update({box(u"a", 0), box(u"b", 5)}, 0, options, {{u"x", {100, 0}}});
    close(find(told.sample(80), u"x").box.x, 10 + 90 * .2);
  }
  {
    // Replaced runs (upstream's classic "groups"). Linear easing here.
    auto br = [](const Text &id) { return Box{{id, u"\n", {}}, 0, 0, 0, 0}; };
    std::vector<Box> arriving{box(u"a", 100)};
    for (int i = 1; i <= 6; ++i)
      arriving.push_back(box(u"n" + Text(1, char16_t(u'0' + i)), 100 + 10 * i));
    // Six new boxes after `a`: one shape, no slide, even though `a` moved.
    Transition t;
    t.reset({box(u"a", 0)});
    t.update(arriving, 0, options);
    auto f0 = t.sample(0);
    auto &n1 = find(f0, u"n1");
    close(n1.box.x, 110);
    close(n1.scale, .8);
    close(n1.opacity, 0);
    close(n1.originX, (110 + 170) / 2.);
    close(n1.originY, 10);
    close(find(t.sample(70), u"n1").opacity, .5); // 0.35 of 400ms, linear
    close(find(t.sample(200), u"n6").scale, .9);
    close(find(t.sample(400), u"n6").scale, 1);
    close(find(f0, u"a").scale, 1);
    // Five are not a group: they arrive box by box, offset by their anchor.
    Transition five;
    five.reset({box(u"a", 0)});
    five.update(std::vector<Box>(arriving.begin(), arriving.end() - 1), 0,
                options);
    close(find(five.sample(0), u"n1").box.x, 10);
    close(find(five.sample(0), u"n1").scale, 1);
    // A new line break counts as arriving and joins the run (upstream quirk);
    // it is never drawn.
    Transition broken;
    broken.reset({box(u"a", 0)});
    broken.update({box(u"a", 0), box(u"n1", 10), box(u"n2", 20), box(u"n3", 30),
                   br(u"nl"), box(u"n4", 0, 20), box(u"n5", 10, 20)},
                  0, options);
    auto fb = broken.sample(0);
    assert(fb.size() == 6);
    close(find(fb, u"n5").scale, .8);
  }
  {
    // A leaving run of six recedes to 0.8 about its centre and fades in place.
    std::vector<Box> before{box(u"p", 0)};
    for (int i = 1; i <= 6; ++i)
      before.push_back(box(u"x" + Text(1, char16_t(u'0' + i)), 10 * i));
    Transition t;
    t.reset(before);
    t.update({box(u"p", 50)}, 0, options);
    auto x1 = find(t.sample(90), u"x1");
    close(x1.box.x, 10);   // no anchor travel
    close(x1.opacity, .5); // 0.45 of 400ms, linear
    close(x1.scale, 1 - .2 * 90 / 400.);
    close(x1.originX, (10 + 70) / 2.);
    assert(x1.phase == Phase::Exit);
    assert(t.sample(180).size() == 1); // gone once faded
    // A line break ends a leaving run: two runs of three, box by box.
    std::vector<Box> split{box(u"p", 0),
                           box(u"x1", 10),
                           box(u"x2", 20),
                           box(u"x3", 30),
                           Box{{u"nl", u"\n", {}}, 0, 0, 0, 0},
                           box(u"x4", 0, 20),
                           box(u"x5", 10, 20),
                           box(u"x6", 20, 20)};
    Transition s2;
    s2.reset(split);
    s2.update({box(u"p", 50)}, 0, options);
    auto y1 = find(s2.sample(50), u"x1");
    close(y1.scale, 1);
    close(y1.box.x, 10 + 50 * .125); // travels with its anchor `p`
    // Interrupted: an arriving group replaced again leaves from where it is,
    // with no jump in scale, opacity or position.
    Transition again;
    again.reset({box(u"a", 0)});
    std::vector<Box> six{box(u"a", 0)};
    for (int i = 1; i <= 6; ++i)
      six.push_back(box(u"n" + Text(1, char16_t(u'0' + i)), 10 * i));
    again.update(six, 0, options);
    auto mid = again.sample(100);
    again.update({box(u"a", 0)}, 100, options);
    auto after = again.sample(100);
    close(find(after, u"n3").scale, find(mid, u"n3").scale);
    close(find(after, u"n3").opacity, find(mid, u"n3").opacity);
    close(find(after, u"n3").box.x, find(mid, u"n3").box.x);
  }
  {
    // Split geometry: a word cut into letters mid-flight. Each letter carries
    // on from where the word is now, offset to where it sat inside it.
    TransitionOptions o;
    o.easing = [](double t) { return t; };
    Transition t;
    t.reset({box(u"w", 0)}, o);
    t.update({box(u"w", 100)}, 0, o); // the word is sliding right
    close(find(t.sample(200), u"w").box.x, 50);
    auto letter = [](const Text &id, double x) {
      return Box{{id, id, {}}, x, 0, 10, 20};
    };
    // Old layout: the word's layout box is already its target, x = 100.
    Transition::Splits splits{{u"a", {u"w", letter(u"a", 100)}},
                              {u"b", {u"w", letter(u"b", 110)}},
                              {u"c", {u"w", letter(u"c", 120)}}};
    // New value keeps a and b (now further right), drops c, adds n.
    t.update({box(u"a", 100), box(u"b", 110), box(u"n", 120)}, 200, o, {},
             splits);
    auto f = t.sample(200);
    for (auto &v : f)
      assert(v.box.segment.id != u"w"); // the word goes without an exit
    close(find(f, u"a").box.x, 50);
    close(find(f, u"b").box.x, 60);
    assert(find(f, u"a").phase == Phase::Persist);
    close(find(f, u"a").opacity, 1);
    assert(find(f, u"c").phase == Phase::Exit);
    close(find(f, u"c").box.x, 70);
    close(find(t.sample(600), u"b").box.x, 110);
    // `n` anchors on `b`, a persisting letter whose layout place is unchanged.
    close(find(f, u"n").box.x, 120);
  }
  std::cout << "Motion: 1111 easing samples, 2706 carry samples, 6 springs, 44 "
               "sampled curves, 4388 nearest-anchor rows, 400 exit-anchor "
               "cases, replaced-run groups, split geometry and "
               "transition invariants passed\n";
}
