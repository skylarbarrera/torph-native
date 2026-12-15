// Match JavaScript arithmetic: no fused multiply-add, so the bezier search decides as torph does.
// In the source rather than as -ffp-contract=off, so every build of this file gets it (SwiftPM
// refuses unsafe flags from a remote package). GCC builds pass the flag (CMakeLists.txt).
#if defined(__clang__)
#pragma clang fp contract(off)
#endif
#include "Marks.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>

namespace torph {
namespace {
// The zero of every decimal-digit run in Unicode 15 (each zero's next nine are
// its digits).
constexpr uint32_t kZeros[] = {
    0x0030,  0x0660,  0x06F0,  0x07C0,  0x0966,  0x09E6,  0x0A66,  0x0AE6,  0x0B66,  0x0BE6,
    0x0C66,  0x0CE6,  0x0D66,  0x0DE6,  0x0E50,  0x0ED0,  0x0F20,  0x1040,  0x1090,  0x17E0,
    0x1810,  0x1946,  0x19D0,  0x1A80,  0x1A90,  0x1B50,  0x1BB0,  0x1C40,  0x1C50,  0xA620,
    0xA8D0,  0xA900,  0xA9D0,  0xA9F0,  0xAA50,  0xABF0,  0xFF10,  0x104A0, 0x10D30, 0x11066,
    0x110F0, 0x11136, 0x111D0, 0x112F0, 0x11450, 0x114D0, 0x11650, 0x116C0, 0x11730, 0x118E0,
    0x11950, 0x11C50, 0x11D50, 0x11DA0, 0x11F50, 0x16A60, 0x16AC0, 0x16B50, 0x1D7CE, 0x1D7D8,
    0x1D7E2, 0x1D7EC, 0x1D7F6, 0x1E140, 0x1E2F0, 0x1E4F0, 0x1E950, 0x1FBF0,
};

// Unicode Sc (currency symbols).
bool currency(uint32_t c) {
  return c == 0x24 || (c >= 0xA2 && c <= 0xA5) || c == 0x58F || c == 0x60B || c == 0x7FE || c == 0x7FF ||
         c == 0x9F2 || c == 0x9F3 || c == 0x9FB || c == 0xAF1 || c == 0xBF9 || c == 0xE3F || c == 0x17DB ||
         (c >= 0x20A0 && c <= 0x20C0) || c == 0xA838 || c == 0xFDFC || c == 0xFE69 || c == 0xFF04 ||
         c == 0xFFE0 || c == 0xFFE1 || c == 0xFFE5 || c == 0xFFE6 || c == 0x11FDD || c == 0x11FDE ||
         c == 0x11FDF || c == 0x11FE0 || c == 0x1E2FF || c == 0x1ECB0;
}
bool sign(uint32_t c) { return c == u'+' || c == u'-' || c == 0x2212 || c == u'('; }
bool space(uint32_t c) { return c == u' ' || c == 0xA0 || c == 0x202F; }
bool suffixChar(uint32_t c) { return c == u'%' || c == u')' || currency(c); }

// The text as code points, each with its UTF-16 offset.
struct Points {
  std::vector<uint32_t> cp;
  std::vector<uint32_t> at; // size cp.size() + 1: the last is the length
};
Points decode(const Text &t) {
  Points p;
  for (size_t i = 0; i < t.size();) {
    uint32_t c = t[i];
    size_t n = 1;
    if (c >= 0xD800 && c <= 0xDBFF && i + 1 < t.size() && t[i + 1] >= 0xDC00 && t[i + 1] <= 0xDFFF) {
      c = 0x10000 + ((c - 0xD800) << 10) + (t[i + 1] - 0xDC00);
      n = 2;
    }
    p.cp.push_back(c);
    p.at.push_back(static_cast<uint32_t>(i));
    i += n;
  }
  p.at.push_back(static_cast<uint32_t>(t.size()));
  return p;
}

// Whether `sym` (UTF-16) starts at code point `i`; its length in code points.
size_t symbolAt(const Text &t, const Points &p, size_t i, const Text &sym) {
  if (sym.empty() || i >= p.cp.size())
    return 0;
  uint32_t from = p.at[i];
  if (t.compare(from, sym.size(), sym) != 0)
    return 0;
  size_t j = i;
  while (j < p.cp.size() && p.at[j] < from + sym.size())
    ++j;
  return p.at[j] == from + sym.size() ? j - i : 0;
}
} // namespace

bool currencySymbol(uint32_t c) { return currency(c); }

bool decimalDigit(uint32_t c) {
  for (uint32_t z : kZeros)
    if (c >= z && c <= z + 9)
      return true;
  return false;
}

std::vector<Mark> figureMarks(const Text &t, const NumberSymbols &symbols) {
  std::vector<Mark> out;
  auto p = decode(t);
  size_t n = p.cp.size();
  size_t claimed = 0; // code points before this belong to an earlier figure
  auto mark = [&](size_t a, size_t b, const char *part) {
    if (b > a)
      out.push_back({p.at[a], p.at[b], std::string("figure.") + part});
  };
  for (size_t i = 0; i < n;) {
    if (!decimalDigit(p.cp[i])) {
      ++i;
      continue;
    }
    // The core: digits, separators between digits, one decimal separator.
    size_t core = i, j = i, point = n;
    std::vector<std::pair<size_t, size_t>> groups;
    while (j < n) {
      if (decimalDigit(p.cp[j])) {
        ++j;
        continue;
      }
      if (point == n) {
        if (size_t k = symbolAt(t, p, j, symbols.decimal); k && j + k < n && decimalDigit(p.cp[j + k])) {
          point = j;
          j += k;
          continue;
        }
        if (size_t k = symbolAt(t, p, j, symbols.group); k && j + k < n && decimalDigit(p.cp[j + k])) {
          groups.push_back({j, j + k});
          j += k;
          continue;
        }
      }
      break;
    }
    size_t end = j;
    // The prefix: signs and currency right before, not claimed by the figure
    // before; one space may sit between a currency sign and the digits.
    size_t pre = core;
    if (pre >= claimed + 2 && space(p.cp[pre - 1]) && currency(p.cp[pre - 2]))
      pre -= 1;
    while (pre > claimed && (currency(p.cp[pre - 1]) || sign(p.cp[pre - 1])))
      --pre;
    if (pre < core && space(p.cp[pre]))
      ++pre; // a space with no currency sign before it isn't the figure's
    // The suffix: one optional space, then %, ) or currency signs.
    size_t suf = end;
    if (suf + 1 < n && space(p.cp[suf]) && suffixChar(p.cp[suf + 1]))
      ++suf;
    size_t sufEnd = suf;
    while (sufEnd < n && suffixChar(p.cp[sufEnd]))
      ++sufEnd;
    if (sufEnd == suf)
      sufEnd = suf = end;
    mark(pre, core, "prefix");
    mark(core, point == n ? end : point, "whole");
    for (auto &[a, b] : groups)
      mark(a, b, "group");
    if (point != n) {
      size_t k = symbolAt(t, p, point, symbols.decimal);
      mark(point, point + k, "point");
      mark(point + k, end, "fraction");
    }
    mark(end, sufEnd, "suffix");
    claimed = sufEnd;
    i = sufEnd;
  }
  return out;
}

std::vector<Mark> marksOf(const std::vector<std::string> &markers, const Text &t, const NumberSymbols &symbols) {
  std::vector<Mark> out;
  for (auto &id : markers)
    if (id == "figure") {
      auto m = figureMarks(t, symbols);
      out.insert(out.end(), m.begin(), m.end());
    }
  return out;
}

StyleFields StyleFields::over(const StyleFields &base) const {
  StyleFields r = base;
  if (fontFamily)
    r.fontFamily = fontFamily;
  if (fontSize)
    r.fontSize = fontSize;
  if (fontWeight)
    r.fontWeight = fontWeight;
  if (letterSpacing)
    r.letterSpacing = letterSpacing;
  if (color)
    r.color = color;
  return r;
}
bool StyleFields::sameMetrics(const StyleFields &o) const {
  return fontFamily == o.fontFamily && fontSize == o.fontSize && fontWeight == o.fontWeight &&
         letterSpacing == o.letterSpacing;
}
bool StyleFields::sameColor(const StyleFields &o) const { return color == o.color; }
bool StyleFields::operator==(const StyleFields &o) const { return sameMetrics(o) && sameColor(o); }

std::vector<StyledRun> resolveRuns(const Text &t, const std::vector<Mark> &marks,
                                   const std::vector<MarkStyle> &styles) {
  const uint32_t len = static_cast<uint32_t>(t.size());
  auto low = [&](uint32_t i) { return i < len && t[i] >= 0xDC00 && t[i] <= 0xDFFF && i > 0 && t[i - 1] >= 0xD800 && t[i - 1] <= 0xDBFF; };
  // Clamp; a boundary inside a surrogate pair moves outward.
  struct Span {
    uint32_t a, b;
    const StyleFields *style;
  };
  std::vector<Span> spans;
  for (auto &m : marks) {
    const StyleFields *style = nullptr;
    for (auto &s : styles)
      if (s.name == m.name)
        style = &s.style;
    if (!style)
      continue;
    uint32_t a = std::min(m.start, len), b = std::min(m.end, len);
    if (low(a))
      --a;
    if (low(b))
      ++b;
    if (b > a)
      spans.push_back({a, b, style});
  }
  std::vector<uint32_t> cuts{0, len};
  for (auto &s : spans) {
    cuts.push_back(s.a);
    cuts.push_back(s.b);
  }
  std::sort(cuts.begin(), cuts.end());
  cuts.erase(std::unique(cuts.begin(), cuts.end()), cuts.end());
  std::vector<StyledRun> runs;
  for (size_t i = 0; i + 1 < cuts.size(); ++i) {
    uint32_t a = cuts[i], b = cuts[i + 1];
    if (b <= a)
      continue;
    StyleFields f;
    for (auto &s : spans)
      if (s.a <= a && b <= s.b)
        f = s.style->over(f);
    if (!runs.empty() && runs.back().style == f)
      runs.back().end = b;
    else
      runs.push_back({a, b, f});
  }
  if (runs.empty())
    runs.push_back({0, len, {}});
  return runs;
}

namespace {
std::string num(std::optional<double> v) {
  if (!v)
    return "-";
  char b[32];
  std::snprintf(b, sizeof b, "%.6g", *v);
  return b;
}
} // namespace

std::string metricKey(const std::vector<StyledRun> &runs) {
  std::string k;
  const StyledRun *open = nullptr;
  uint32_t start = 0;
  auto flush = [&](uint32_t end) {
    if (!open)
      return;
    auto &f = open->style;
    k += std::to_string(start) + "-" + std::to_string(end) + ":" + f.fontFamily.value_or("-") + "/" + num(f.fontSize) +
         "/" + num(f.fontWeight) + "/" + num(f.letterSpacing) + ";";
  };
  for (auto &r : runs) {
    if (open && open->style.sameMetrics(r.style))
      continue;
    flush(r.start);
    open = &r;
    start = r.start;
  }
  if (!runs.empty())
    flush(runs.back().end);
  return k;
}

std::string paintKey(const std::vector<StyledRun> &runs) {
  std::string k;
  const StyledRun *open = nullptr;
  uint32_t start = 0;
  auto flush = [&](uint32_t end) {
    if (!open)
      return;
    k += std::to_string(start) + "-" + std::to_string(end) + ":" +
         (open->style.color ? std::to_string(*open->style.color) : std::string("-")) + ";";
  };
  for (auto &r : runs) {
    if (open && open->style.sameColor(r.style))
      continue;
    flush(r.start);
    open = &r;
    start = r.start;
  }
  if (!runs.empty())
    flush(runs.back().end);
  return k;
}

std::vector<uint32_t> pointNudges(const Text &t, const std::vector<Mark> &marks, const std::vector<StyledRun> &runs,
                                  const StyleFields &base) {
  auto at = [&](uint32_t i) {
    for (auto &r : runs)
      if (r.start <= i && i < r.end)
        return r.style.over(base);
    return base;
  };
  std::vector<uint32_t> out;
  for (size_t m = 0; m < marks.size(); ++m) {
    if (marks[m].name != "figure.point" || marks[m].start == 0)
      continue;
    uint32_t point = marks[m].start;
    if (t[point - 1] != u'7')
      continue;
    // The whole digits of the same figure: the figure.whole ending at the point.
    const Mark *whole = nullptr;
    for (auto &w : marks)
      if (w.name == "figure.whole" && w.end == point)
        whole = &w;
    if (!whole)
      continue;
    auto digits = at(point - 1), dot = at(point);
    bool differs = digits.fontFamily != dot.fontFamily || digits.fontSize != dot.fontSize ||
                   digits.fontWeight != dot.fontWeight;
    if (differs && digits.fontSize.value_or(0) > 50)
      out.push_back(point);
  }
  return out;
}
} // namespace torph
