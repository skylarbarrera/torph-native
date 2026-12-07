// C1 effect tracks: Web Animations sampling, lifetime and interruption, through
// inflate (upstream plugins/inflate). Reference values are hand-derived from the
// Web Animations spec; tools/motion-compare/goldens holds the engine to
// upstream's recorded traces.
#include "Session.hpp"
#include <cassert>
#include <cmath>
#include <iostream>
using namespace torph;

static Platform latin() {
  return {[](const Text &s, bool byWord) {
            std::vector<Text> out;
            if (!byWord) {
              for (auto c : s)
                out.push_back(Text(1, c));
              return out;
            }
            Text run;
            for (auto c : s) {
              bool space = c == u' ';
              if (!run.empty() && (run.back() == u' ') != space) {
                out.push_back(run);
                run.clear();
              }
              run += c;
            }
            if (!run.empty())
              out.push_back(run);
            return out;
          },
          [](char16_t c) { return c == u'$'; }, u"."};
}
static std::vector<Box> lineOf(const Segments &segments) {
  std::vector<Box> boxes;
  double x = 0;
  for (auto &s : segments) {
    double w = 10.0 * s.text.size();
    boxes.push_back({{}, x, 0, w, 20});
    x += w;
  }
  return boxes;
}
static bool near(double a, double b, double tol = 1e-9) {
  return std::abs(a - b) <= tol;
}
static std::vector<const Frame *> all(const std::vector<Frame> &f, const Text &text,
                                      Phase phase) {
  std::vector<const Frame *> out;
  for (auto &v : f)
    if (v.box.segment.text == text && v.phase == phase)
      out.push_back(&v);
  return out;
}

