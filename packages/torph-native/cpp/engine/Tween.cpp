// Value tweens, ported from lochie/torph c4c2359 plugins/countup and
// lib/text-morph/index.ts play() (MIT).
// Match JavaScript arithmetic: no fused multiply-add, so the bezier search decides as torph does.
// In the source rather than as -ffp-contract=off, so every build of this file gets it (SwiftPM
// refuses unsafe flags from a remote package). GCC builds pass the flag (CMakeLists.txt).
#if defined(__clang__)
#pragma clang fp contract(off)
#endif
#include "Tween.hpp"
#include <cstdio>
#include <cstdlib>
#include <string>
#include <cmath>
#include <limits>

namespace torph {
namespace {
bool digit(char16_t c) { return c >= u'0' && c <= u'9'; }
struct Figure {
  Text before, after;
  double n;
  size_t decimals;
  bool grouped;
};
// countup figure(): /^(\D*)(\d(?:.*\d)?)(\D*)$/u, then the core must be digits,
// "." and "," only, and Number() of it without the commas finite.
std::optional<Figure> figure(const Text &text) {
  size_t first = Text::npos, last = Text::npos;
  for (size_t i = 0; i < text.size(); ++i)
    if (digit(text[i])) {
      if (first == Text::npos)
        first = i;
      last = i;
    }
  if (first == Text::npos)
    return std::nullopt;
  Text core = text.substr(first, last - first + 1);
  std::string plain;
  size_t dots = 0, point = Text::npos;
  for (size_t i = 0; i < core.size(); ++i) {
    char16_t c = core[i];
    if (c == u',')
      continue;
    if (c == u'.') {
      ++dots;
      point = i;
    } else if (!digit(c))
      return std::nullopt; // also `.` not matching a line terminator
    plain += static_cast<char>(c);
  }
  if (dots > 1)
    return std::nullopt;
  // digits[.digits], starting and ending on a digit: what Number() reads.
  double n = std::strtod(plain.c_str(), nullptr);
  if (!std::isfinite(n))
    return std::nullopt;
  Figure f;
  f.before = text.substr(0, first);
  f.after = text.substr(last + 1);
  bool negative = false;
  for (auto c : f.before)
    negative = negative || c == u'-' || c == u'−' || c == u'(';
  f.n = negative ? -n : n;
  // core.split(".")[1].length: the characters after the point, commas included.
  f.decimals = point == Text::npos ? 0 : core.size() - point - 1;
  f.grouped = core.find(u',') != Text::npos;
  return f;
}
// The shortest decimal that reads back as `v` (JavaScript's Number to string),
// in fixed notation: digits from the first precision that round-trips
// (printf's correctly rounded %e), the exponent applied by hand.
std::string shortest(double v) {
  char buf[64];
  for (int p = 1; p <= 17; ++p) {
    std::snprintf(buf, sizeof buf, "%.*e", p - 1, v);
    if (std::strtod(buf, nullptr) == v)
      break;
  }
  std::string e(buf);
  auto at = e.find('e');
  int exp = std::stoi(e.substr(at + 1));
  std::string digits;
  for (size_t i = 0; i < at; ++i)
    if (e[i] >= '0' && e[i] <= '9')
      digits += e[i];
  // digits[0] is the units place at 10^exp.
  if (exp < 0)
    return "0." + std::string(size_t(-exp - 1), '0') + digits;
  if (size_t(exp) + 1 >= digits.size())
    return digits + std::string(size_t(exp) + 1 - digits.size(), '0');
  return digits.substr(0, size_t(exp) + 1) + "." + digits.substr(size_t(exp) + 1);
}
// Intl.NumberFormat("en", {minimum = maximum fraction digits, useGrouping}) of
// a non-negative number: its shortest decimal form, rounded half away from
// zero at `decimals` (ICU's halfExpand on that decimal), grouped by threes.
Text format(double v, size_t decimals, bool grouped) {
  std::string s = shortest(v);
  auto dot = s.find('.');
  std::string whole = dot == std::string::npos ? s : s.substr(0, dot);
  std::string frac = dot == std::string::npos ? "" : s.substr(dot + 1);
  bool up = frac.size() > decimals && frac[decimals] >= '5';
  frac.resize(decimals, '0');
  std::string digits = whole + frac;
  if (up) {
    size_t i = digits.size();
    while (i > 0) {
      --i;
      if (digits[i] == '9') {
        digits[i] = '0';
        if (i == 0)
          digits.insert(digits.begin(), '1');
      } else {
        ++digits[i];
        break;
      }
    }
  }
  whole = digits.substr(0, digits.size() - decimals);
  frac = digits.substr(digits.size() - decimals);
  if (whole.empty())
    whole = "0";
  std::string grouped3;
  for (size_t i = 0; i < whole.size(); ++i) {
    if (grouped && i > 0 && (whole.size() - i) % 3 == 0)
      grouped3 += ',';
    grouped3 += whole[i];
  }
  std::string out = grouped3 + (decimals ? "." + frac : "");
  return Text(out.begin(), out.end());
}
} // namespace

std::vector<TweenFrame> countupFrames(const Text &from, const Text &to,
                                      double time, int steps) {
  auto a = figure(from), b = figure(to);
  if (!a || !b || a->n == b->n || steps <= 0)
    return {};
  // b.before.replace(/[-−]/, ""): the first sign goes; the number carries it.
  Text before = b->before;
  for (size_t i = 0; i < before.size(); ++i)
    if (before[i] == u'-' || before[i] == u'−') {
      before.erase(i, 1);
      break;
    }
  std::vector<TweenFrame> frames;
  for (int i = 0; i < steps; ++i) {
    double t = double(i + 1) / steps;
    double n = a->n + (b->n - a->n) * (1 - std::pow(1 - t, 3));
    Text value = i == steps - 1
                     ? to
                     : (n < 0 ? Text(u"-") : Text()) + before +
                           format(std::abs(n), b->decimals, b->grouped) +
                           b->after;
    if (frames.empty() || frames.back().value != value)
      frames.push_back({value, time * i / steps});
  }
  return frames;
}

std::vector<TweenEvent> ValueTween::start(const Text &destination,
                                          std::vector<TweenFrame> steps,
                                          double now) {
  cancel();
  if (steps.empty())
    return {};
  frames = std::move(steps);
  startedAt = now;
  next = 0;
  live = true;
  // The reader hears where it's going first, then each step is scheduled.
  std::vector<TweenEvent> events{{TweenEvent::Announce, destination, 0}};
  for (auto &f : frames)
    events.push_back({TweenEvent::Schedule, f.value, f.at});
  return events;
}

std::optional<Text> ValueTween::due(double now) {
  if (!pending() || startedAt + frames[next].at > now)
    return std::nullopt;
  auto value = frames[next++].value;
  // Past its last step, the tween is the last step's morph.
  if (next == frames.size())
    live = false;
  return value;
}

double ValueTween::nextAt() const {
  return pending() ? startedAt + frames[next].at
                   : std::numeric_limits<double>::quiet_NaN();
}

bool ValueTween::cancel() {
  bool was = live;
  live = false;
  frames.clear();
  next = 0;
  return was;
}
} // namespace torph
