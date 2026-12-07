// Curve mathematics and fade timings ported from lochie/torph c4c2359 (MIT).
#include "Motion.hpp"
#include <algorithm>
#include <cctype>
#include <cmath>
#include <limits>
#include <sstream>
#include <stdexcept>
// JavaScript reference arithmetic does not fuse multiply-add operations.
// A fused midpoint can change the 24-step bezier search branch.
#if defined(__clang__)
#pragma clang fp contract(off)
#endif
namespace torph {
namespace {
// Times are ms in doubles: a clock that lands exactly on start + duration
// reads the elapsed time back up to a few ulps short.
constexpr double kTimeEpsilon = 1e-9;
// Frame-grid comparisons: clock times reach 1e7 ms on devices, where a sum is
// off by ~1e-9 ms (C6's frame grid).
constexpr double kFrameEpsilon = 1e-6;
std::string trim(std::string s) {
  auto start = s.find_first_not_of(" \t\r\n");
  if (start == s.npos)
    return {};
  return s.substr(start, s.find_last_not_of(" \t\r\n") - start + 1);
}
std::vector<std::string> split(const std::string &s, char separator) {
  std::vector<std::string> r;
  size_t at = 0;
  for (;;) {
    auto end = s.find(separator, at);
    r.push_back(s.substr(at, end == s.npos ? s.npos : end - at));
    if (end == s.npos)
      break;
    at = end + 1;
  }
  return r;
}
std::optional<double> number(const std::string &s) {
  auto t = trim(s);
  if (t.empty())
    return 0;
  try {
    size_t used;
    double v = std::stod(t, &used);
    if (used == t.size() && std::isfinite(v))
      return v;
  } catch (...) {
  }
  return {};
}
double axis(double a, double b, double t) {
  double u = 1 - t;
  return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t;
}
Curve bezier(double x1, double y1, double x2, double y2) {
  return [=](double t) {
    if (t <= 0)
      return 0.;
    if (t >= 1)
      return 1.;
    double lo = 0, hi = 1;
    for (int i = 0; i < 24; ++i) {
      double mid = (lo + hi) / 2;
      if (axis(x1, x2, mid) < t)
        lo = mid;
      else
        hi = mid;
    }
    return axis(y1, y2, (lo + hi) / 2);
  };
}
Curve linear(std::vector<double> values, std::vector<double> stops) {
  return [values = std::move(values), stops = std::move(stops)](double t) {
    if (t <= stops.front())
      return values.front();
    if (t >= stops.back())
      return values.back();
    size_t i = 0;
    while (i + 1 < stops.size() - 1 && stops[i + 1] < t)
      ++i;
    double span = stops[i + 1] - stops[i];
    return span == 0 ? values[i + 1]
                     : values[i] +
                           (values[i + 1] - values[i]) * (t - stops[i]) / span;
  };
}
Curve even(const std::vector<double> &values) {
  std::vector<double> stops;
  for (size_t i = 0; i < values.size(); ++i)
    stops.push_back(double(i) / (values.size() - 1));
  return linear(values, stops);
}
double rounded(double v) { return std::floor(v * 10000 + .5) / 10000; }
void finite(double v, const char *field) {
  if (!std::isfinite(v))
    throw std::invalid_argument(field);
}
void durationValid(double d) {
  finite(d, "duration must be finite");
  if (d < 0)
    throw std::invalid_argument("duration must be nonnegative");
}
void validate(const std::vector<Box> &boxes) {
  std::set<Text> ids;
  for (auto &b : boxes) {
    if (!ids.insert(b.segment.id).second)
      throw std::invalid_argument("duplicate box ID");
    finite(b.x, "x");
    finite(b.y, "y");
    finite(b.width, "width");
    finite(b.height, "height");
    if (b.width < 0 || b.height < 0)
      throw std::invalid_argument("negative box size");
  }
}
} // namespace
std::optional<Curve> parseEasing(const std::string &input) {
  auto s = trim(input);
  for (char &c : s)
    c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  if (s == "linear")
    return bezier(0, 0, 1, 1);
  if (s == "ease")
    return bezier(.25, .1, .25, 1);
  if (s == "ease-in")
    return bezier(.42, 0, 1, 1);
  if (s == "ease-out")
    return bezier(0, 0, .58, 1);
  if (s == "ease-in-out")
    return bezier(.42, 0, .58, 1);
  if (s.starts_with("cubic-bezier(") && s.back() == ')') {
    auto parts = split(s.substr(13, s.size() - 14), ',');
    if (parts.size() != 4)
      return {};
    std::vector<double> v;
    for (auto &p : parts) {
      auto n = number(p);
      if (!n)
        return {};
      v.push_back(*n);
    }
    return bezier(v[0], v[1], v[2], v[3]);
  }
  if (!s.starts_with("linear(") || s.back() != ')')
    return {};
  std::vector<double> values, stops;
  for (auto &part : split(s.substr(7, s.size() - 8), ',')) {
    std::istringstream stream(part);
    std::vector<std::string> tokens;
    std::string token;
    while (stream >> token)
      tokens.push_back(token);
    if (tokens.empty() || tokens.size() > 3)
      return {};
    auto v = number(tokens[0]);
    if (!v)
      return {};
    if (tokens.size() == 1) {
      values.push_back(*v);
      stops.push_back(std::numeric_limits<double>::quiet_NaN());
    } else
      for (size_t i = 1; i < tokens.size(); ++i) {
        auto &p = tokens[i];
        if (p.back() != '%')
          return {};
        auto n = number(p.substr(0, p.size() - 1));
        if (!n)
          return {};
        values.push_back(*v);
        stops.push_back(*n / 100);
      }
  }
  if (values.size() < 2)
    return {};
  if (std::isnan(stops.front()))
    stops.front() = 0;
  if (std::isnan(stops.back()))
    stops.back() = 1;
  for (size_t i = 1; i < stops.size(); ++i) {
    if (!std::isnan(stops[i]))
      continue;
    size_t next = i;
    while (std::isnan(stops[next]))
      ++next;
    double start = stops[i - 1], step = (stops[next] - start) / (next - i + 1);
    for (size_t j = i; j < next; ++j)
      stops[j] = start + step * (j - i + 1);
  }
  // Match the source's map against the original predecessor, not an in-place
  // scan.
  auto original = stops;
  for (size_t i = 1; i < stops.size(); ++i)
    stops[i] = std::max(original[i], original[i - 1]);
  return linear(values, stops);
}
// An effect's keyframe or timing easing: parseEasing's, plus CSS steps()
// (C1; glitch's and neon's hard cuts). The morph's own ease never steps.
std::optional<Curve> parseEffectEasing(const std::string &input) {
  auto s = trim(input);
  for (char &c : s)
    c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
  if (s.starts_with("steps(") && s.back() == ')') {
    // CSS steps(n[, position]), without the before flag (Web Animations
    // applies it only at an effect's own start, where fill decides).
    auto parts = split(s.substr(6, s.size() - 7), ',');
    if (parts.empty() || parts.size() > 2)
      return {};
    auto n = number(parts[0]);
    if (!n || *n < 1 || std::floor(*n) != *n)
      return {};
    std::string at = parts.size() == 2 ? trim(parts[1]) : "end";
    bool start = at == "jump-start" || at == "start", end = at == "jump-end" || at == "end";
    bool none = at == "jump-none", both = at == "jump-both";
    if (!start && !end && !none && !both)
      return {};
    double steps = *n;
    double jumps = start || end ? steps : none ? steps - 1 : steps + 1;
    if (jumps < 1)
      return {};
    return Curve([steps, jumps, start, both](double x) {
      double step = std::floor(x * steps);
      if (start || both)
        step += 1;
      if (x >= 0 && step < 0)
        step = 0;
      if (x <= 1 && step > jumps)
        step = jumps;
      return step / jumps;
    });
  }
  return parseEasing(input);
}
double slopeAt(const Curve &f, double t) {
  constexpr double h = 1e-4;
  double a = std::clamp(t, 0., 1 - h);
  return (f(a + h) - f(a)) / h;
}
CarriedCurve carry(const Curve &base, double velocity) {
  if (std::isnan(velocity))
    return {base, 0};
  double k = std::max(0., std::min(8., velocity) - slopeAt(base, 0));
  if (!(k > 0))
    return {base, 0};
  double bump = std::max(3., std::ceil(k / (std::exp(1.) * .1)) - 1);
  return {[=](double t) {
            return t >= 1 ? 1 : base(t) + k * t * std::pow(1 - t, bump);
          },
          k};
}
std::vector<double> sampleEasing(const Curve &curve, double durationMs) {
  durationValid(durationMs);
  int count =
      static_cast<int>(std::clamp(std::floor(durationMs / 8 + .5), 32., 120.));
  std::vector<double> r;
  for (int i = 0; i < count; ++i)
    r.push_back(i == count - 1 ? 1 : rounded(curve(double(i) / (count - 1))));
  return r;
}
std::optional<Spring> parseSpring(const std::string &input) {
  auto s = trim(input);
  if (!s.starts_with("spring(") || s.back() != ')')
    return std::nullopt;
  auto parts = split(s.substr(7, s.size() - 8), ',');
  if (parts.size() < 2 || parts.size() > 4)
    return std::nullopt;
  std::vector<double> v;
  for (auto &p : parts) {
    auto n = number(p);
    if (!n || !(*n > 0))
      return std::nullopt;
    v.push_back(*n);
  }
  SpringParams params;
  params.stiffness = v[0];
  params.damping = v[1];
  if (v.size() > 2)
    params.mass = v[2];
  if (v.size() > 3)
    params.precision = v[3];
  return spring(params);
}

Spring spring(SpringParams p) {
  for (double v : {p.stiffness, p.damping, p.mass, p.precision})
    finite(v, "spring parameter");
  if (p.stiffness <= 0 || p.mass <= 0 || p.damping < 0 || p.precision <= 0 ||
      p.precision >= 1)
    throw std::invalid_argument("invalid spring parameters");
  double omega = std::sqrt(p.stiffness / p.mass),
         zeta = p.damping / (2 * std::sqrt(p.stiffness * p.mass));
  finite(omega, "spring frequency overflow");
  finite(zeta, "spring damping overflow");
  auto position = [=](double t) {
    if (zeta < 1) {
      double wd = omega * std::sqrt(1 - zeta * zeta);
      return 1 -
             std::exp(-zeta * omega * t) *
                 (std::cos(wd * t) + (zeta * omega / wd) * std::sin(wd * t));
    }
    if (zeta == 1)
      return 1 - (1 + omega * t) * std::exp(-omega * t);
    double s = std::sqrt(zeta * zeta - 1), r1 = -omega * (zeta + s),
           r2 = -omega * (zeta - s), b = -r1 / (r2 - r1), a = 1 - b;
    return 1 - a * std::exp(r1 * t) - b * std::exp(r2 * t);
  };
  double settled = 0, durationMs = 10000;
  for (double t = 0; t < 10; t += .001) {
    if (std::abs(position(t) - 1) > p.precision)
      settled = 0;
    else {
      settled += .001;
      if (settled > .1) {
        durationMs = std::ceil((t - settled + .001) * 1000);
        break;
      }
    }
  }
  int count =
      static_cast<int>(std::clamp(std::floor(durationMs / 15 + .5), 32., 100.));
  std::vector<double> points;
  for (int i = 0; i < count; ++i)
    points.push_back(i == count - 1 ? 1
                                    : rounded(position(double(i) / (count - 1) *
                                                       durationMs / 1000)));
  while (points.size() > 2 && points[points.size() - 2] == 1)
    points.erase(points.end() - 2);
  return {durationMs, points, even(points)};
}
Axis::Axis(double v)
    : from(v), to(v), curve([](double t) { return t; }), renderedCurve(curve) {
  finite(v, "axis value");
}
AxisSample Axis::sample(double now) const {
  finite(now, "time");
  double elapsed = now - startedAt - delay;
  if (elapsed < 0)
    return {under ? under->sample(now).value : from, 0, false};
  // A clock that lands on start + duration reads it back a rounding short.
  if (duration == 0 || elapsed >= duration - kTimeEpsilon)
    return {to, 0, true};
  double t = elapsed / duration;
  if (under) {
    double u = under->sample(now).value;
    return {u + (to - u) * renderedCurve(t), (to - u) * slopeAt(curve, t) / duration, false};
  }
  return {from + (to - from) * renderedCurve(t),
          (to - from) * slopeAt(curve, t) / duration, false};
}
void Axis::animateOver(double target, double now, double d, Curve easing,
                       double wait) {
  auto state = sample(now);
  std::shared_ptr<const Axis> running;
  if (!state.settled)
    running = std::make_shared<const Axis>(*this);
  animate(state.value, target, now, d, std::move(easing), wait);
  under = std::move(running);
}
void Axis::animate(double f, double target, double now, double d, Curve easing,
                   double wait) {
  finite(f, "from");
  finite(target, "target");
  finite(now, "time");
  durationValid(d);
  durationValid(wait);
  if (!easing)
    throw std::invalid_argument("missing curve");
  from = f;
  to = target;
  under.reset();
  startedAt = now;
  duration = d;
  delay = wait;
  curve = std::move(easing);
  renderedCurve = curve;
}
void Axis::shift(double k) {
  finite(k, "shift");
  from += k;
  to += k;
}
void Axis::retarget(double target, double now, double d, Curve easing,
                    bool momentum, double tolerance) {
  finite(target, "target");
  durationValid(d);
  durationValid(tolerance);
  if (!easing)
    throw std::invalid_argument("missing curve");
  auto state = sample(now);
  if (!state.settled && std::abs(to - target) < tolerance)
    return;
  auto delta = target - state.value;
  std::optional<Curve> sampled;
  if (momentum && std::abs(delta) > .5) {
    auto carried = carry(easing, state.velocity * d / delta);
    if (carried.k > 0) {
      easing = carried.curve;
      sampled = even(sampleEasing(easing, d));
    }
  }
  animate(state.value, target, now, d, std::move(easing));
  // Upstream displays a sampled linear() but computes carry velocity from the
  // analytic curve. Preserve both rather than silently changing either path.
  if (sampled)
    renderedCurve = *sampled;
}
std::optional<Text> nearestAnchor(size_t index, const std::vector<Text> &ids,
                                  const std::set<Text> &persistent,
                                  bool backwardFirst) {
  auto backward = [&]() -> std::optional<Text> {
    for (size_t j = std::min(index, ids.size()); j-- > 0;)
      if (persistent.count(ids[j]))
        return ids[j];
    return std::nullopt;
  };
  auto forward = [&]() -> std::optional<Text> {
    for (size_t j = index + 1; j < ids.size(); ++j)
      if (persistent.count(ids[j]))
        return ids[j];
    return std::nullopt;
  };
  if (backwardFirst) {
    if (auto a = backward())
      return a;
    return forward();
  }
  if (auto a = forward())
    return a;
  return backward();
}

std::map<Text, std::optional<Text>> exitAnchors(const std::vector<Text> &ids,
                                                const std::set<Text> &leaving,
                                                const std::set<Text> &newIds) {
  std::set<Text> staying;
  for (auto &id : ids)
    if (newIds.count(id) && !leaving.count(id))
      staying.insert(id);
  std::map<Text, std::optional<Text>> anchors;
  for (size_t i = 0; i < ids.size(); ++i)
    if (leaving.count(ids[i]))
      anchors[ids[i]] = nearestAnchor(i, ids, staying, false);
  return anchors;
}

namespace {
// upstream utils/replace-animate.ts
constexpr double kGroupScale = .8, kExitFade = .45, kEnterFade = .35;
bool isBreak(const Box &b) { return b.segment.text == u"\n"; }
// Maximal stretches of members adjacent in `all` (upstream replacedRuns).
std::vector<std::vector<Text>>
runsOf(const std::vector<Text> &all,
       const std::function<bool(const Text &)> &member) {
  std::vector<std::vector<Text>> runs;
  std::vector<Text> run;
  for (auto &id : all) {
    if (member(id)) {
      run.push_back(id);
    } else if (!run.empty()) {
      runs.push_back(std::move(run));
      run.clear();
    }
  }
  if (!run.empty())
    runs.push_back(std::move(run));
  return runs;
}
struct Centre {
  double x, y;
};
double rest(Channel c) {
  return c == Channel::Opacity || c == Channel::Scale ? 1 : 0;
}
size_t at(Channel c) { return static_cast<size_t>(c); }
uint32_t bit(Channel c) { return 1u << at(c); }
// Bits past the channels: a leaving box's layout move, which it waits out.
constexpr uint32_t kWaitX = 1u << kChannels, kWaitY = 1u << (kChannels + 1);
// Composite "add": transforms concatenate, so scales multiply.
double combine(Channel c, double under, double v) {
  return c == Channel::Scale ? under * v : under + v;
}
// The CSS property an effect's channel is (upstream animates CSS properties,
// and animateFrom cancels an animation when a new one shares one): translation
// and rotation are `transform`, so is a transform's scale; the `scale`
// property is its own; then opacity, filter (blur), clip-path, colour (tint)
// and the wheel.
enum : uint32_t { kTransform = 1, kScaleProperty = 2, kOpacity = 4, kFilter = 8, kClip = 16, kColor = 32, kWheel = 64, kShadow = 128, kTextShadow = 256 };
uint32_t propertyOf(Channel c, bool transformScale) {
  switch (c) {
  case Channel::X:
  case Channel::Y:
  case Channel::Rotate:
    return kTransform;
  case Channel::Scale:
    return transformScale ? kTransform : kScaleProperty;
  case Channel::Opacity:
    return kOpacity;
  case Channel::Blur:
    return kFilter;
  case Channel::ClipTop:
  case Channel::ClipBottom:
    return kClip;
  case Channel::Tint:
    return kColor;
  case Channel::Roll:
    return kWheel;
  case Channel::Caret:
    return kShadow;
  case Channel::RotateX:
  case Channel::RotateY:
    return kTransform;
  case Channel::ClipSides:
    return kClip;
  case Channel::Glow:
  case Channel::GlowAlpha:
  case Channel::Split:
    return kTextShadow;
  }
  return 0;
}
uint32_t propsOf(const Effect &e) {
  uint32_t m = 0;
  for (auto &k : e.keyframes)
    for (auto &[c, _] : k.values)
      m |= propertyOf(c, e.transformScale);
  for (auto &l : e.transforms)
    if (l)
      m |= kTransform;
  return m;
}
// The channels an effect drives (bits): a transform list drives X and Y.
uint32_t channelsOf(const Effect &e) {
  uint32_t m = 0;
  for (auto &k : e.keyframes)
    for (auto &[c, _] : k.values)
      m |= 1u << static_cast<size_t>(c);
  for (auto &l : e.transforms)
    if (l)
      m |= (1u << static_cast<size_t>(Channel::X)) | (1u << static_cast<size_t>(Channel::Y));
  return m;
}
Text decimalText(size_t n) {
  Text t;
  do {
    t.insert(t.begin(), static_cast<char16_t>(u'0' + n % 10));
    n /= 10;
  } while (n);
  return t;
}
std::shared_ptr<const Preset> classic() {
  static const auto preset = std::make_shared<const Preset>(classicPreset());
  return preset;
}
// The morph's ease and duration: the preset's spring if it has one.
std::pair<double, Curve> easeOf(const TransitionOptions &o, const Preset &p) {
  if (p.ease)
    return *p.ease;
  if (p.spring) {
    auto s = spring(*p.spring);
    return {s.durationMs, s.curve};
  }
  return {o.durationMs, o.easing};
}
// JavaScript's \s (String.prototype.replace(/\S/g, …) leaves these).
bool jsSpace(char16_t c) {
  return c == u' ' || (c >= u'\t' && c <= u'\r') || c == 0xA0 || c == 0x1680 ||
         (c >= 0x2000 && c <= 0x200A) || c == 0x2028 || c == 0x2029 || c == 0x202F ||
         c == 0x205F || c == 0x3000 || c == 0xFEFF;
}
// mulberry32, as the goldens recorder and the oracle page seed Math.random.
double mulberry(uint32_t &a) {
  a = a + 0x6D2B79F5u;
  uint32_t t = a;
  t = (t ^ (t >> 15)) * (t | 1u);
  t ^= t + (t ^ (t >> 7)) * (t | 61u);
  return double(t ^ (t >> 14)) / 4294967296.0;
}
// upstream lookalike path(): the glyphs between `from` and `to`, along one
// family, or out of one and into the other, ending on `to`.
std::vector<Text> lookPath(const Text &from, const Text &to, const std::vector<Text> &families) {
  auto family = [&](const Text &c) -> const Text * {
    for (auto &f : families)
      if (f.find(c) != Text::npos)
        return &f;
    return nullptr;
  };
  auto *a = family(from), *b = family(to);
  std::vector<Text> out;
  if (a && a == b) {
    long i = long(a->find(from)), j = long(a->find(to));
    long step = i < j ? 1 : -1;
    for (long k = 0; k < std::abs(j - i); ++k)
      out.push_back(Text(1, (*a)[size_t(i + step * (k + 1))]));
    return out;
  }
  auto near = [](const Text *f, const Text &c) {
    return f ? Text(1, (*f)[(f->find(c) + 1) % f->size()]) : c;
  };
  for (auto &c : {near(a, from), near(b, to), to})
    if (c != from)
      out.push_back(c);
  return out;
}
// ASCII toUpperCase (flap's drums are ASCII).
Text upper(Text t) {
  for (auto &c : t)
    if (c >= u'a' && c <= u'z')
      c = char16_t(c - u'a' + u'A');
  return t;
}
// upstream flap drum(): the faces from `from` round to `to`, the last `flips`.
std::vector<Text> drum(const Text &from, const Text &to, const Text &set, int flips) {
  auto end = set.find(upper(to));
  if (to.empty() || end == Text::npos || upper(to).size() != 1)
    return {to};
  auto f = from.size() == 1 ? set.find(upper(from)) : Text::npos;
  size_t at = f == Text::npos ? 0 : f;
  std::vector<Text> turns;
  while (at != end) {
    at = (at + 1) % set.size();
    turns.push_back(at == end ? to : Text(1, set[at]));
  }
  if (turns.size() > size_t(std::max(flips, 0)))
    turns.erase(turns.begin(), turns.end() - std::max(flips, 0));
  return turns;
}

// C5: transform lists, as CSS Transforms 2 interpolates them.
using Fn = Transition::Fn;
using Affine = Transition::Affine;
constexpr double kPi = 3.14159265358979323846;
// m·n: n applies first (CSS's left-to-right transform list).
Affine mul(const Affine &m, const Affine &n) {
  return {m.a * n.a + m.c * n.b, m.b * n.a + m.d * n.b,
          m.a * n.c + m.c * n.d, m.b * n.c + m.d * n.d,
          m.a * n.e + m.c * n.f + m.e, m.b * n.e + m.d * n.f + m.f};
}
Affine matrixOf(const Fn &f) {
  switch (f.kind) {
  case Fn::Translate:
    return {1, 0, 0, 1, f.v[0], f.v[1]};
  case Fn::Scale:
    return {f.v[0], 0, 0, f.v[1], 0, 0};
  case Fn::Rotate: {
    double r = f.v[0] * kPi / 180;
    return {std::cos(r), std::sin(r), -std::sin(r), std::cos(r), 0, 0};
  }
  case Fn::SkewX:
    return {1, 0, std::tan(f.v[0] * kPi / 180), 1, 0, 0};
  case Fn::Matrix:
    return {f.v[0], f.v[1], f.v[2], f.v[3], f.v[4], f.v[5]};
  }
  return {};
}
Affine product(const std::vector<Fn> &list, size_t from = 0) {
  Affine m;
  for (size_t i = from; i < list.size(); ++i)
    m = mul(m, matrixOf(list[i]));
  return m;
}
// The identity function of `f`'s kind (padding, and `none`).
Fn identityOf(const Fn &f) {
  Fn i{f.kind, {}};
  if (f.kind == Fn::Scale)
    i.v = {1, 1};
  if (f.kind == Fn::Matrix)
    i.v = {1, 0, 0, 1, 0, 0};
  return i;
}
// Blink's 2D decomposition (the 3D one's, for a flat matrix): translate,
// rotate, an xy shear, then scale.
struct Decomposed {
  double tx = 0, ty = 0, sx = 1, sy = 1, skew = 0, angle = 0;
};
std::optional<Decomposed> decompose(const Affine &m) {
  double m11 = m.a, m12 = m.b, m21 = m.c, m22 = m.d;
  double det = m11 * m22 - m12 * m21;
  if (det == 0)
    return std::nullopt;
  Decomposed d;
  d.tx = m.e;
  d.ty = m.f;
  if (det < 0) {
    if (m11 < m22)
      d.sx = -1;
    else
      d.sy = -1;
  }
  d.sx *= std::sqrt(m11 * m11 + m12 * m12);
  m11 /= d.sx;
  m12 /= d.sx;
  double shear = m11 * m21 + m12 * m22;
  m21 -= m11 * shear;
  m22 -= m12 * shear;
  d.sy *= std::sqrt(m21 * m21 + m22 * m22);
  d.skew = shear / d.sy;
  d.angle = std::atan2(m12, m11);
  return d;
}
Affine recompose(const Decomposed &d) {
  Affine m{1, 0, 0, 1, d.tx, d.ty};
  m = mul(m, {std::cos(d.angle), std::sin(d.angle), -std::sin(d.angle), std::cos(d.angle), 0, 0});
  if (d.skew)
    m = mul(m, {1, 0, d.skew, 1, 0, 0});
  return mul(m, {d.sx, 0, 0, d.sy, 0, 0});
}
Affine blendMatrices(const Affine &from, const Affine &to, double t) {
  auto a = decompose(from), b = decompose(to);
  if (!a || !b) // not invertible: discrete, as browsers fall back
    return t < .5 ? from : to;
  if (std::abs(a->angle - b->angle) > kPi) {
    if (a->angle > b->angle)
      a->angle -= 2 * kPi;
    else
      b->angle -= 2 * kPi;
  }
  auto l = [t](double x, double y) { return x + (y - x) * t; };
  return recompose({l(a->tx, b->tx), l(a->ty, b->ty), l(a->sx, b->sx), l(a->sy, b->sy),
                    l(a->skew, b->skew), l(a->angle, b->angle)});
}
// CSS Transforms 2 "interpolation of transform function lists".
Affine blendLists(std::vector<Fn> a, std::vector<Fn> b, double t) {
  while (a.size() < b.size())
    a.push_back(identityOf(b[a.size()]));
  while (b.size() < a.size())
    b.push_back(identityOf(a[b.size()]));
  Affine m;
  for (size_t i = 0; i < a.size(); ++i) {
    if (a[i].kind != b[i].kind || a[i].kind == Fn::Matrix)
      return mul(m, blendMatrices(product(a, i), product(b, i), t));
    Fn f{a[i].kind, {}};
    for (size_t k = 0; k < 6; ++k)
      f.v[k] = a[i].v[k] + (b[i].v[k] - a[i].v[k]) * t;
    m = mul(m, matrixOf(f));
  }
  return m;
}
} // namespace

// plugins/glitch frames(): `cuts` sliced frames, each a random band (clip
// top, then bottom), shove, skew and split, shrinking to nothing by the last
// cut, and a clean last frame; an arriving box shoved from its layout move
// back to its place, a leaving one out to it. Draws as upstream's source
// order: top, split, bottom, shove, skew, then (leaving) whether it dims. The
// transform is a C5 list per keyframe (`translate(…) skewX(…)`; the last
// `none`, or the leaving box's translate), so the skew goes through the 2D
// linear part (Frame::ma…md) about the box's centre. Fills `e.keyframes` and
// `e.transforms`.
static void glitchFrames(Effect &e, const Effect::Glitch &g, uint32_t &rng) {
  auto random = [&](double min, double max) { return min + mulberry(rng) * (max - min); };
  auto px = [](double v) { return Amount{v, 0, 0, 0, 0}; };
  using K = TransformFn::Kind;
  auto fn = [](K kind, Amount x, Amount y) {
    TransformFn f;
    f.kind = kind;
    f.x = x;
    f.y = y;
    return f;
  };
  std::vector<Keyframe> out;
  std::vector<std::optional<std::vector<TransformFn>>> lists;
  int cuts = std::max(g.cuts, 0);
  for (int i = 0; i <= cuts; ++i) {
    double left = 1 - double(i) / double(cuts);
    if (i == cuts) {
      std::vector<TransformFn> last;
      if (g.leaving)
        last.push_back(fn(K::Translate, Amount{0, 0, 0, 0, 1}, Amount{0, 0, 0, 0, 1}));
      out.push_back({std::nullopt,
                     {{Channel::ClipTop, px(0)}, {Channel::ClipBottom, px(0)}, {Channel::ClipSides, px(1)},
                      {Channel::Split, px(0)}, {Channel::Opacity, px(g.leaving ? 0 : 1)}},
                     ""});
      lists.push_back(std::move(last));
      continue;
    }
    double top = random(0, 70);
    double split = random(.03, .09) * left;
    double bottom = random(0, 90 - top);
    double shove = random(-.12, .12) * left;
    double skew = random(-12, 12) * left; // skewX(deg)
    double opacity = g.leaving && mulberry(rng) < .3 ? .4 : 1;
    double share = g.leaving ? 1 - left : left;
    out.push_back({std::nullopt,
                   {{Channel::ClipTop, px(top / 100)}, {Channel::ClipBottom, px(bottom / 100)},
                    {Channel::ClipSides, px(1)}, {Channel::Split, Amount{0, split, 0, 0, 0}},
                    {Channel::Opacity, px(opacity)}},
                   "steps(1, end)"});
    lists.push_back(std::vector<TransformFn>{
        fn(K::Translate, Amount{0, shove, 0, 0, share}, Amount{0, 0, 0, 0, share}),
        fn(K::SkewX, px(skew), px(0))});
  }
  e.keyframes = std::move(out);
  e.transforms = std::move(lists);
}
std::vector<double> computedOffsets(const std::vector<std::optional<double>> &given) {
  // Web Animations "compute missing keyframe offsets".
  std::vector<double> out(given.size());
  std::vector<bool> known(given.size());
  for (size_t i = 0; i < given.size(); ++i) {
    known[i] = given[i].has_value();
    out[i] = given[i].value_or(0);
  }
  if (given.empty())
    return out;
  if (!known.back()) {
    out.back() = 1;
    known.back() = true;
  }
  if (given.size() > 1 && !known.front()) {
    out.front() = 0;
    known.front() = true;
  }
  for (size_t i = 1; i < given.size(); ++i) {
    if (known[i])
      continue;
    size_t next = i;
    while (!known[next])
      ++next;
    double a = out[i - 1], b = out[next];
    for (size_t j = i; j < next; ++j)
      out[j] = a + (b - a) * double(j - i + 1) / double(next - i + 1);
    i = next;
  }
  return out;
}

double Transition::Running::apply(Channel c, double under, double now) const {
  if (!(channels & bit(c)))
    return under;
  double local = now - start, p;
  if (local < delay) {
    if (fill != Fill::Backwards && fill != Fill::Both)
      return under;
    p = 0;
  } else if (local >= delay + duration - kTimeEpsilon) {
    if (fill != Fill::Forwards && fill != Fill::Both)
      return under;
    p = 1;
  } else
    p = (local - delay) / duration;
  // The effect's easing transforms the whole iteration's progress.
  if (easing)
    p = easing(p);
  // Property-specific keyframes, with neutral ones (the underlying value) at
  // 0 and 1 where none sets the channel.
  struct K {
    double offset, value;
    const Curve *easing;
  };
  // glitch's cuts can be many: past the buffer, a reused one per thread.
  std::array<K, 32> small;
  thread_local std::vector<K> large;
  K *ks = small.data();
  if (keys.size() + 2 > small.size()) {
    large.resize(keys.size() + 2);
    ks = large.data();
  }
  size_t n = 0;
  auto valueOf = [&](const Key &k) {
    double v = k.value[at(c)];
    return composite == Composite::Add ? combine(c, under, v) : v;
  };
  bool zero = false, one = false;
  for (auto &k : keys)
    if (k.has & bit(c)) {
      zero = zero || k.offset == 0;
      one = one || k.offset == 1;
    }
  if (!zero)
    ks[n++] = {0, under, nullptr};
  for (auto &k : keys)
    if (k.has & bit(c))
      ks[n++] = {k.offset, valueOf(k), &k.easing};
  if (!one)
    ks[n++] = {1, under, nullptr};
  size_t zeros = 0, ones = 0;
  for (size_t i = 0; i < n; ++i) {
    zeros += ks[i].offset == 0;
    ones += ks[i].offset == 1;
  }
  if (p < 0 && zeros > 1)
    return ks[0].value;
  if (p >= 1 && ones > 1)
    return ks[n - 1].value;
  size_t s = 0;
  bool found = false;
  for (size_t i = 0; i < n; ++i)
    if (ks[i].offset <= p && ks[i].offset < 1) {
      s = i;
      found = true;
    }
  if (!found)
    s = 0;
  if (s + 1 >= n)
    return ks[s].value;
  auto &a = ks[s], &b = ks[s + 1];
  double span = b.offset - a.offset;
  double dist = span == 0 ? 1 : (p - a.offset) / span;
  if (a.easing && *a.easing)
    dist = (*a.easing)(dist);
  return a.value + (b.value - a.value) * dist;
}

std::optional<double> Transition::Running::progress(double now) const {
  double local = now - start, p;
  if (local < delay) {
    if (fill != Fill::Backwards && fill != Fill::Both)
      return std::nullopt;
    p = 0;
  } else if (local >= delay + duration - kTimeEpsilon) {
    if (fill != Fill::Forwards && fill != Fill::Both)
      return std::nullopt;
    p = 1;
  } else
    p = (local - delay) / duration;
  if (easing)
    p = easing(p);
  return p;
}

std::pair<double, double> Transition::Running::originAt(double now) const {
  const std::pair<double, double> centre{.5, .5};
  auto at = progress(now);
  if (!at)
    return centre;
  double p = *at;
  struct K {
    double offset;
    std::pair<double, double> v;
    const Curve *easing;
  };
  std::array<K, 16> ks;
  size_t n = 0;
  bool zero = false, one = false;
  for (size_t i = 0; i < keys.size(); ++i)
    if (i < keyOrigins.size() && keyOrigins[i]) {
      zero = zero || keys[i].offset == 0;
      one = one || keys[i].offset == 1;
    }
  if (!zero)
    ks[n++] = {0, centre, nullptr};
  for (size_t i = 0; i < keys.size(); ++i)
    if (i < keyOrigins.size() && keyOrigins[i])
      ks[n++] = {keys[i].offset, *keyOrigins[i], &keys[i].easing};
  if (!one)
    ks[n++] = {1, centre, nullptr};
  if (n == 2 && !zero && !one)
    return centre;
  size_t zeros = 0, ones = 0;
  for (size_t i = 0; i < n; ++i) {
    zeros += ks[i].offset == 0;
    ones += ks[i].offset == 1;
  }
  if (p < 0 && zeros > 1)
    return ks[0].v;
  if (p >= 1 && ones > 1)
    return ks[n - 1].v;
  size_t s = 0;
  for (size_t i = 0; i < n; ++i)
    if (ks[i].offset <= p && ks[i].offset < 1)
      s = i;
  if (s + 1 >= n)
    return ks[s].v;
  auto &a = ks[s], &b = ks[s + 1];
  double span = b.offset - a.offset;
  double dist = span == 0 ? 1 : (p - a.offset) / span;
  if (a.easing && *a.easing)
    dist = (*a.easing)(dist);
  // Discrete: the earlier value until halfway.
  return dist < .5 ? a.v : b.v;
}

std::optional<Transition::Affine> Transition::Running::applyList(const std::vector<Fn> &under,
                                                                  double now) const {
  auto at = progress(now);
  if (!at)
    return std::nullopt;
  double p = *at;
  // Property-specific keyframes, neutral ones (the underlying list) at 0
  // and 1 where none sets the transform.
  struct K {
    double offset;
    const std::vector<Fn> *list;
    const Curve *easing;
  };
  std::array<K, 16> ks;
  size_t n = 0;
  bool zero = false, one = false;
  for (size_t i = 0; i < keys.size(); ++i)
    if (i < keyLists.size() && keyLists[i]) {
      zero = zero || keys[i].offset == 0;
      one = one || keys[i].offset == 1;
    }
  if (!zero)
    ks[n++] = {0, &under, nullptr};
  for (size_t i = 0; i < keys.size(); ++i)
    if (i < keyLists.size() && keyLists[i])
      ks[n++] = {keys[i].offset, &*keyLists[i], &keys[i].easing};
  if (!one)
    ks[n++] = {1, &under, nullptr};
  size_t zeros = 0, ones = 0;
  for (size_t i = 0; i < n; ++i) {
    zeros += ks[i].offset == 0;
    ones += ks[i].offset == 1;
  }
  if (p < 0 && zeros > 1)
    return product(*ks[0].list);
  if (p >= 1 && ones > 1)
    return product(*ks[n - 1].list);
  size_t s = 0;
  for (size_t i = 0; i < n; ++i)
    if (ks[i].offset <= p && ks[i].offset < 1)
      s = i;
  if (s + 1 >= n)
    return product(*ks[s].list);
  auto &a = ks[s], &b = ks[s + 1];
  double span = b.offset - a.offset;
  double dist = span == 0 ? 1 : (p - a.offset) / span;
  if (a.easing && *a.easing)
    dist = (*a.easing)(dist);
  return blendLists(*a.list, *b.list, dist);
}

bool Transition::listed(const Track &t) const {
  return std::any_of(t.effects.begin(), t.effects.end(), [](const Running &r) { return r.lists; });
}

Transition::Affine Transition::transformOf(const Track &t, double now, double &originX,
                                           double &originY) const {
  originX = originY = .5;
  Affine m{t.base[0], t.base[1], t.base[2], t.base[3],
           t.channel[at(Channel::X)].sample(now).value,
           t.channel[at(Channel::Y)].sample(now).value};
  // A chained effect that has begun cancelled the ones before it.
  size_t from = 0;
  for (size_t i = 0; i < t.effects.size(); ++i) {
    auto &e = t.effects[i];
    if (e.cancels && (e.channels & bit(Channel::X)) && now >= e.start + e.delay - kTimeEpsilon)
      from = i;
  }
  for (size_t i = from; i < t.effects.size(); ++i) {
    auto &e = t.effects[i];
    if (!e.lists) {
      m.e = e.apply(Channel::X, m.e, now);
      m.f = e.apply(Channel::Y, m.f, now);
      continue;
    }
    // The underlying list: the translation, then the rest as a matrix.
    std::vector<Fn> under;
    if (m.e != 0 || m.f != 0)
      under.push_back({Fn::Translate, {m.e, m.f}});
    if (m.a != 1 || m.b != 0 || m.c != 0 || m.d != 1)
      under.push_back({Fn::Matrix, {m.a, m.b, m.c, m.d, 0, 0}});
    if (auto r = e.applyList(under, now)) {
      m = *r;
      std::tie(originX, originY) = e.originAt(now);
    }
  }
  return m;
}

double Transition::value(const Track &t, Channel c, double now) const {
  if ((c == Channel::X || c == Channel::Y) && listed(t)) {
    double ox, oy;
    auto m = transformOf(t, now, ox, oy);
    return c == Channel::X ? m.e : m.f;
  }
  double v = t.channel[at(c)].sample(now).value;
  // A chained effect that has begun cancelled the ones before it (on what it
  // animates).
  size_t from = 0;
  for (size_t i = 0; i < t.effects.size(); ++i) {
    auto &e = t.effects[i];
    if (e.cancels && (e.channels & bit(c)) && now >= e.start + e.delay - kTimeEpsilon)
      from = i;
  }
  for (size_t i = from; i < t.effects.size(); ++i)
    v = t.effects[i].apply(c, v, now);
  return v;
}

bool Transition::gone(const Track &t, double now) const {
  if (t.phase != Phase::Exit ||
      !t.channel[at(Channel::Opacity)].sample(now).settled)
    return false;
  if (!t.sched.empty() && now < t.sched.back().first - kFrameEpsilon)
    return false;
  for (auto &e : t.effects)
    if (now < e.end() - kTimeEpsilon)
      return false;
  for (size_t c = 0; c < kChannels; ++c)
    if ((t.waits & (1u << c)) && !t.channel[c].sample(now).settled)
      return false;
  if ((t.waits & kWaitX) && !t.x.sample(now).settled)
    return false;
  if ((t.waits & kWaitY) && !t.y.sample(now).settled)
    return false;
  return true;
}

std::pair<double, Curve> morphEase(const TransitionOptions &options) {
  auto preset = options.preset ? options.preset : classic();
  auto [d, ease] = easeOf(options, *preset);
  return {options.reducedMotion ? 0. : d, ease};
}

void Transition::reset(const std::vector<Box> &boxes,
                       const TransitionOptions &options) {
  validate(boxes);
  auto preset = options.preset ? options.preset : classic();
  tracks.clear();
  order.clear();
  layout.clear();
  breaks.clear();
  started.clear();
  rootEffects.clear();
  holdUntil = -std::numeric_limits<double>::infinity();
  widthTarget = 0;
  for (auto &b : boxes)
    if (!isBreak(b))
      widthTarget = std::max(widthTarget, b.x + b.width);
  width = Axis(widthTarget);
  rtl = options.rtl;
  for (auto &b : boxes) {
    layout.push_back(b.segment.id);
    if (isBreak(b)) {
      breaks.insert(b.segment.id);
      continue;
    }
    std::array<Axis, kChannels> channel;
    for (size_t i = 0; i < kChannels; ++i)
      channel[i] = Axis(rest(static_cast<Channel>(i)));
    tracks.emplace(b.segment.id,
                   Track{b, Axis(b.x), Axis(b.y), channel, Phase::Persist, 0, 0,
                         preset->kind(b.segment.kind).slot,
                         preset->kind(b.segment.kind).feather});
    order.push_back(b.segment.id);
  }
}

void Transition::update(const std::vector<Box> &boxes, double now,
                        const TransitionOptions &options,
                        const std::map<Text, std::pair<double, double>> &exits,
                        const Splits &splits,
                        const std::map<Text, std::pair<double, double>> &enters) {
  validate(boxes);
  finite(now, "time");
  durationValid(options.durationMs);
  finite(options.fontSize, "font size");
  finite(options.lineClear, "line clear");
  finite(options.lineHeight, "line height");
  finite(options.slotTop, "slot top");
  finite(options.slotBottom, "slot bottom");
  if (!options.easing)
    throw std::invalid_argument("missing curve");
  for (auto &[id, p] : exits) {
    finite(p.first, "exit x");
    finite(p.second, "exit y");
  }
  for (auto &[id, p] : enters) {
    finite(p.first, "enter x");
    finite(p.second, "enter y");
  }
  auto preset = options.preset ? options.preset : classic();
  auto [d, ease] = easeOf(options, *preset);
  if (options.reducedMotion || d == 0) {
    reset(boxes, options);
    return;
  }
  started.clear();
  // C6 scramble: draws upstream never made (frames from now on, of an
  // aborted morph) go back to the RNG.
  if (!pendingDraws.empty()) {
    for (auto &[at, state] : pendingDraws)
      if (at >= now - kTimeEpsilon) {
        rng = state;
        break;
      }
    pendingDraws.clear();
  }
  // Split words: their letters take the word's place in the previous layout,
  // each where it sat inside the word, carrying on from the word's pose.
  // In rounds: a word that is itself a part of a run reopened this change
  // splits once the run has given it its own track.
  // Upstream's hook `was` is the rendered string by ID: a box split from a
  // word or reopened run has none (its ID wasn't rendered).
  std::set<Text> splitFrom;
  for (size_t round = 0; round < 4 && !splits.empty(); ++round) {
    std::map<Text, std::vector<Text>> lettersOf;
    for (auto &[letter, from] : splits) {
      finite(from.second.x, "split x");
      finite(from.second.y, "split y");
      if (tracks.count(from.first) && !tracks.count(letter))
        lettersOf[from.first].push_back(letter);
    }
    if (lettersOf.empty())
      break;
    for (auto &[word, letters] : lettersOf) {
      // In text order: the old boxes' x along the word (y breaks ties).
      std::sort(letters.begin(), letters.end(), [&](auto &a, auto &b) {
        auto &p = splits.at(a).second, &q = splits.at(b).second;
        return std::pair{p.y, p.x} < std::pair{q.y, q.x};
      });
      auto parent = tracks.at(word);
      double x = parent.x.sample(now).value, y = parent.y.sample(now).value;
      for (auto &letter : letters) {
        Track t = parent;
        Box box = splits.at(letter).second;
        box.segment.id = letter;
        if (box.segment.kind.empty())
          box.segment.kind = parent.box.segment.kind;
        t.x = Axis(x + box.x - parent.box.x);
        t.y = Axis(y + box.y - parent.box.y);
        t.box = box;
        tracks.emplace(letter, std::move(t));
        splitFrom.insert(letter);
      }
      auto swap = [&](std::vector<Text> &ids) {
        auto at = std::find(ids.begin(), ids.end(), word);
        if (at == ids.end())
          return;
        at = ids.erase(at);
        ids.insert(at, letters.begin(), letters.end());
      };
      swap(order);
      swap(layout);
      tracks.erase(word);
    }
  }
  // Upstream's line for this change (see TransitionOptions::lineClear), set
  // below.
  double line = 0;
  auto resolve = [&](const Amount &a, const Box &b) {
    double clear = options.lineClear > 0 ? options.lineClear
                   : line > 0 ? line + options.slotTop + options.slotBottom
                              : b.height;
    return a.px + a.em * options.fontSize + a.clear * clear + a.box * b.height +
           a.width * b.width + a.cssPx * options.cssPx;
  };
  // The previous in-flow layout (exits and line breaks excluded), as
  // upstream's measure(); and the in-flow order with line breaks kept.
  std::map<Text, Box> was;
  for (auto &id : order) {
    auto &t = tracks.at(id);
    if (t.phase != Phase::Exit)
      was.emplace(id, t.box);
  }
  if (options.lineHeight > 0) {
    line = options.lineHeight;
  } else {
    double height = 0;
    size_t lines = 1;
    for (auto &b : boxes) {
      lines += isBreak(b);
      if (!isBreak(b))
        height = std::max(height, b.y + b.height);
    }
    line = height / static_cast<double>(lines);
  }
  // The root's width follows the new value's, as upstream's container. A
  // right-to-left paragraph hangs from the right edge, so the tracks move to
  // the new width's frame (drawn offset by width - widthTarget, nothing jumps)
  // and an arriving box's anchor is measured with the root still at its old
  // width: its layout move is less the change in width.
  double newWidth = 0;
  for (auto &b : boxes)
    if (!isBreak(b))
      newWidth = std::max(newWidth, b.x + b.width);
  double widened = options.rtl ? newWidth - widthTarget : 0;
  double wide = width.sample(now).value;
  double offsetWas = rtl ? wide - widthTarget : 0;
  double offsetNow = options.rtl ? wide - newWidth : 0;
  // Leaving boxes are placed on their own, outside the line: they never ride.
  if (offsetWas != offsetNow)
    for (auto &[id, t] : tracks)
      if (t.phase != Phase::Exit)
        t.x.shift(offsetWas - offsetNow);
  // Only a real change of width animates: retargeting to the same width would
  // keep the transition active for a whole duration with nothing moving.
  if (std::abs(newWidth - widthTarget) > 1e-6)
    width.retarget(newWidth, now, d, ease);
  widthTarget = newWidth;
  rtl = options.rtl;
  std::vector<Text> inFlow;
  for (auto &id : layout)
    if (breaks.count(id) || was.count(id))
      inFlow.push_back(id);
  std::map<Text, const Box *> current;
  std::vector<Text> ids;
  std::set<Text> newIds, persistent, newBreaks;
  for (auto &b : boxes) {
    current.emplace(b.segment.id, &b);
    ids.push_back(b.segment.id);
    newIds.insert(b.segment.id);
    if (isBreak(b))
      newBreaks.insert(b.segment.id);
    else if (was.count(b.segment.id))
      persistent.insert(b.segment.id);
  }
  // How far a box moved in layout. A line break has no box, so it moves by
  // nothing, as upstream's computeDelta on an unmeasured ID.
  auto moved = [&](const Text &id) {
    auto a = was.find(id);
    auto b = current.find(id);
    if (a == was.end() || b == current.end() || newBreaks.count(id))
      return std::pair{0., 0.};
    double pad =
        (preset->kind(b->second->segment.kind).slot ? options.slotTop : 0) -
        (tracks.at(id).slot ? options.slotTop : 0);
    return std::pair{b->second->x - a->second.x,
                     b->second->y - a->second.y - pad};
  };
  Curve linear = [](double t) { return t; };

  // Arriving runs: a new line break has no measure, so it always counts as
  // arriving and joins the run, exactly as upstream.
  std::map<Text, Centre> enterGroups;
  if (preset->groups)
    for (auto &run :
         runsOf(ids, [&](const Text &id) { return !was.count(id); })) {
      if (run.size() < kGroupMin)
        continue;
      double l = INFINITY, r = -INFINITY, t = INFINITY, b = -INFINITY;
      for (auto &id : run) {
        if (newBreaks.count(id))
          continue;
        auto &box = *current.at(id);
        l = std::min(l, box.x), r = std::max(r, box.x + box.width);
        t = std::min(t, box.y), b = std::max(b, box.y + box.height);
      }
      if (!std::isfinite(l))
        continue;
      for (auto &id : run)
        enterGroups[id] = {(l + r) / 2, (t + b) / 2};
    }
  // Leaving runs: a line break leaves no box to move, so it ends the run.
  std::set<Text> leaving;
  for (auto &id : inFlow)
    if (!newIds.count(id))
      leaving.insert(id);
  std::map<Text, Centre> exitGroups;
  if (preset->groups)
    for (auto &run : runsOf(inFlow, [&](const Text &id) {
           return leaving.count(id) && !breaks.count(id);
         })) {
      if (run.size() < kGroupMin)
        continue;
      double l = INFINITY, r = -INFINITY, t = INFINITY, b = -INFINITY;
      for (auto &id : run) {
        auto &track = tracks.at(id);
        double x = track.x.sample(now).value, y = track.y.sample(now).value;
        l = std::min(l, x), r = std::max(r, x + track.box.width);
        t = std::min(t, y), b = std::max(b, y + track.box.height);
      }
      for (auto &id : run)
        exitGroups[id] = {(l + r) / 2, (t + b) / 2};
    }

  // Staggered boxes are counted per side, without the grouped ones.
  // A leaving box never comes back: its ID arrives anew beside it while it
  // carries on leaving, as upstream's reconcileChildren never reuses an
  // element marked exiting (utils/dom.ts).
  auto isLeaving = [&](const Track &t) {
    return t.phase == Phase::Exit;
  };
  auto alive = [&](const Text &id) {
    auto f = tracks.find(id);
    return f != tracks.end() && !gone(f->second, now) &&
           !isLeaving(f->second);
  };
  size_t arriving = 0, departing = 0;
  for (auto &b : boxes)
    if (!isBreak(b) && !enterGroups.count(b.segment.id) &&
        !alive(b.segment.id))
      ++arriving;
  for (auto &id : inFlow)
    if (leaving.count(id) && !breaks.count(id) && !exitGroups.count(id))
      ++departing;
  // The line each box sits on: the line breaks before it (upstream lineOf),
  // in the new order for arriving boxes and the old one for leaving boxes.
  std::map<Text, size_t> newLine, oldLine;
  {
    size_t line = 0;
    for (auto &b : boxes)
      isBreak(b) ? void(++line) : void(newLine[b.segment.id] = line);
    line = 0;
    for (auto &id : inFlow)
      breaks.count(id) ? void(++line) : void(oldLine[id] = line);
  }
  auto staggerDelay = [&](size_t index, size_t count) {
    if (preset->staggerByLine)
      return index * preset->stagger * d;
    return index *
           std::min(preset->stagger,
                    preset->staggerSpan / std::max<double>(1, count - 1.)) *
           d;
  };
  // Runs a hook's tweens; channels it leaves alone go back to rest.
  auto play = [&](Track &t, const Hook &hook, size_t index, size_t count,
                  bool fresh) {
    if (hook.lens) {
      // Mid-turn (a rotation still easing), the origin eases from where it
      // was with the hook's turn; else it is the lens's.
      const Tween *turn = nullptr;
      for (auto &tw : hook.tweens)
        if (tw.channel == Channel::RotateX || tw.channel == Channel::RotateY)
          turn = &tw;
      bool turning = !fresh && turn && t.perspective > 0 &&
                     (!t.channel[at(Channel::RotateX)].sample(now).settled ||
                      !t.channel[at(Channel::RotateY)].sample(now).settled);
      double ox = hook.lens->originX, oy = hook.lens->originY;
      if (turning && !options.restPose) {
        double wait = d * turn->delay + (turn->stagger ? staggerDelay(index, count) : 0);
        Curve c = turn->curve ? turn->curve : ease;
        t.turnXEase.animate(t.turnXEase.sample(now).value, ox, now, d * turn->duration, c, wait);
        t.turnYEase.animate(t.turnYEase.sample(now).value, oy, now, d * turn->duration, c, wait);
      } else {
        t.turnXEase = Axis(ox);
        t.turnYEase = Axis(oy);
      }
      t.perspective = resolve(hook.lens->perspective, t.box);
      t.turnX = ox;
      t.turnY = oy;
      t.turnZ = resolve(hook.lens->originZ, t.box);
      t.backfaceHidden = hook.lens->backfaceHidden;
    }
    std::array<bool, kChannels> touched{};
    // Channels the hook's effects drive hold what they reached instead.
    for (auto &e : hook.effects)
      for (size_t c = 0; c < kChannels; ++c)
        if (channelsOf(e) & (1u << c))
          touched[c] = true;
    for (auto &tw : hook.tweens) {
      auto &axis = t.channel[at(tw.channel)];
      double to = tw.to ? resolve(*tw.to, t.box) : rest(tw.channel);
      double wait =
          d * tw.delay + (tw.stagger ? staggerDelay(index, count) : 0);
      if (hook.stacks && !tw.from)
        axis.animateOver(to, now, d * tw.duration, tw.curve ? tw.curve : ease, wait);
      else {
        // With no start of its own, a channel starts where it is only if upstream
        // reads it back: translation and rotation (transform) and opacity
        // (animateFrom's first keyframe; a detached exit's left/top and inline
        // opacity). Anything else (filter, clips, tint, the caret, the scale
        // property) starts from its underlying value, the cancelled motion gone.
        bool read = tw.channel == Channel::X || tw.channel == Channel::Y ||
                    tw.channel == Channel::Rotate || tw.channel == Channel::Opacity ||
                    tw.channel == Channel::RotateX || tw.channel == Channel::RotateY ||
                    (tw.channel == Channel::Scale && t.unscaled);
        double from = tw.from ? resolve(*tw.from, t.box)
                      : read ? axis.sample(now).value
                             : rest(tw.channel);
        axis.animate(from, to, now, d * tw.duration, tw.curve ? tw.curve : ease,
                     wait);
      }
      touched[at(tw.channel)] = true;
    }
    if (fresh)
      return;
    for (size_t i = 0; i < kChannels; ++i) {
      auto c = static_cast<Channel>(i);
      if (touched[i] || t.channel[i].target() == rest(c))
        continue;
      t.channel[i].animate(t.channel[i].sample(now).value, rest(c), now, d,
                           ease);
    }
  };

  // C1: a restarted box's effects are cancelled, as upstream cancels its
  // animations. What upstream reads back from the screen afterwards carries
  // on; anything else snaps back to its underlying value:
  //  - the engine's own motion (animateEnterOrPersist) and a leaving box
  //    (readDetached) read translation and opacity, and a leaving box the rest
  //    of its transform (a transform's scale): those channels hold the pose
  //    they reached (settle's `carry`);
  //  - a plugin hook's effects (ctx.animate → animateFrom) start from the
  //    pose instead (`Where`, written into their first keyframe), so the
  //    channels they animate go back to rest underneath.
  // The `scale` property, filters and clips are never read back.
  const uint32_t pose = bit(Channel::X) | bit(Channel::Y) | bit(Channel::Opacity);
  auto settle = [&](Track &t, uint32_t carry) {
    if (t.effects.empty())
      return;
    uint32_t driven = 0;
    for (auto &e : t.effects)
      driven |= e.channels;
    std::array<double, kChannels> held{};
    for (size_t c = 0; c < kChannels; ++c)
      if (driven & carry & (1u << c)) {
        auto ch = static_cast<Channel>(c);
        held[c] = options.restPose ? rest(ch) : value(t, ch, now);
      }
    t.effects.clear();
    for (size_t c = 0; c < kChannels; ++c)
      if (driven & carry & (1u << c))
        t.channel[c] = Axis(held[c]);
  };
  // animateFrom's `where`: a box still in motion, its transform (translation
  // from its old layout place; a transform's scale) and opacity on screen.
  struct Where {
    double tx = 0, ty = 0, scale = 1, opacity = 1, rotateX = 0, rotateY = 0;
    // C5: the rest of its transform (a 2D linear part), from transform lists,
    // and its transform-origin (shares).
    std::array<double, 4> linear{1, 0, 0, 1};
    double originX = .5, originY = .5;
    bool moving = false;
  };
  auto whereOf = [&](const Track &t) {
    Where w;
    w.moving = !t.x.sample(now).settled || !t.y.sample(now).settled;
    for (auto &c : t.channel)
      w.moving = w.moving || !c.sample(now).settled;
    for (auto &e : t.effects)
      w.moving = w.moving || now < e.end() || e.fill == Fill::Forwards ||
                 e.fill == Fill::Both;
    if (options.restPose)
      return w;
    w.tx = t.x.sample(now).value - t.box.x + value(t, Channel::X, now);
    w.ty = t.y.sample(now).value - t.box.y + value(t, Channel::Y, now);
    w.scale = t.unscaled ? value(t, Channel::Scale, now) : 1;
    w.opacity = value(t, Channel::Opacity, now);
    w.rotateX = value(t, Channel::RotateX, now);
    w.rotateY = value(t, Channel::RotateY, now);
    if (listed(t) || t.base != std::array<double, 4>{1, 0, 0, 1}) {
      double ox, oy;
      auto m = transformOf(t, now, ox, oy);
      w.linear = {m.a, m.b, m.c, m.d};
      w.originX = ox;
      w.originY = oy;
    }
    return w;
  };
  auto touchedBy = [](const Hook &hook) {
    uint32_t m = 0;
    for (auto &e : hook.effects)
      m |= channelsOf(e);
    return m;
  };
  // C4, ripple: where the old and new text first differ, and each new box's
  // place in the new text (UTF-16; a line break has none), as upstream's
  // readPlace / placeOf.
  size_t rippleStart = 0, rippleLength = 0;
  std::map<Text, size_t> places;
  {
    Text before, after;
    for (auto &id : inFlow)
      before += breaks.count(id) ? Text(u"\n") : tracks.at(id).box.segment.text;
    size_t at = 0;
    for (auto &b : boxes) {
      after += b.segment.text;
      if (isBreak(b))
        continue;
      places[b.segment.id] = at;
      at += b.segment.text.size();
    }
    while (rippleStart < before.size() && rippleStart < after.size() &&
           before[rippleStart] == after[rippleStart])
      ++rippleStart;
    rippleLength = after.size();
  }
  // upstream holdContainerSize: an emptied value keeps its size a duration.
  holdUntil = -std::numeric_limits<double>::infinity();
  if (std::none_of(boxes.begin(), boxes.end(), [](const Box &b) { return !isBreak(b); }))
    holdUntil = now + d;
  std::set<const Effect *> rootStarted; // root effects begun this change
  // Root effects that have run their course go.
  std::erase_if(rootEffects, [&](const Running &r) { return now >= r.end() - kTimeEpsilon; });
  // Starts a hook's effects on a box; `delta` is its layout move as upstream
  // hands it to the hook.
  auto ceilFrame = [&](double at) {
    if (!options.chainFrames)
      return at;
    double k = std::ceil((at - options.frameOrigin) / options.frameMs - 1e-6);
    return options.frameOrigin + k * options.frameMs;
  };
  auto begin = [&](Track &t, const Hook &hook, size_t index, size_t count,
                   std::pair<double, double> delta, Phase phase,
                   const Where *from = nullptr, size_t place = 0) {
    for (auto &asked : hook.effects) {
      // neon: its slide only when there is a move (upstream's `x || y`).
      if (asked.ifMoved && delta.first + (from ? from->tx : 0) == 0 &&
          delta.second + (from ? from->ty : 0) == 0)
        continue;
      // C8 glitch: this box's cuts, drawn now (upstream's frames(), each
      // keyframe's Math.random() calls in source order).
      Effect drawn;
      if (asked.glitch) {
        drawn = asked;
        glitchFrames(drawn, *asked.glitch, rng);
      }
      const Effect &e = asked.glitch ? drawn : asked;
      if (e.target == EffectTarget::Mover)
        throw std::invalid_argument("effect target not supported yet");
      // A root effect starts once per change, with the first box that runs
      // its hook (stamp's shake: upstream's per-morph `shaken`).
      if (e.target == EffectTarget::Root) {
        if (!rootStarted.insert(&e).second)
          continue;
      }
      Running r;
      r.start = now;
      r.duration = e.durationMs ? *e.durationMs : d * e.duration;
      r.delay = (e.delayMs ? *e.delayMs : d * e.delay) +
                (e.stagger ? staggerDelay(index, count) : 0);
      if (e.keystrokeMs) {
        double k = e.reverse ? double(count) - 1 - double(index) : double(index);
        r.delay += *e.keystrokeMs * (k + (e.afterLeaving ? double(departing) : 0));
      }
      if (e.placeDelay)
        r.delay += double(place) * *e.placeDelay * d;
      // Upstream's hook index: a staying box's among the staying boxes.
      size_t hookIndex = phase == Phase::Persist ? place : index;
      if (e.spread)
        r.delay += double(index) / std::max<double>(1, double(count)) * *e.spread * d;
      if (e.cycle && e.cycle->first > 0)
        r.delay += double(hookIndex % size_t(e.cycle->first)) * e.cycle->second * d;
      double factor = e.table.empty() ? 1 : e.table[hookIndex % e.table.size()];
      if (e.indexCycle && e.indexCycle->first > 0)
        r.delay += double(index % size_t(e.indexCycle->first)) * e.indexCycle->second * d;
      if (e.chained && hook.effects.size() > 1)
        r.delay = ceilFrame(now + r.delay) - now;
      if (e.ripple) {
        double far = std::max({1., double(rippleStart),
                               double(rippleLength) - double(rippleStart)});
        double place = places.count(t.box.segment.id)
                           ? double(places.at(t.box.segment.id))
                           : double(rippleStart);
        r.delay += std::abs(place - double(rippleStart)) *
                   std::min(*e.ripple, .5 / far) * d;
      }
      durationValid(r.duration);
      durationValid(r.delay);
      auto curve = [](const std::string &name) -> Curve {
        if (name.empty())
          return {};
        auto c = parseEffectEasing(name);
        if (!c)
          throw std::invalid_argument("effect easing");
        return *c;
      };
      r.easing = e.morphEase ? ease : curve(e.easing);
      r.fill = e.fill;
      r.composite = e.composite;
      r.chained = e.chained;
      r.cancels = e.cancels;
      r.props = propsOf(e);
      std::vector<std::optional<double>> given;
      for (auto &k : e.keyframes)
        given.push_back(k.offset);
      auto offsets = computedOffsets(given);
      // The move a delta share is of (upstream's delta, plus the pose on
      // screen when it asks for `from`).
      double moveX = delta.first + (e.withFrom && from ? from->tx : 0),
             moveY = delta.second + (e.withFrom && from ? from->ty : 0);
      for (size_t i = 0; i < e.keyframes.size(); ++i) {
        Running::Key key{offsets[i], {}, 0, curve(e.keyframes[i].easing)};
        r.keyLists.emplace_back();
        r.keyOrigins.push_back(e.originSet ? std::optional(std::pair{e.originX, e.originY}) : std::nullopt);
        if (i < e.transforms.size() && e.transforms[i]) {
          auto &list = e.transforms[i];
          if (e.composite != Composite::Replace)
            throw std::invalid_argument("additive transform list");
          std::vector<Fn> fns;
          for (auto &f : *list) {
            auto amount = [&](const Amount &a, const Amount &k, double move) {
              double v = resolve(a, t.box) + a.delta * move + factor * (resolve(k, t.box) + k.delta * move);
              finite(v, "transform value");
              return v;
            };
            using K = TransformFn::Kind;
            Fn fn;
            fn.kind = f.kind == K::Translate ? Fn::Translate
                      : f.kind == K::Scale   ? Fn::Scale
                      : f.kind == K::Rotate  ? Fn::Rotate
                                             : Fn::SkewX;
            fn.v[0] = amount(f.x, f.xByIndex, moveX);
            fn.v[1] = amount(f.y, f.yByIndex, moveY);
            fns.push_back(fn);
          }
          r.keyLists.back() = std::move(fns);
          r.lists = true;
          r.channels |= bit(Channel::X) | bit(Channel::Y);
        }
        for (auto &[c, amount] : e.keyframes[i].values) {
          if (r.keyLists.back() && (c == Channel::X || c == Channel::Y || c == Channel::Scale || c == Channel::Rotate))
            throw std::invalid_argument("channel beside a transform list");
          double move = c == Channel::X ? moveX
                        : c == Channel::Y ? moveY
                                          : 0;
          double v = resolve(amount, t.box) + amount.delta * move;
          finite(v, "keyframe value");
          key.value[at(c)] = v;
          key.has |= bit(c);
          r.channels |= bit(c);
        }
        r.keys.push_back(std::move(key));
      }
      // animateFrom: a box still moving starts from where it is. A keyframe
      // at 0 comes first; the transform's and opacity's are what's on screen
      // (its layout move added to the translation).
      if (from && from->moving && e.composite == Composite::Replace && !e.plain) {
        if (r.keys.empty() || r.keys.front().offset > 0) {
          r.keys.insert(r.keys.begin(), Running::Key{0, {}, 0, {}});
          r.keyLists.insert(r.keyLists.begin(), std::nullopt);
          r.keyOrigins.insert(r.keyOrigins.begin(), std::nullopt);
          offsets.insert(offsets.begin(), 0.);
        }
        auto &k = r.keys.front();
        auto set = [&](Channel c, double v) {
          k.value[at(c)] = v;
          k.has |= bit(c);
          r.channels |= bit(c);
        };
        uint32_t has = 0;
        for (auto &key : r.keys)
          has |= key.has;
        uint32_t transform = bit(Channel::X) | bit(Channel::Y) |
                             (e.transformScale ? bit(Channel::Scale) : 0);
        if (r.lists) {
          // C5: what's on screen, as a matrix: its linear part and its
          // translation, the layout move added (translate(shift) matrix(…)).
          // `none` on screen stays a list of its own (no matrix to blend).
          auto &l = from->linear;
          std::vector<Fn> was;
          if (delta.first != 0 || delta.second != 0)
            was.push_back({Fn::Translate, {delta.first, delta.second}});
          if (from->tx != 0 || from->ty != 0 || l != std::array<double, 4>{1, 0, 0, 1})
            was.push_back({Fn::Matrix, {l[0], l[1], l[2], l[3], from->tx, from->ty}});
          r.keyLists.front() = std::move(was);
          r.keyOrigins.front() = std::pair{from->originX, from->originY};
        } else if (has & (transform | bit(Channel::RotateX) | bit(Channel::RotateY))) {
          set(Channel::X, delta.first + from->tx);
          set(Channel::Y, delta.second + from->ty);
          if (e.transformScale)
            set(Channel::Scale, from->scale);
          // C5: a turn carries on from the angle on screen (upstream's
          // matrix3d read back, interpolated by decomposition: for one axis,
          // linearly in the angle). Only for effects that turn.
          uint32_t turns = bit(Channel::RotateX) | bit(Channel::RotateY);
          if (has & turns) {
            set(Channel::RotateX, from->rotateX);
            set(Channel::RotateY, from->rotateY);
          }
        }
        if (has & bit(Channel::Opacity))
          set(Channel::Opacity, from->opacity);
      }
      if (e.target == EffectTarget::Root) {
        started.push_back({Text(u"\0root", 5), Text(), phase, r.delay, r.duration,
                           e.morphEase ? "morph" : e.easing.empty() ? "linear" : e.easing,
                           e.fill, e.composite, offsets, r.keys.size(), r.props});
        rootEffects.push_back(std::move(r));
        continue;
      }
      if (r.channels & bit(Channel::Scale)) {
        t.centred = true;
        t.unscaled = e.transformScale;
      }
      started.push_back({t.box.segment.id, t.box.segment.text, phase, r.delay,
                         r.duration,
                         e.morphEase ? "morph" : e.easing.empty() ? "linear" : e.easing,
                         e.fill, e.composite, offsets, r.keys.size(), r.props});
      t.effects.push_back(std::move(r));
    }
  };
  // C6 programs (Hook::glyphs). Scramble's writes are simulated after every
  // box has had its hook, frame by frame in upstream's callback order.
  struct Scramble {
    Text key, text;
    const Hook::Glyphs *g;
    double from, until;
    bool enter;
  };
  std::vector<Scramble> scrambles;
  auto frameAfter = [&](double at) {
    double k = std::floor((at - options.frameOrigin) / options.frameMs + 1e-6) + 1;
    return options.frameOrigin + k * options.frameMs;
  };
  // Scramble's frame where `until` has passed (it hands back there).
  auto resolveFrame = [&](double until) {
    double f = frameAfter(now);
    while (f - now < until - kFrameEpsilon)
      f += options.frameMs;
    return f;
  };
  auto program = [&](Track &t, const Text &key, const Hook &hook, Phase phase,
                     const Text &from, size_t index, size_t count,
                     std::pair<double, double> delta, const Text &shownText = Text()) {
    auto &g = *hook.glyphs;
    const Text &text = shownText.empty() ? t.box.segment.text : shownText;
    auto show = [&](const Text &glyph) -> int {
      if (glyph == text)
        return 0;
      t.subs.push_back(glyph);
      return int(t.subs.size());
    };
    using K = Hook::Glyphs::Kind;
    if (g.kind == K::Lookalike) {
      if (phase == Phase::Exit)
        return;
      if (phase == Phase::Persist) {
        if (from.empty() || from == text)
          return;
        auto steps = lookPath(from, text, g.families);
        t.glyph0 = show(from);
        double wait = double(index) * g.rate * .5;
        for (size_t i = 0; i < steps.size(); ++i)
          t.sched.push_back({now + wait + double(i) * g.rate, show(steps[i])});
        return;
      }
      auto steps = lookPath(u" ", text, g.families);
      if (steps.empty())
        return;
      t.glyph0 = show(steps[0]);
      double wait = double(index) * g.rate * .5 + g.rate;
      for (size_t i = 1; i < steps.size(); ++i)
        t.sched.push_back({now + wait + double(i - 1) * g.rate, show(steps[i])});
      return;
    }
    if (g.kind == K::Flap) {
      if (phase == Phase::Exit || (phase == Phase::Persist && (from.empty() || from == text)))
        return;
      auto faces = drum(from, text, g.set, g.flips);
      double each = d / double(faces.size());
      Hook turns;
      // Each face starts when the last finished (its start plus its
      // duration, added up in turn as the clock does).
      double at = now;
      for (size_t k = 0; k < faces.size(); ++k) {
        int glyph = show(faces[k]);
        if (k == 0)
          t.glyph0 = glyph;
        else
          t.sched.push_back({at, glyph});
        Effect e;
        e.keyframes = {{std::nullopt, {{Channel::RotateX, Amount{-90, 0, 0, 0, 0}}}, ""},
                       {std::nullopt, {{Channel::RotateX, Amount{}}}, ""}};
        e.durationMs = each;
        e.delayMs = at - now;
        at = ceilFrame(at + each);
        e.easing = "ease-out";
        e.composite = Composite::Add;
        e.plain = k == 0;
        e.chained = k > 0;
        turns.effects.push_back(e);
      }
      begin(t, turns, index, count, delta, phase, nullptr, index);
      return;
    }
    // Scramble.
    if (phase == Phase::Persist)
      return;
    double start = double(index) * std::min(g.stagger, .5 / std::max(1., double(count) - 1)) * d;
    double from_ = phase == Phase::Enter ? start : 0;
    double until = phase == Phase::Enter ? start + d * g.hold : start + d * .25;
    scrambles.push_back({key, text, &g, from_, until, phase == Phase::Enter});
    Hook life;
    Effect e;
    if (phase == Phase::Enter) {
      // Hidden until its turn (upstream's opacity 0 → 0 for that long).
      if (start <= 0)
        return;
      e.keyframes = {{std::nullopt, {{Channel::Opacity, Amount{}}}, ""},
                     {std::nullopt, {{Channel::Opacity, Amount{}}}, ""}};
      e.durationMs = start;
    } else {
      // It goes when its scramble hands back.
      e.keyframes = {{std::nullopt, {{Channel::Opacity, Amount{1, 0, 0, 0, 0}}}, ""},
                     {std::nullopt, {{Channel::Opacity, Amount{1, 0, 0, 0, 0}}}, ""}};
      // Gone at that frame: a microsecond short, so a sample there (a clock at
      // 1e7 ms rounds sums by ~1e-9) never still finds it.
      e.durationMs = resolveFrame(until) - now - kFrameEpsilon;
    }
    life.effects = {e};
    begin(t, life, index, count, delta, phase, nullptr, index);
  };
  std::set<Text> again; // leaving boxes whose IDs arrive anew
  std::map<Text, Track> next;
  std::vector<Text> nextOrder;
  size_t entering = 0, persisting = 0;
  substituted.clear();
  for (size_t i = 0; i < boxes.size(); ++i) {
    auto &b = boxes[i];
    if (isBreak(b))
      continue;
    auto &spec = preset->kind(b.segment.kind);
    auto old = tracks.find(b.segment.id);
    bool exists = alive(b.segment.id);
    if (old != tracks.end() && !gone(old->second, now) &&
        isLeaving(old->second))
      again.insert(b.segment.id);
    auto group = enterGroups.find(b.segment.id);
    bool grouped = group != enterGroups.end();
    // C2: a staying box whose text changed takes its kind's `changed` hook.
    const Hook &base = exists ? spec.persist : spec.enter;
    bool changedText = exists && old->second.phase != Phase::Exit &&
                       old->second.box.segment.text != b.segment.text;
    const Hook &hook =
        exists && changedText && base.changed ? *base.changed : base;
    double startX = b.x, startY = b.y;
    // Upstream's hook `delta`: old − new, the anchor's for a new box.
    std::pair<double, double> delta{0, 0};
    auto origin = exists || grouped ? enters.end() : enters.find(b.segment.id);
    bool placed = origin != enters.end();
    if (placed) {
      startX = origin->second.first;
      startY = origin->second.second;
    } else if (!exists && !grouped) {
      if (auto anchor = nearestAnchor(i, ids, persistent, true)) {
        auto [dx, dy] = moved(*anchor);
        if (hook.flipX)
          startX -= dx - widened;
        if (hook.flipY)
          startY -= dy;
        delta = {-(dx - widened), -dy};
      }
    } else if (exists) {
      auto [dx, dy] = moved(b.segment.id);
      delta = {-dx, -dy};
    }
    Track t;
    if (exists) {
      t = old->second;
    } else {
      std::array<Axis, kChannels> channel;
      for (size_t c = 0; c < kChannels; ++c)
        channel[c] = Axis(rest(static_cast<Channel>(c)));
      t = Track{b,   Axis(startX), Axis(startY), channel, Phase::Enter, 0,
                0, spec.slot,   spec.feather};
    }
    // Upstream measures a box by its top edge, so a slot's padding is part of
    // the FLIP move when a box turns into a slot or out of one.
    double slotShift = exists ? (t.slot ? options.slotTop : 0) -
                                    (spec.slot ? options.slotTop : 0)
                              : 0;
    t.slot = spec.slot;
    t.feather = spec.feather;
    t.slotInset = spec.slotInset;
    // The digit it showed, for a wheel that turns from it.
    Text was = exists && t.phase != Phase::Exit ? t.box.segment.text : Text();
    if (grouped) {
      settle(t, pose);
      t.centred = false;
      // Grows from 0.8 about the run's centre while it fades in; no slide.
      auto x = t.x.sample(now), y = t.y.sample(now);
      auto &opacity = t.channel[at(Channel::Opacity)];
      double o = exists ? opacity.sample(now).value : 0;
      t.x.animate(x.value, b.x, now, d, ease);
      t.y.animate(y.value, b.y, now, d, ease);
      opacity.animate(o >= 1 ? 0 : o, 1, now, d * kEnterFade, linear);
      t.channel[at(Channel::Scale)].animate(kGroupScale, 1, now, d, ease);
      t.originX = group->second.x;
      t.originY = group->second.y;
      t.phase = Phase::Enter;
    } else {
      bool atRest = true;
      for (size_t c = 0; c < kChannels; ++c)
        atRest =
            atRest && t.channel[c].target() == rest(static_cast<Channel>(c));
      bool unchanged = exists && t.phase != Phase::Exit &&
                       t.box.segment.text == b.segment.text &&
                       t.box.segment.kind == b.segment.kind &&
                       // Where it is heading, not its last box: a split letter
                       // starts away from a layout place that did not change.
                       t.x.target() == b.x && t.y.target() == b.y && atRest;
      // A hook that returns nothing when its box didn't move (squash):
      // the box is left as it is, its effects running on.
      bool still = false;
      if (!unchanged && exists && hook.stillNone) {
        Where w = whereOf(t);
        still = std::abs(delta.first + w.tx) < 1e-9 && std::abs(delta.second + w.ty) < 1e-9;
      }
      if (!unchanged && !still) {
        Where where = whereOf(t);
        if (hook.keepsEffects && hook.effects.empty())
          std::erase_if(t.effects, [&](const Running &r) { return r.chained && now < r.start + r.delay - kTimeEpsilon; });
        else if (hook.effects.empty())
          settle(t, pose);
        else {
          // animateFrom: only the animations this motion overlaps (a CSS
          // property in common) are cancelled; the rest run on.
          uint32_t props = 0;
          for (auto &e : hook.effects)
            props |= propsOf(e);
          bool plain = hook.keepsEffects ||
                       std::all_of(hook.effects.begin(), hook.effects.end(),
                                   [](const Effect &e) { return e.plain || e.chained; });
          if (plain) {
            // reveal: nothing is cancelled now; what was chained and hasn't
            // begun never will (its morph was aborted).
            std::erase_if(t.effects, [&](const Running &r) { return r.chained && now < r.start + r.delay - kTimeEpsilon; });
          } else {
            std::erase_if(t.effects, [&](const Running &r) { return (r.props & props) != 0; });
            uint32_t touched = touchedBy(hook);
            for (size_t c = 0; c < kChannels; ++c)
              if (touched & (1u << c))
                t.channel[c] = Axis(rest(static_cast<Channel>(c)));
          }
        }
        auto x = t.x.sample(now), y = t.y.sample(now);
        size_t step = preset->staggerByLine ? newLine[b.segment.id]
                                            : (exists ? 0 : entering);
        double flipWait =
            hook.flipStagger ? staggerDelay(step, arriving) : 0;
        // A hook whose effects carry the layout move (no flip) lands in place.
        bool jumpX = !hook.effects.empty() && !hook.flipX,
             jumpY = !hook.effects.empty() && !hook.flipY;
        // A persisting box starts where it is: the FLIP move is its own.
        t.x.animate((exists || hook.flipX || placed) && !jumpX ? x.value : b.x,
                    b.x, now, d * hook.flipDuration,
                    hook.flipCurve ? hook.flipCurve : ease, flipWait);
        t.y.animate((exists || hook.flipY || placed) && !jumpY
                        ? y.value - slotShift
                        : b.y,
                    b.y, now, d * hook.flipDuration,
                    hook.flipCurve ? hook.flipCurve : ease, flipWait);
        t.box = b;
        play(t, hook, step, arriving, !exists);
        begin(t, hook, step, arriving, delta,
              exists ? Phase::Persist : Phase::Enter, exists ? &where : nullptr,
              exists ? persisting : entering);
        // C6: its old text until its first effect ends (the half-turn).
        t.subs.clear();
        t.sched.clear();
        t.glyph0 = 0;
        Text hookWas = splitFrom.count(b.segment.id) ? Text() : was;
        if (exists && hook.showsWas && !hookWas.empty() && hookWas != b.segment.text &&
            !t.effects.empty()) {
          t.subs = {hookWas};
          t.glyph0 = 1;
          // The swap runs in the chain's `then`: as its next turn starts.
          auto &last = t.effects.back();
          t.sched = {{hook.effects.back().chained ? last.start + last.delay
                                                  : t.effects[t.effects.size() - hook.effects.size()].end(),
                      0}};
        }
        if (hook.glyphs)
          program(t, b.segment.id, hook, exists ? Phase::Persist : Phase::Enter,
                  exists ? hookWas : Text(u" "), exists ? persisting : entering,
                  arriving, delta);

        if (exists)
          ++persisting;
        t.phase = exists ? Phase::Persist : Phase::Enter;
        // A wheel turns from the digit it was, or from 0 as it arrives, to its
        // own; any turn still running is cut (upstream cancels it), and a box
        // that only moves just slides.
        auto &roll = t.channel[at(Channel::Roll)];
        roll = Axis(0);
        t.rollSteps = 0;
        if (spec.wheel && b.segment.text.size() == 1 && b.segment.text[0] >= u'0' &&
            b.segment.text[0] <= u'9') {
          int to = b.segment.text[0] - u'0';
          bool turns = !exists ? spec.wheelOnEnter
                               : (was.size() == 1 && was[0] >= u'0' && was[0] <= u'9' && was != b.segment.text);
          if (turns) {
            int from = exists ? was[0] - u'0' : 0;
            t.rollFrom = from;
            if (spec.wheelByDigit) {
              t.rollDir = to >= from ? 1 : -1;
              t.rollSteps = std::abs(to - from);
            } else {
              bool forward = b.segment.kind == u"wheel-up";
              t.rollDir = forward ? 1 : -1;
              t.rollSteps = forward ? (to - from + 10) % 10 : (from - to + 10) % 10;
            }
            // Its font's cap height is the renderer's: cents are smaller.
            t.rollSpacing = spec.wheelByDigit ? -spec.wheelSpacing : spec.wheelSpacing;
            if (t.rollSteps)
              roll.animate(0, t.rollSteps, now, d, ease);
          }
        }
      }
      if (!exists)
        ++entering;
      // Upstream skips a still box only when its rendered string is the new
      // one; a box split from a word or reopened run has none, so its hook
      // runs (and counts) even though nothing moves.
      else if ((unchanged && splitFrom.count(b.segment.id)) || still)
        ++persisting;
    }
    t.box = b;
    next.emplace(b.segment.id, std::move(t));
    nextOrder.push_back(b.segment.id);
  }
  auto anchors = exitAnchors(inFlow, leaving, newIds);
  // Leaving boxes are staggered in their old order.
  std::map<Text, size_t> exitIndex;
  for (auto &id : inFlow)
    if (leaving.count(id) && !breaks.count(id) && !exitGroups.count(id))
      exitIndex.emplace(id, exitIndex.size());
  for (auto &id : order) {
    if (next.count(id) && !again.count(id))
      continue;
    auto t = tracks.at(id);
    if (gone(t, now))
      continue;
    Text key = id;
    if (again.count(id)) {
      // Its ID arrives anew: it carries on leaving under one of its own.
      key = id + Text{u'\0', u'x'} + decimalText(reborn++);
      t.box.segment.id = key;
    }
    if (t.phase != Phase::Exit) {
      auto x = t.x.sample(now), y = t.y.sample(now);
      // Placed on its own as it leaves, it no longer rides the root's width.
      x.value += offsetNow;
      // Upstream places a leaving box from its rect, unless that differs from
      // its layout size by half a pixel: a slot padded for its ink does, and
      // goes from its offsets instead, which are whole pixels.
      double snapX = 0, snapY = 0;
      // Off (wholePixelExits): from its layout rect, where the text drew it.
      bool snap = options.wholePixelExits;
      if (snap && t.slot && options.slotTop + options.slotBottom >= .5) {
        double top = t.box.y - options.slotTop;
        snapX = std::round(t.box.x) - t.box.x;
        snapY = std::round(top) - top;
        x.value += snapX;
        y.value += snapY;
      } else if (snap && !options.restPose && (listed(t) || t.base != std::array<double, 4>{1, 0, 0, 1})) {
        // The same rule for a box a transform list scales or shears (squash, smoke): its rect
        // differs from its layout size by half a pixel or more, so it leaves from whole pixels.
        double ox, oy;
        auto m = transformOf(t, now, ox, oy);
        double w = t.box.width, h = t.box.height;
        double rw = std::abs(m.a) * w + std::abs(m.c) * h, rh = std::abs(m.b) * w + std::abs(m.d) * h;
        if (std::abs(rw - w) >= .5 || std::abs(rh - h) >= .5) {
          // Whole CSS pixels: device units per CSS px (Android px).
          double k = options.cssPx;
          snapX = std::round(t.box.x / k) * k - t.box.x;
          snapY = std::round(t.box.y / k) * k - t.box.y;
          x.value += snapX;
          y.value += snapY;
        }
      }
      if (auto group = exitGroups.find(id); group != exitGroups.end()) {
        settle(t, pose);
        t.centred = false;
        // Recedes to 0.8 about the run's centre and fades where it is.
        auto &opacity = t.channel[at(Channel::Opacity)];
        auto &scale = t.channel[at(Channel::Scale)];
        t.x = Axis(x.value);
        t.y = Axis(y.value);
        opacity.animate(opacity.sample(now).value, 0, now, d * kExitFade,
                        linear);
        scale.animate(scale.sample(now).value, kGroupScale, now, d, ease);
        t.originX = group->second.x;
        t.originY = group->second.y;
      } else {
        auto &hook = preset->kind(t.box.segment.kind).exit;
        bool fx = !hook.effects.empty();
        // C5: the rest of its transform stays on (readDetached), about its
        // centre; its translation goes into its place below.
        if (!options.restPose && (listed(t) || t.base != std::array<double, 4>{1, 0, 0, 1})) {
          double ox, oy;
          auto m = transformOf(t, now, ox, oy);
          t.base = {m.a, m.b, m.c, m.d};
        }
        // C5: a leaving box that turns starts its turn from the pose on
        // screen (animateFrom's where), its translation already in its place.
        std::optional<Where> turning;
        if (fx && !options.restPose && (touchedBy(hook) & (bit(Channel::RotateX) | bit(Channel::RotateY)))) {
          turning = whereOf(t);
          turning->tx = turning->ty = 0;
        }
        // Goldens: happy-dom places a leaving box at its layout rect.
        if (options.restPose && !fx) {
          x.value = t.box.x + offsetNow + snapX;
          y.value = t.box.y + snapY;
        }
        if (fx) {
          // Placed where it is on screen, its translation taken into the
          // place (upstream's detached exit); its effects start over.
          // A leaving box keeps the rest of its transform too.
          settle(t, pose | (t.unscaled ? bit(Channel::Scale) : 0));
          if (options.restPose) {
            x.value = t.box.x + offsetNow + snapX;
            y.value = t.box.y + snapY;
          } else {
            x.value += t.channel[at(Channel::X)].sample(now).value;
            y.value += t.channel[at(Channel::Y)].sample(now).value;
          }
          t.channel[at(Channel::X)] = Axis(0);
          t.channel[at(Channel::Y)] = Axis(0);
        } else if (!t.slot) {
          // Its translation goes into its place too (readDetached: left/top
          // from its rect, the transform left without it), so what its hook
          // does to X and Y is from there (blur's rise away from where it got
          // to). A slot's offset is its mover's, inside the clip: it stays.
          if (!options.restPose) {
            x.value += t.channel[at(Channel::X)].sample(now).value;
            y.value += t.channel[at(Channel::Y)].sample(now).value;
          }
          t.channel[at(Channel::X)] = Axis(0);
          t.channel[at(Channel::Y)] = Axis(0);
        }
        // From where it is on screen (upstream's detached box: left/top from
        // its rect, translation included), carried by its anchor's move.
        double toX = x.value, toY = y.value;
        std::pair<double, double> delta{0, 0};
        if (auto a = anchors.find(id); a != anchors.end() && a->second) {
          auto [dx, dy] = moved(*a->second);
          if (hook.flipX)
            toX += dx;
          if (hook.flipY)
            toY += dy;
          delta = {dx, dy};
        }
        if (auto destination = exits.find(id); destination != exits.end()) {
          toX = destination->second.first;
          toY = destination->second.second;
        }
        Curve flip = hook.flipCurve ? hook.flipCurve : ease;
        auto index = preset->staggerByLine
                         ? (oldLine.count(id) ? oldLine.at(id) : 0)
                         : (exitIndex.count(id) ? exitIndex.at(id) : 0);
        double flipWait = hook.flipStagger ? staggerDelay(index, departing) : 0;
        if (fx && !hook.flipX)
          t.x = Axis(x.value);
        else
          t.x.animate(x.value, toX, now, d * hook.flipDuration, flip, flipWait);
        if (fx && !hook.flipY)
          t.y = Axis(y.value);
        else
          t.y.animate(y.value, toY, now, d * hook.flipDuration, flip, flipWait);
        play(t, hook, index, departing, false);
        begin(t, hook, index, departing, delta, Phase::Exit, turning ? &*turning : nullptr);
        // A glyph program cut short leaves its last glyph up (upstream's
        // writes stop; nothing restores a leaving box's text): it leaves so.
        int shown = t.glyph0;
        for (auto &[when, k] : t.sched)
          if (when <= now + kFrameEpsilon)
            shown = k;
        Text stale = shown > 0 && size_t(shown) <= t.subs.size() ? t.subs[size_t(shown) - 1] : Text();
        t.subs.clear();
        t.sched.clear();
        t.glyph0 = 0;
        if (!stale.empty()) {
          t.subs = {stale};
          t.glyph0 = 1;
        }
        if (hook.glyphs)
          program(t, key, hook, Phase::Exit, Text(), index, departing, delta, stale);
        if (fx) {
          // It lasts as long as its effects and the rest of its motion.
          t.waits = (hook.flipX ? kWaitX : 0) | (hook.flipY ? kWaitY : 0);
          for (auto &tw : hook.tweens)
            t.waits |= bit(tw.channel);
        } else {
          // What the hook's removal waits on besides its fade (Hook::waits).
          t.waits = 0;
          for (auto c : hook.waits)
            t.waits |= bit(c);
        }
        t.lingers = hook.lingers;
        // A leaving wheel stops turning: its own leave takes the glyph.
        t.channel[at(Channel::Roll)] = Axis(0);
        t.rollSteps = 0;
      }
      t.phase = Phase::Exit;
    }
    next.emplace(key, std::move(t));
    nextOrder.push_back(key);
  }
  tracks = std::move(next);
  // C6 scramble's writes, every frame from the next, each box in upstream's
  // callback order (arriving boxes, then leaving ones).
  {
    std::vector<double> last(scrambles.size(), -std::numeric_limits<double>::infinity());
    std::vector<bool> done(scrambles.size(), false);
    size_t left = scrambles.size();
    for (double f = frameAfter(now); left; f += options.frameMs) {
      for (size_t i = 0; i < scrambles.size(); ++i) {
        if (done[i])
          continue;
        auto &j = scrambles[i];
        auto &t = tracks.at(j.key);
        double at = f - now;
        if (at >= j.until - kFrameEpsilon) {
          done[i] = true;
          --left;
          if (j.enter)
            t.sched.push_back({f, 0});
          continue;
        }
        if (at >= j.from - kFrameEpsilon && f - last[i] >= j.g->rate - kFrameEpsilon) {
          last[i] = f;
          Text r = j.text;
          for (auto &c : r) {
            if (jsSpace(c))
              continue;
            pendingDraws.push_back({f, rng});
            double v = mulberry(rng);
            c = j.g->set[std::min(j.g->set.size() - 1, size_t(std::floor(v * double(j.g->set.size()))))];
          }
          t.subs.push_back(r);
          t.sched.push_back({f, int(t.subs.size())});
        }
      }
    }
  }
  for (auto &[id, t] : tracks)
    if (!t.subs.empty())
      substituted[id] = t.subs;
  order = std::move(nextOrder);
  layout = ids;
  breaks = newBreaks;
}

std::vector<Frame> Transition::sample(double now) const {
  finite(now, "time");
  std::vector<Frame> frames;
  // C6: the glyph shown at `now`.
  auto glyphAt = [](const Track &t, double at) {
    int g = t.glyph0;
    for (auto &[when, k] : t.sched)
      if (when <= at + kFrameEpsilon)
        g = k;
    return g;
  };
  // A right-to-left paragraph rides the root's width (see update).
  double offset = rtl ? width.sample(now).value - widthTarget : 0;
  bool others = moving(now);
  for (auto &id : order) {
    auto &t = tracks.at(id);
    if (gone(t, now) && !(t.lingers && others))
      continue;
    Box b = t.box;
    b.x = t.x.sample(now).value + (t.phase == Phase::Exit ? 0 : offset);
    b.y = t.y.sample(now).value;
    auto v = [&](Channel c) { return value(t, c, now); };
    // A transform's scale doesn't scale its translation: the frame's offset
    // is inside the scale, so it is divided out.
    double sk = t.unscaled ? v(Channel::Scale) : 1;
    double unscale = t.unscaled && std::abs(sk) > 1e-9 ? 1 / sk : 1;
    // An effect's scale is about the box's own centre (transform-origin).
    double ox = t.centred ? b.x + b.width / 2 : t.originX,
           oy = t.centred ? b.y + b.height / 2 : t.originY;
    frames.push_back({b, std::clamp(v(Channel::Opacity), 0., 1.), t.phase,
                      v(Channel::Scale), ox, oy, v(Channel::X) * unscale,
                      v(Channel::Y) * unscale, v(Channel::Rotate),
                      std::max(0., v(Channel::Blur)),
                      std::clamp(v(Channel::ClipTop), 0., 1.),
                      std::clamp(v(Channel::ClipBottom), 0., 1.), t.slot,
                      t.feather, std::clamp(v(Channel::Tint), 0., 1.),
                      t.rollSteps ? std::clamp(v(Channel::Roll), 0., double(t.rollSteps)) : 0.,
                      t.rollFrom, t.rollDir, t.rollSteps, t.slotInset,
                      t.rollSpacing, std::clamp(v(Channel::Caret), 0., 1.),
                      v(Channel::RotateX), v(Channel::RotateY), t.perspective,
                      b.x + t.turnXEase.sample(now).value * b.width,
                      b.y + t.turnYEase.sample(now).value * b.height, t.turnZ,
                      std::clamp(v(Channel::ClipSides), 0., 1.),
                      glyphAt(t, now), t.backfaceHidden ? 1 : 0});
    // C5: the linear part of a transform list (or a leaving box's leftover).
    if (listed(t) || t.base != std::array<double, 4>{1, 0, 0, 1}) {
      double mx, my;
      auto m = transformOf(t, now, mx, my);
      auto &f = frames.back();
      f.ma = m.a;
      f.mb = m.b;
      f.mc = m.c;
      f.md = m.d;
      f.mOriginX = b.x + mx * b.width;
      f.mOriginY = b.y + my * b.height;
    }
    // C8: only boxes with effects ever have a shadow.
    if (!t.effects.empty()) {
      auto &f = frames.back();
      f.glowAlpha = std::clamp(v(Channel::GlowAlpha), 0., 1.);
      f.glow = std::max(0., v(Channel::Glow));
      f.split = v(Channel::Split);
    }
  }
  return frames;
}

bool Transition::active(double now) const {
  finite(now, "time");
  // A lingering exit only waits on the rest: it ends with them.
  return moving(now);
}

std::pair<double, double> Transition::rootOffset(double now) const {
  double x = 0, y = 0;
  for (auto &e : rootEffects) {
    x = e.apply(Channel::X, x, now);
    y = e.apply(Channel::Y, y, now);
  }
  return {x, y};
}

bool Transition::moving(double now) const {
  if (now < holdUntil - kTimeEpsilon)
    return true;
  for (auto &e : rootEffects)
    if (now < e.end() - kTimeEpsilon)
      return true;
  if (rtl && !width.sample(now).settled)
    return true;
  for (auto &[id, t] : tracks) {
    if (t.phase == Phase::Exit) {
      if (t.lingers) {
        for (auto &c : t.channel)
          if (!c.sample(now).settled)
            return true;
        continue;
      }
      if (!gone(t, now))
        return true;
      continue;
    }
    for (auto &e : t.effects)
      if (now < e.end() - kTimeEpsilon)
        return true;
    // C6: glyphs still to come.
    if (!t.sched.empty() && now < t.sched.back().first - kFrameEpsilon)
      return true;
    if (!t.x.sample(now).settled || !t.y.sample(now).settled)
      return true;
    for (auto &c : t.channel)
      if (!c.sample(now).settled)
        return true;
  }
  return false;
}
} // namespace torph
