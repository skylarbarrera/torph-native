#pragma once
// Markers: plugins that name ranges of the text ("figure.fraction"), and the
// resolver that turns named ranges and each surface's styles for them into
// styled runs. Pure functions of the text and the locale's number symbols, so
// the session, a layout pass (the Fabric shadow node) and every renderer
// compute the same ranges.
#include "Engine.hpp"
#include <cstdint>
#include <optional>
#include <string>
#include <vector>

namespace torph {
// A named range, UTF-16 code units, half-open [start, end).
struct Mark {
  uint32_t start = 0, end = 0;
  std::string name;
};

// The locale's separators for numbers (one or more UTF-16 units each).
struct NumberSymbols {
  Text decimal = u".";
  Text group = u",";
};

// Whether a code point is a decimal digit (Unicode Nd).
bool decimalDigit(uint32_t codePoint);

// The figure marker: each figure in the text, by characters alone (no word
// segmentation). Per figure, in this order:
//   figure.prefix   signs and currency right before it (a space may sit
//                   between a currency sign and the digits)
//   figure.whole    the integer part, its grouping separators included
//   figure.group    each grouping separator (inside figure.whole)
//   figure.point    the decimal separator
//   figure.fraction the digits after it
//   figure.suffix   %, ) or a currency sign right after it (one space may
//                   sit before them)
// A separator joins digits only with digits on both sides; one decimal
// separator per figure. A sign attaches to the figure after it; a suffix
// character to the figure before it.
std::vector<Mark> figureMarks(const Text &, const NumberSymbols &);

// The marks of a marker list, in list order (unknown ids: none).
std::vector<Mark> marksOf(const std::vector<std::string> &markers, const Text &,
                          const NumberSymbols &);

// Style fields a mark may set; unset fields leave what is beneath.
struct StyleFields {
  std::optional<std::string> fontFamily;
  std::optional<double> fontSize, fontWeight, letterSpacing;
  std::optional<uint32_t> color; // ARGB
  // This over `base`: each field this sets wins.
  StyleFields over(const StyleFields &base) const;
  bool sameMetrics(const StyleFields &) const;
  bool sameColor(const StyleFields &) const;
  bool operator==(const StyleFields &) const;
};

struct MarkStyle {
  std::string name;
  StyleFields style;
};

// A run of text and the fields the marks set on it (over the surface's own base
// style), covering the text end to end with no gaps; adjacent runs differ.
struct StyledRun {
  uint32_t start = 0, end = 0;
  StyleFields style;
};

// Each character takes, field by field, every mark covering it in marks order,
// for the marks `styles` names. Ranges are clamped to the text and a boundary
// inside a surrogate pair moves outward; empty ranges are dropped.
std::vector<StyledRun> resolveRuns(const Text &, const std::vector<Mark> &,
                                   const std::vector<MarkStyle> &styles);

// What shapes the text (sizes, fonts, spacing; adjacent equal runs merged), and
// what only paints it (colours with their ranges). A change to the first is a
// new value; to the second, a repaint.
std::string metricKey(const std::vector<StyledRun> &);
std::string paintKey(const std::vector<StyledRun> &);

// counter's point nudge (a reference counting label): the index
// of a figure's point drawn 5pt left, when the character right before it is a
// 7, the point's resolved font differs from the whole digits' (family, size or
// weight) and the whole digits' size is over 50. `base` is the surface's own
// style beneath the runs.
std::vector<uint32_t> pointNudges(const Text &, const std::vector<Mark> &,
                                  const std::vector<StyledRun> &,
                                  const StyleFields &base);
} // namespace torph
