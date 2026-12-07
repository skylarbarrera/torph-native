// Preset motion against upstream's formulas (Torph c4c2359, plugins/*).
#include "Motion.hpp"
#include <cassert>
#include <cmath>
#include <iomanip>
#include <iostream>
using namespace torph;

static void close(double a, double b, double epsilon = 1e-7) {
  if (!std::isfinite(a) || std::abs(a - b) > epsilon) {
    std::cerr << std::setprecision(17) << "Expected " << b << ", got " << a
              << '\n';
    std::abort();
  }
}
static Box box(const Text &id, double x, double y = 0, const Text &kind = {}) {
  return {{id, id, kind}, x, y, 10, 20};
}
// By value: callers pass temporaries from sample().
static std::optional<Frame> find(const std::vector<Frame> &f, const Text &id) {
  for (auto &v : f)
    if (v.box.segment.id == id)
      return v;
  return std::nullopt;
}
static TransitionOptions with(Preset p) {
  TransitionOptions o;
  o.preset = std::make_shared<const Preset>(std::move(p));
  o.easing = [](double t) { return t; };
  return o;
}

int main() {
  const double font = 16;
  {
    // classic digits: the glyph slides a cleared line inside a clipped slot.
    auto o = with(classicPreset());
    Transition t;
    t.reset({box(u"a", 0, 0, u"digit")}, o);
    t.update({box(u"b", 0, 0, u"digit"), box(u",", 10, 0, u"symbol")}, 0, o);
    auto f = t.sample(0);
    auto b = find(f, u"b");
    assert(b && b->slot && b->phase == Phase::Enter);
    close(b->dy, -20); // a digit arrives from above
    close(b->opacity, 0);
    close(find(f, u",")->dy, 20);                 // a separator from below
    close(find(t.sample(50), u"b")->opacity, .5); // 0.25 of 400ms, linear
    close(find(t.sample(200), u"b")->dy, -10);
    auto a = find(t.sample(90), u"a");
    assert(a && a->phase == Phase::Exit);
    close(a->dy, 20 * 90 / 400.); // leaves downwards
    close(a->opacity, .5);        // 0.45 of 400ms
    assert(!find(t.sample(180), u"a"));
    // An explicit line clear wins over the box height.
    o.lineClear = 30;
    Transition c;
    c.reset({}, o);
    c.update({box(u"b", 0, 0, u"digit")}, 0, o);
    close(find(c.sample(0), u"b")->dy, -30);
  }
  {
    // blur: spring ease and duration, staggered letters, straight up.
    auto p = blurPreset();
    auto s = spring(*p.spring);
    const double D = s.durationMs;
    auto o = with(p);
    o.fontSize = font;
    Transition t;
    t.reset({box(u"k", 0)}, o);
    // `k` moves 50 right; three new letters after it.
    t.update({box(u"k", 50), box(u"n0", 60), box(u"n1", 70), box(u"n2", 80)}, 0,
             o);
    auto f = t.sample(0);
    auto n0 = find(f, u"n0");
    close(n0->box.x, 60); // no horizontal slide from its anchor
    close(n0->dy, .35 * font);
    close(n0->blur, .1 * font);
    close(n0->opacity, 0);
    const double step = std::min(.15, .3 / 2) * D;
    // Before its stagger delay, the second letter holds its starting pose.
    close(find(t.sample(step * .99), u"n1")->dy, .35 * font);
    close(find(t.sample(step + D / 2), u"n1")->dy,
          .35 * font * (1 - s.curve(.5)));
    close(find(t.sample(2 * step + D), u"n2")->opacity, 1);
    // Six replaced letters are not grouped in blur.
    Transition six;
    six.reset({box(u"a", 0)}, o);
    std::vector<Box> many{box(u"a", 0)};
    for (int i = 0; i < 6; ++i)
      many.push_back(box(Text(u"m") + char16_t(u'0' + i), 10 + 10 * i));
    six.update(many, 0, o);
    close(find(six.sample(0), u"m0")->scale, 1);
    // Leaving: straight up from where it was, not drifting with its anchor.
    Transition out;
    out.reset({box(u"x", 0), box(u"k", 10)}, o);
    out.update({box(u"k", -40, 7)}, 0, o);
    auto x = find(out.sample(D / 2), u"x");
    close(x->box.x, 0);
    close(x->box.y, 7 * s.curve(.5));
    close(x->dy, -.35 * font * s.curve(.5));
    close(x->blur, .1 * font * s.curve(.5));
    assert(!find(out.sample(D + 1), u"x"));
    // Interrupted mid-arrival into a persist: blur goes back to rest.
    t.update({box(u"k", 50), box(u"n0", 60), box(u"n1", 70), box(u"n2", 80)},
             D / 4, o);
    auto again = find(t.sample(D / 4 + D), u"n0");
    close(again->blur, 0);
    close(again->dy, 0);
  }
  {
    // slot: rolls through a window the size of its box.
    auto o = with(slotPreset(true));
    Transition t;
    t.reset({box(u"a", 0)}, o);
    t.update({box(u"b", 0)}, 0, o);
    auto f = t.sample(0);
    auto b = find(f, u"b");
    close(b->dy, 20);
    close(b->clipBottom, 1);
    close(b->opacity, 1);
    auto a = find(t.sample(200), u"a");
    close(a->dy, -10);
    close(a->clipTop, .5);
    close(a->opacity, 1); // visible until the roll ends
    close(find(t.sample(200), u"b")->clipBottom, .5);
    assert(!find(t.sample(400), u"a"));
    auto down = with(slotPreset(false));
    Transition d;
    d.reset({box(u"a", 0)}, down);
    d.update({box(u"b", 0)}, 0, down);
    close(find(d.sample(0), u"b")->dy, -20);
    close(find(d.sample(0), u"b")->clipTop, 1);
  }
  {
    // wave: drops in with a rotation on its spring; falls away quickly.
    auto p = wavePreset();
    auto s = spring(*p.spring);
    const double D = s.durationMs;
    auto o = with(p);
    o.fontSize = font;
    Transition t;
    t.reset({box(u"a", 0)}, o);
    t.update({box(u"b", 0)}, 0, o);
    auto b = find(t.sample(0), u"b");
    close(b->dy, -.6 * font);
    close(b->rotate, -6);
    close(find(t.sample(D * .3), u"b")->rotate, -6 * (1 - s.curve(.3)));
    auto drop = *parseEasing("cubic-bezier(0.4, 0, 1, 1)");
    auto out = *parseEasing("ease-out");
    auto a = find(t.sample(D * .2), u"a");
    close(a->dy, .6 * font * drop(.5));
    close(a->rotate, 10 * drop(.5));
    close(a->opacity, 1 - out(.8));
    assert(!find(t.sample(D * .25), u"a"));
  }
  close(blurPreset().maxBlur(font), .1 * font);
  close(classicPreset().maxBlur(font), 0);
  close(wavePreset().maxBlur(font), 0);
  std::cout << "Presets: classic digit slots, blur, slot and wave passed\n";
}