int main() {
  // Computed offsets: first 0, last 1, the rest spaced between known ones.
  {
    auto o = computedOffsets({std::nullopt, .6, std::nullopt});
    assert(o == (std::vector<double>{0, .6, 1}));
    o = computedOffsets({0., std::nullopt, std::nullopt, .9});
    assert(near(o[1], .3) && near(o[2], .6));
    o = computedOffsets({std::nullopt});
    assert(o == std::vector<double>{1});
  }
  // Sampling: implicit start, interval easing, fill.
  {
    Transition::Running r;
    r.start = 0;
    r.delay = 0;
    r.duration = 200;
    r.fill = Fill::Both;
    // inflate's exit: scale at 0, .4, 1; opacity at .4 and 1 (implicit at 0).
    Transition::Running::Key a{0, {}, 0, {}}, b{.4, {}, 0, {}}, c{1, {}, 0, {}};
    auto set = [&](Transition::Running::Key &k, Channel ch, double v) {
      k.value[size_t(ch)] = v;
      k.has |= 1u << size_t(ch);
      r.channels |= 1u << size_t(ch);
    };
    set(a, Channel::Scale, 1);
    set(b, Channel::Scale, 1.2);
    set(b, Channel::Opacity, 1);
    set(c, Channel::Scale, 0);
    set(c, Channel::Opacity, 0);
    set(c, Channel::X, 10);
    r.keys = {a, b, c};
    assert(near(r.apply(Channel::Opacity, .5, 0), .5));      // underlying at 0
    assert(near(r.apply(Channel::Opacity, .5, 40), .75));    // halfway to .4
    assert(near(r.apply(Channel::Scale, 1, 40), 1.1));
    assert(near(r.apply(Channel::X, 0, 40), 2));             // neutral at 0
    assert(near(r.apply(Channel::Opacity, .5, 500), 0));     // fill both holds
    assert(near(r.apply(Channel::Rotate, 7, 40), 7));        // not its channel
    r.fill = Fill::Backwards;
    assert(near(r.apply(Channel::Opacity, .5, 500), .5));    // no fill after
    r.delay = 50;
    assert(near(r.apply(Channel::Scale, 1, 10), 1));         // backwards: key 0
    r.fill = Fill::None;
    assert(near(r.apply(Channel::Scale, .3, 10), .3));
    // Composite add: translation adds, scale multiplies.
    r.fill = Fill::Both;
    r.composite = Composite::Add;
    assert(near(r.apply(Channel::Scale, .5, 0), .5));
    assert(near(r.apply(Channel::X, 3, 500), 13));
  }

  // inflate end to end: "cat" → "dog" → (interrupted) "dot".
  auto look = presetNamed("inflate");
  assert(look);
  // Options as the bridges encode them: overshoot sets the swell, stagger the step.
  {
    auto custom = pluginNamed("inflate?overshoot=0.5&stagger=0.05");
    assert(custom && custom->stagger == .05 && custom->letters);
    auto &swell = custom->animate.at(u"text").enter->effects.at(0).keyframes.at(1);
    assert(swell.values.at(0).first == Channel::Scale && swell.values.at(0).second.px == 1.5);
    auto &pop = custom->animate.at(u"text").exit->effects.at(0).keyframes.at(1);
    assert(pop.values.at(0).second.px == 1.5);
  }
  Session s(latin());
  s.setPreset(look);
  s.motion.durationMs = 400;
  s.motion.lineHeight = 20;
  s.layout(lineOf(s.setText(u"cat")), 0);
  s.layout(lineOf(s.setText(u"dog", 100)), 100);
  // Three arrive (staggered 0, 40, 80) and three leave (all at once, 200ms).
  assert(s.effectsStarted().size() == 6);
  for (auto &e : s.effectsStarted()) {
    if (e.phase == Phase::Exit) {
      assert(e.durationMs == 200 && e.delayMs == 0 && e.easing == "ease-in");
      assert(e.fill == Fill::Both);
    } else {
      assert(e.durationMs == 400 && e.fill == Fill::Backwards);
      assert(e.easing == "cubic-bezier(0.3, 0.7, 0.4, 1)");
      assert(e.delayMs == (e.text == u"d" ? 0 : e.text == u"o" ? 40 : 80));
      assert(e.offsets == (std::vector<double>{0, .6, 1}));
    }
  }
  // Before its delay, "g" holds its first keyframe (fill backwards): nothing.
  auto f = s.sample(120);
  auto g = all(f, u"g", Phase::Enter);
  assert(g.size() == 1 && g[0]->scale == 0 && g[0]->opacity == 0);
  // Scaled about its own centre.
  assert(near(g[0]->originX, g[0]->box.x + g[0]->box.width / 2));
  // The leaving letters last their 200ms, not their opacity's settling.
  assert(all(s.sample(299.9), u"c", Phase::Exit).size() == 1);
  assert(all(s.sample(300), u"c", Phase::Exit).empty());
  // Active until the last arrival's effect ends (100 + 80 + 400).
  assert(s.active(579.9) && !s.active(580));

  // Interrupted at 260: "dog" → "dot". "d" and "o" are unchanged and unmoved,
  // so their effects run on; "g" leaves from the pose it reached.
  Session t(latin());
  t.setPreset(look);
  t.motion.durationMs = 400;
  t.motion.lineHeight = 20;
  t.layout(lineOf(t.setText(u"cat")), 0);
  t.layout(lineOf(t.setText(u"dog", 100)), 100);
  auto before = t.sample(260);
  auto gWas = all(before, u"g", Phase::Enter);
  auto oWas = all(before, u"o", Phase::Enter);
  assert(gWas.size() == 1 && oWas.size() == 1);
  t.layout(lineOf(t.setText(u"dot", 260)), 260);
  size_t restarted = 0;
  for (auto &e : t.effectsStarted())
    restarted += e.text == u"o" || e.text == u"d";
  assert(restarted == 0);
  auto after = t.sample(260);
  auto o = all(after, u"o", Phase::Enter);
  assert(o.size() == 1 && near(o[0]->scale, oWas[0]->scale));
  auto gNow = all(after, u"g", Phase::Exit);
  assert(gNow.size() == 1);
  // Its implicit opacity starts where it was; its scale keyframe is explicit.
  assert(near(gNow[0]->opacity, std::clamp(gWas[0]->opacity, 0., 1.)));
  assert(near(gNow[0]->scale, 1));
  // The leaving "c", "a", "t" are untouched and still go at 300.
  assert(all(t.sample(299), u"a", Phase::Exit).size() == 1);
  assert(all(t.sample(300), u"a", Phase::Exit).empty());

  // Restarted mid-swell by a move (classic's persist), a box keeps the
  // translation and opacity it reached, but its scale snaps back to 1 at once:
  // upstream cancels the animation and reads back only transform and opacity.
  {
    Session v(latin());
    v.setPreset(look);
    v.motion.durationMs = 400;
    v.motion.lineHeight = 20;
    v.layout(lineOf(v.setText(u"cat")), 0);
    v.layout(lineOf(v.setText(u"dog", 100)), 100);
    auto before = v.sample(150);
    auto was = all(before, u"o", Phase::Enter);
    assert(was.size() == 1 && std::abs(was[0]->scale - 1) > .05 && was[0]->opacity < 1);
    v.layout(lineOf(v.setText(u"xdog", 150)), 150);
    size_t fresh = 0;
    for (auto &e : v.effectsStarted())
      fresh += e.text == u"o";
    assert(fresh == 0); // it stays: classic's persist moves it
    for (double at : {150., 151., 300.}) {
      auto frames = v.sample(at);
      auto o = all(frames, u"o", Phase::Persist);
      assert(o.size() == 1 && o[0]->scale == 1);
    }
    auto after = v.sample(150);
    auto o = all(after, u"o", Phase::Persist);
    assert(near(o[0]->opacity, was[0]->opacity)); // fades back from where it was
  }

  // Partial cancel (upstream animateFrom): a box restarted by a hook whose
  // effects animate only `transform` keeps its running `scale` effect; one
  // that also animates `scale` cancels it, and scale snaps to 1.
  for (bool overlap : {false, true}) {
    Preset p = classicPreset();
    auto &k = p.kinds[u"text"];
    auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
    Effect grow; // the `scale` property, 0 → 1 over a second
    grow.keyframes = {{0., {{Channel::Scale, px(0)}}, ""}, {1., {{Channel::Scale, px(1)}}, ""}};
    grow.durationMs = 1000;
    grow.fill = Fill::Backwards;
    k.enter = Hook{};
    k.enter.flipX = k.enter.flipY = false;
    k.enter.effects = {grow};
    Effect slide; // transform only (and the scale property too, overlapping)
    slide.keyframes = {{0., {{Channel::X, Amount{0, 0, 0, 0, 1}}}, ""}, {1., {{Channel::X, px(0)}}, ""}};
    if (overlap) {
      slide.keyframes[0].values.push_back({Channel::Scale, px(1)});
      slide.keyframes[1].values.push_back({Channel::Scale, px(1)});
    }
    slide.durationMs = 400;
    k.persist = Hook{};
    k.persist.flipX = k.persist.flipY = false;
    k.persist.effects = {slide};
    TransitionOptions o;
    o.preset = std::make_shared<const Preset>(p);
    auto box = [](const char16_t *id, double x) { return Box{{id, id, {}}, x, 0, 10, 20}; };
    Transition tr;
    tr.reset({box(u"a", 0)}, o);
    tr.update({box(u"a", 0), box(u"b", 10)}, 0, o);
    tr.update({box(u"c", 0), box(u"a", 10), box(u"b", 20)}, 300, o); // b moves
    auto frames = tr.sample(500);
    for (auto &f : frames)
      if (f.box.segment.id == u"b") {
        assert(f.phase == Phase::Persist);
        assert(overlap ? f.scale == 1 : near(f.scale, .5));
      }
  }

  // C5 transform lists (smoke, squash): function by function while the lists
  // match; past the first mismatch, by matrix decomposition (translate,
  // rotate, shear, scale, each linear). The linear part goes out about the
  // effect's origin, shares of the box (here its baseline).
  for (bool matched : {true, false}) {
    Preset p = classicPreset();
    auto &k = p.kinds[u"text"];
    auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
    using TK = TransformFn::Kind;
    Effect e;
    e.keyframes = {{0., {}, ""}, {1., {}, ""}};
    if (matched) // rotate(10deg) → rotate(50deg): rotate(30deg) halfway
      e.transforms = {std::vector<TransformFn>{{TK::Rotate, px(10), {}, {}, {}}},
                      std::vector<TransformFn>{{TK::Rotate, px(50), {}, {}, {}}}};
    else // scale(1.5, 0.75) → rotate(30deg): R(15deg)·scale(1.25, 0.875) halfway
      e.transforms = {std::vector<TransformFn>{{TK::Scale, px(1.5), px(.75), {}, {}}},
                      std::vector<TransformFn>{{TK::Rotate, px(30), {}, {}, {}}}};
    e.durationMs = 100;
    e.fill = Fill::Both;
    e.originSet = true;
    e.originX = .5;
    e.originY = 1;
    k.enter = Hook{};
    k.enter.flipX = k.enter.flipY = false;
    k.enter.effects = {e};
    TransitionOptions o;
    o.preset = std::make_shared<const Preset>(p);
    auto box = [](const char16_t *id, double x) { return Box{{id, id, {}}, x, 0, 10, 20}; };
    Transition tr;
    tr.reset({}, o);
    tr.update({box(u"a", 30)}, 0, o);
    auto f = tr.sample(50).at(0);
    double r = (matched ? 30 : 15) * 3.14159265358979323846 / 180;
    double sx = matched ? 1 : 1.25, sy = matched ? 1 : .875;
    assert(near(f.ma, sx * std::cos(r), 1e-12) && near(f.mb, sx * std::sin(r), 1e-12));
    assert(near(f.mc, -sy * std::sin(r), 1e-12) && near(f.md, sy * std::cos(r), 1e-12));
    assert(near(f.mOriginX, 35) && near(f.mOriginY, 20) && f.dx == 0 && f.dy == 0);
    // Filled at its end: the last list exactly.
    auto end = tr.sample(200).at(0);
    double r1 = (matched ? 50 : 30) * 3.14159265358979323846 / 180;
    assert(near(end.ma, std::cos(r1), 1e-12) && near(end.mc, -std::sin(r1), 1e-12));
  }

  // squash: a letter that moves hops (an 8-keyframe list, about its baseline);
  // the staying text that didn't move starts nothing.
  {
    Session sq(latin());
    sq.setPreset(presetNamed("squash"));
    sq.motion.durationMs = 400;
    sq.motion.lineHeight = 20;
    sq.layout(lineOf(sq.setText(u"ab")), 0);
    sq.layout(lineOf(sq.setText(u"ba", 100)), 100);
    bool lean = false;
    for (double t = 100; t < 700; t += 5)
      for (auto &f : sq.sample(t))
        lean = lean || std::abs(f.mb) > 1e-6 || std::abs(f.mc) > 1e-6;
    assert(lean);
    for (auto &f : sq.sample(1000))
      assert(f.ma == 1 && f.mb == 0 && f.mc == 0 && f.md == 1);
  }

  // An ID that comes back while it leaves arrives anew beside it.
  Session u(latin());
  u.setPreset(look);
  u.motion.durationMs = 400;
  u.motion.lineHeight = 20;
  u.layout(lineOf(u.setText(u"one")), 0);
  u.layout(lineOf(u.setText(u"three", 100)), 100);
  u.layout(lineOf(u.setText(u"two", 260)), 260);
  auto both = u.sample(270);
  assert(all(both, u"o", Phase::Exit).size() == 1);
  assert(all(both, u"o", Phase::Enter).size() == 1);
  assert(all(both, u"o", Phase::Exit)[0]->box.segment.id !=
         all(both, u"o", Phase::Enter)[0]->box.segment.id);
  // The old one ends with its own effect (100 + 200).
  assert(all(u.sample(300), u"o", Phase::Exit).empty());

  std::cout << "effects: ok\n";
}
