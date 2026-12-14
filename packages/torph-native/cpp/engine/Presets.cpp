// Built-in looks, transcribed from Torph
// c4c2359669224593597d5987d4be106fe6646f6b (plugins/index.ts, fade.ts,
// numbers.ts + utils/number-animate.ts, plugins/blur, plugins/slot,
// plugins/wave, plugins/mask, plugins/trend, plugins/odometer). MIT.
// Match JavaScript arithmetic: no fused multiply-add, so the bezier search decides as torph does.
// In the source rather than as -ffp-contract=off, so every build of this file gets it (SwiftPM
// refuses unsafe flags from a remote package). GCC builds pass the flag (CMakeLists.txt).
#if defined(__clang__)
#pragma clang fp contract(off)
#endif
#include "Motion.hpp"
#include <algorithm>
#include <cmath>
#include <stdexcept>

namespace torph {
namespace {
Curve linear() {
  return [](double t) { return t; };
}
Amount px(double v) { return {v, 0, 0, 0}; }
Amount em(double v) { return {0, v, 0, 0}; }
Amount clear(double v) { return {0, 0, v, 0}; }
Amount boxes(double v) { return {0, 0, 0, v}; }

// utils/animate.ts animateEnterOrPersist / animateExit: classic text.
KindSpec fadeText() {
  KindSpec k;
  k.enter.tweens = {{Channel::Opacity, px(0), px(1), .5, .25, false, linear()}};
  k.persist.tweens = {{Channel::Opacity, {}, px(1), .25, 0, false, linear()}};
  k.exit.tweens = {{Channel::Opacity, {}, px(0), .25, 0, false, linear()}};
  return k;
}
// utils/number-animate.ts: the slot takes the FLIP move, the glyph inside it
// slides a cleared line and fades. Digits arrive from above, separators from
// below; both leave downwards.
KindSpec numberSlot(bool digit) {
  KindSpec k;
  k.slot = true;
  k.enter.tweens = {{Channel::Y, clear(digit ? -1 : 1), px(0), 1, 0, false, {}},
                    {Channel::Opacity, px(0), px(1), .25, 0, false, linear()}};
  k.exit.tweens = {{Channel::Y, {}, clear(1), 1, 0, false, {}},
                   {Channel::Opacity, {}, px(0), .45, 0, false, linear()}};
  // Its arrival isn't cancelled: the leave starts over whatever still moves it.
  k.exit.stacks = true;
  return k;
}
} // namespace

const KindSpec &Preset::kind(const Text &name) const {
  if (auto k = kinds.find(name.empty() ? u"text" : name); k != kinds.end())
    return k->second;
  if (auto k = kinds.find(u"text"); k != kinds.end())
    return k->second;
  throw std::invalid_argument("preset has no text kind");
}

Text Preset::slotInk() const {
  // utils/slot.ts DIGIT_INK: what a digit slot holds.
  static const Text digits = u"0123456789$\u20AC\u00A3\u00A5%,.";
  Text ink;
  for (auto &[name, k] : kinds)
    if (k.slot)
      ink += k.ink.empty() ? digits : k.ink;
  return ink;
}

double Preset::maxBlur(double fontSize) const {
  double most = 0;
  auto reach = [&](const std::optional<Amount> &a) {
    if (a)
      most = std::max(most, a->px + a->em * fontSize);
  };
  for (auto &[name, k] : kinds)
    for (auto *hook : {&k.enter, &k.persist, &k.exit})
      for (auto &t : hook->tweens)
        if (t.channel == Channel::Blur) {
          reach(t.from);
          reach(t.to);
        }
  // Keyframe effects' blur (smoke), in hooks and their `changed` branches.
  for (auto &[name, k] : kinds)
    for (auto *hook : {&k.enter, &k.persist, &k.exit})
      for (auto *h : {hook, hook->changed.get()})
        if (h)
          for (auto &e : h->effects)
            for (auto &key : e.keyframes)
              for (auto &[c, a] : key.values)
                if (c == Channel::Blur)
                  reach(a);
  return most;
}

Preset classicPreset() {
  Preset p;
  p.name = "classic";
  p.kinds[u"text"] = fadeText();
  p.kinds[u"digit"] = numberSlot(true);
  p.kinds[u"symbol"] = numberSlot(false);
  return p;
}

Preset blurPreset(BlurOptions o) {
  Preset p = classicPreset();
  p.name = "blur";
  // Critically damped, so letters don't overshoot and snap back.
  p.spring = SpringParams{265, 32.6, 1, .001};
  p.letters = true;
  p.maxShift = 3;
  p.groups = false;
  p.stagger = o.stagger;
  KindSpec &k = p.kinds[u"text"];
  // Straight up into its own place, not in from beside it.
  k.enter.flipX = false;
  k.enter.flipStagger = true;
  k.enter.tweens = {{Channel::Y, em(o.riseEm), px(0), 1, 0, true, {}},
                    {Channel::Blur, em(o.amountEm), px(0), 1, 0, true, {}},
                    {Channel::Opacity, px(0), px(1), 1, 0, true, {}}};
  // Straight up from where it was: it doesn't drift as the line closes up.
  k.exit.flipX = false;
  k.exit.flipStagger = true;
  k.exit.tweens = {{Channel::Y, {}, em(-o.riseEm), 1, 0, true, {}},
                   {Channel::Blur, {}, em(o.amountEm), 1, 0, true, {}},
                   {Channel::Opacity, {}, px(0), 1, 0, true, {}}};
  return p;
}

Preset slotPreset(bool up) {
  Preset p = classicPreset();
  p.name = "slot";
  p.groups = false;
  // The clip moves with the box, so it is cut back by as much as the box
  // rolls, and the window holds still.
  double offset = up ? 1 : -1;
  Channel hidden = up ? Channel::ClipBottom : Channel::ClipTop;
  Channel gone = up ? Channel::ClipTop : Channel::ClipBottom;
  KindSpec &k = p.kinds[u"text"];
  k.enter.tweens = {{Channel::Y, boxes(offset), px(0), 1, 0, false, {}},
                    {hidden, px(1), px(0), 1, 0, false, {}},
                    // classic's own opacity is replaced: the clip hides it.
                    {Channel::Opacity, px(1), px(1), 0, 0, false, linear()}};
  k.exit.tweens = {
      {Channel::Y, {}, boxes(-offset), 1, 0, false, {}},
      {gone, px(0), px(1), 1, 0, false, {}},
      // Removed when the roll ends, as upstream's single animation.
      {Channel::Opacity, px(1), px(0), 1, 0, false,
       [](double t) { return t < 1 ? 0. : 1.; }}};
  return p;
}

Preset wavePreset(WaveOptions o) {
  Preset p = classicPreset();
  p.name = "wave";
  // Underdamped, so each letter lands with a little bounce.
  p.spring = SpringParams{320, 14, 1, .001};
  p.letters = true;
  p.groups = false;
  p.stagger = o.stagger;
  KindSpec &k = p.kinds[u"text"];
  k.enter.flipStagger = true;
  k.enter.tweens = {{Channel::Y, em(-o.heightEm), px(0), 1, 0, true, {}},
                    {Channel::Rotate, px(-6), px(0), 1, 0, true, {}},
                    {Channel::Opacity, px(0), px(1), 1, 0, true, {}}};
  // All at once: leaving text gets out of the way. The fall speeds up like a
  // drop, but the fade starts at once.
  auto drop = *parseEasing("cubic-bezier(0.4, 0, 1, 1)");
  k.exit.flipDuration = .4;
  k.exit.flipCurve = drop;
  k.exit.tweens = {
      {Channel::Y, {}, em(o.heightEm), .4, 0, false, drop},
      {Channel::Rotate, {}, px(10), .4, 0, false, drop},
      {Channel::Opacity, {}, px(0), .25, 0, false, *parseEasing("ease-out")}};
  return p;
}
Preset trendPreset(uint32_t up, uint32_t down) {
  Preset p = classicPreset();
  p.name = "trend";
  p.tintUp = up;
  p.tintDown = down;
  // A decoration alongside whatever moves the box, on every kind, so the digits'
  // own slide still runs: from the flash back to the text's colour, ease-in.
  auto in = *parseEasing("ease-in");
  for (auto &[name, k] : p.kinds)
    k.enter.tweens.push_back({Channel::Tint, px(1), px(0), 2.5, 0, false, in});
  return p;
}

Preset odometerPreset(int trend, bool exitUp) {
  Preset p = classicPreset();
  p.name = "odometer";
  p.odometer = true;
  p.odometerTrend = trend;
  KindSpec w;
  // One line tall, the other digits clipped above and below, edge to edge.
  w.slot = true;
  w.feather = true;
  w.slotInset = 0;
  w.wheel = true;
  // Staying, it slides from where it was, as any staying box does, and turns.
  // A new place turns from zero, fading in so it doesn't pop up out of nowhere;
  // it doesn't slide.
  w.enter.flipX = false;
  w.enter.flipY = false;
  w.enter.tweens = {{Channel::Opacity, px(0), px(1), .5, 0, false, linear()}};
  // A place the figure loses leaves the way the wheels turn, a line, fading.
  w.exit.flipX = false;
  w.exit.flipY = false;
  w.exit.tweens = {{Channel::Y, {}, boxes(exitUp ? -1 : 1), .5, 0, false, linear()},
                   {Channel::Opacity, {}, px(0), .5, 0, false, linear()}};
  p.kinds[u"wheel-up"] = w;
  p.kinds[u"wheel-down"] = w;
  return p;
}

Curve criticallyDamped(double ms) {
  // Critically damped spring over duration D: ω·D = w where (1 + w)·e^-w = 0.001,
  // progress 1 − (1 + ωt)·e^-ωt. With no initial velocity w doesn't depend on D.
  (void)ms;
  double w = 10;
  for (int i = 0; i < 50; ++i) {
    double f = (1 + w) * std::exp(-w) - .001, df = -w * std::exp(-w);
    double step = f / df;
    w -= step;
    if (std::abs(step) < 1e-12)
      break;
  }
  return [w](double x) { return 1 - (1 + w * x) * std::exp(-w * x); };
}

Preset counterPreset(int mode) {
  Preset p;
  p.name = "counter";
  // Every character is its own element, keyed by its place in the figure.
  p.odometer = true;
  p.groups = false;
  p.placeSlide = true;
  p.prefixFade = true;
  p.prefixFadeWithFill = false;
  p.pointNudge = true;
  p.runs = false;
  // Alpha, position and wheel share one 350ms critically damped spring.
  // Mode 3 (none): the value swaps and the size snaps.
  p.ease = std::pair<double, Curve>{mode == 3 ? 0. : 350., criticallyDamped(350)};
  // Characters fade in where they land (or from behind the prefix; see
  // Session's origins), fade out in place, and slide when the layout moves.
  KindSpec text;
  text.enter.flipX = text.enter.flipY = false;
  text.enter.tweens = {{Channel::Opacity, px(0), px(1), 1, 0, false, {}}};
  text.exit.flipX = text.exit.flipY = false;
  text.exit.tweens = {{Channel::Opacity, {}, px(0), 1, 0, false, {}}};
  KindSpec w = text;
  // Mode 0 rolls straight to the new digit (an arriving one from 0); mode 1
  // rolls the way the value went, wrapping, and arriving digits just fade in.
  w.wheel = mode != 2;
  w.wheelSpacing = .66;
  w.wheelByDigit = mode == 0;
  w.wheelOnEnter = mode == 0;
  p.kinds[u"text"] = text;
  p.kinds[u"wheel-up"] = w;
  p.kinds[u"wheel-down"] = w;
  return p;
}

Preset maskPreset(MaskOptions o) {
  Preset p = classicPreset();
  p.name = "mask";
  // Every replaced run is mask's, so groups() can't move one as a single shape.
  p.groups = false;
  p.letters = o.letters;
  // A word (or a line) at a time, the last within a quarter of the duration.
  p.stagger = o.lineCascade ? .12 : o.stagger;
  p.staggerSpan = .25;
  p.staggerByLine = o.lineCascade;
  KindSpec &k = p.kinds[u"text"];
  // The engine's slot mask, the one numbers slide digits behind, measured for
  // letters; mask's hooks return their motion, so its edges fade while moving.
  k.slot = true;
  k.feather = true;
  k.ink = u"\u00C5\u00C9\u00D6bdfghjklpqty\u00FF";
  bool sideways = o.fromLeft || o.fromRight;
  double in = sideways ? (o.fromRight ? 1 : -1) : o.fromAbove ? -1 : 1; // where new text comes from
  // Sideways: its width and 0.2em past its edge (upstream's translateX(calc(±100% ± 0.2em))).
  auto beyond = [&](double sign) {
    return sideways ? Amount{0, sign * .2, 0, 0, 0, sign} : clear(sign);
  };
  Channel slide = sideways ? Channel::X : Channel::Y;
  // After the old text has cleared the mask; overshooting, with bounce.
  auto overshoot = *parseEasing("cubic-bezier(0.34, 1.56, 0.64, 1)");
  k.enter.tweens = {{slide, beyond(in), px(0), 1, o.clear, true,
                     o.bounce ? overshoot : Curve{}}};
  // Tipped back on the edge nearest its place (upstream outside()):
  // rotateX(−sign·tilt) below or above, rotateY(sign·tilt) sideways.
  Channel tip = sideways ? Channel::RotateY : Channel::RotateX;
  auto tipped = [&](double sign) { return px(sideways ? sign * o.tilt : -sign * o.tilt); };
  auto lens = [&](double sign) {
    Lens l;
    l.perspective = em(10);
    // below "50% 0", above "50% 100%", right "0 50%", left "100% 50%".
    l.originX = sideways ? (sign > 0 ? 0 : 1) : .5;
    l.originY = sideways ? .5 : (sign > 0 ? 0 : 1);
    return l;
  };
  if (o.tilt != 0) {
    k.enter.tweens.push_back({tip, tipped(in), px(0), 1, o.clear, true, o.bounce ? overshoot : Curve{}});
    k.enter.lens = lens(in);
  }
  // Sideways, the box's own edges are the mask too, while the text
  // comes in (the morph and its head start; upstream's clip-path inset(0)).
  auto step = [](double p) { return p >= 1 ? 1. : 0.; };
  if (sideways)
    k.enter.tweens.push_back({Channel::ClipSides, px(1), px(0), 1 + o.clear, 0, false, step});
  // Out the other side, quickly, so the mask is clear before anything comes
  // in; with no head start, in step with what arrives. It stays where it was.
  double out = o.clear > 0 ? o.clear * 1.6 : 1;
  Curve away =
      o.clear > 0 ? *parseEasing("cubic-bezier(0.4, 0, 0.7, 0.6)") : Curve{};
  k.exit.flipX = false;
  k.exit.flipY = false;
  k.exit.lingers = true;
  k.exit.tweens = {{slide, {}, beyond(-in), out, 0, false, away}};
  if (o.tilt != 0) {
    k.exit.tweens.push_back({tip, {}, tipped(-in), out, 0, false, away});
    k.exit.lens = lens(-in);
  }
  // ... and clipped at its box's edges all the while it leaves (fill: both).
  if (sideways)
    k.exit.tweens.push_back({Channel::ClipSides, px(1), px(1), out, 0, false, step});
  // Removed when its slide out ends (the motion its hook returns), not when
  // the next change comes: it has no fade to settle.
  k.exit.waits = {slide};
  return p;
}
} // namespace torph
