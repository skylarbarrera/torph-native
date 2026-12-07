// Markers, the run resolver and plugin composition (Marks.hpp, composeNamed).
#include "../Session.hpp"
#include <cassert>
#include <cstdio>
#include <map>
#include <string>
#include <vector>

using namespace torph;

namespace {
int failures = 0;
#define CHECK(cond)                                                                                                    \
  do {                                                                                                                 \
    if (!(cond)) {                                                                                                     \
      std::fprintf(stderr, "%s:%d: CHECK(%s)\n", __FILE__, __LINE__, #cond);                                           \
      ++failures;                                                                                                      \
    }                                                                                                                  \
  } while (0)

// The marks as "part [start,end)" in order (the "figure." prefix dropped).
std::vector<std::string> parts(const Text &t, NumberSymbols s = {}) {
  std::vector<std::string> out;
  for (auto &m : figureMarks(t, s))
    out.push_back(m.name.substr(7) + " " + std::to_string(m.start) + "," + std::to_string(m.end));
  return out;
}
using V = std::vector<std::string>;

void figures() {
  CHECK(parts(u"$1,234.56") == (V{"prefix 0,1", "whole 1,6", "group 2,3", "point 6,7", "fraction 7,9"}));
  NumberSymbols de{u",", u"."};
  CHECK(parts(u"1.234,56 €", de) ==
        (V{"whole 0,5", "group 1,2", "point 5,6", "fraction 6,8", "suffix 8,10"}));
  NumberSymbols fr{u",", u" "};
  CHECK(parts(u"1 234,56 €", fr) ==
        (V{"whole 0,5", "group 1,2", "point 5,6", "fraction 6,8", "suffix 8,10"}));
  CHECK(parts(u"-$0.19") == (V{"prefix 0,2", "whole 2,3", "point 3,4", "fraction 4,6"}));
  CHECK(parts(u"12.5%") == (V{"whole 0,2", "point 2,3", "fraction 3,4", "suffix 4,5"}));
  CHECK(parts(u"(1,204.42)") ==
        (V{"prefix 0,1", "whole 1,6", "group 2,3", "point 6,7", "fraction 7,9", "suffix 9,10"}));
  CHECK(parts(u"$12 and $3.40") ==
        (V{"prefix 0,1", "whole 1,3", "prefix 8,9", "whole 9,10", "point 10,11", "fraction 11,13"}));
  CHECK(parts(u"\U0001F44B $1,207.95") ==
        (V{"prefix 3,4", "whole 4,9", "group 5,6", "point 9,10", "fraction 10,12"}));
  CHECK(parts(u"12-34") == (V{"whole 0,2", "prefix 2,3", "whole 3,5"}));
  CHECK(parts(u"12%-34") == (V{"whole 0,2", "suffix 2,3", "prefix 3,4", "whole 4,6"}));
  NumberSymbols ar{u"٫", u"٬"};
  CHECK(parts(u"١٬٢٣٤٫٥٦", ar) ==
        (V{"whole 0,5", "group 1,2", "point 5,6", "fraction 6,8"}));
  // A digit outside the BMP (MATHEMATICAL BOLD DIGIT ONE, two UTF-16 units)
  // inside a figure.
  CHECK(parts(u"$\U0001D7CF\U0001D7D0.5") == (V{"prefix 0,1", "whole 1,5", "point 5,6", "fraction 6,7"}));
  CHECK(parts(u"no figures here").empty());
  CHECK(decimalDigit(0x1D7CE) && decimalDigit(0x0669) && !decimalDigit(u'a'));
}

void resolver() {
  NumberSymbols s;
  Text t = u"$1,234.56";
  auto marks = figureMarks(t, s);
  StyleFields whole;
  whole.fontWeight = 700;
  whole.color = 0xFF111111;
  StyleFields group;
  group.color = 0xFFFF0000;
  StyleFields cents;
  cents.fontSize = 44;
  auto runs = resolveRuns(t, marks, {{"figure.whole", whole}, {"figure.group", group}, {"figure.fraction", cents}});
  // [0,1) none, [1,2) whole, [2,3) whole+group colour, [3,6) whole, [6,7) none, [7,9) cents.
  CHECK(runs.size() == 6);
  CHECK(runs[2].start == 2 && runs[2].end == 3);
  CHECK(runs[2].style.fontWeight == 700.0); // the separator keeps the whole's weight
  CHECK(runs[2].style.color == 0xFFFF0000u); // and takes the group's colour
  CHECK(runs[5].start == 7 && runs[5].style.fontSize == 44.0);
  // Colour alone doesn't change the metric key; moving a colour changes the paint key.
  auto plain = resolveRuns(t, marks, {{"figure.whole", StyleFields{{}, {}, 700.0, {}, {}}}, {"figure.fraction", cents}});
  CHECK(metricKey(runs) == metricKey(plain));
  CHECK(paintKey(runs) != paintKey(plain));
  StyleFields red;
  red.color = 0xFFFF0000;
  auto a = resolveRuns(t, marks, {{"figure.fraction", red}});
  auto b = resolveRuns(t, marks, {{"figure.whole", red}});
  CHECK(metricKey(a) == metricKey(b));
  CHECK(paintKey(a) != paintKey(b));
  // Out of range and inside a surrogate pair: clamped, moved outward.
  Text e = u"\U0001F44B1";
  auto r = resolveRuns(e, {{1, 9, "x"}}, {{"x", cents}});
  CHECK(r.size() == 1 && r[0].start == 0 && r[0].end == 3 && r[0].style.fontSize == 44.0);
  // No marks: one plain run.
  auto none = resolveRuns(t, {}, {});
  CHECK(none.size() == 1 && none[0].end == t.size());
}

void nudges() {
  NumberSymbols s;
  Text t = u"$1,207.95";
  auto marks = figureMarks(t, s);
  StyleFields base;
  base.fontSize = 64;
  StyleFields cents;
  cents.fontSize = 44;
  auto runs = resolveRuns(t, marks, {{"figure.point", cents}, {"figure.fraction", cents}});
  CHECK(pointNudges(t, marks, runs, base) == std::vector<uint32_t>{6});
  // Not after a 7, not past 50pt, or the point styled as the digits: none.
  Text u = u"$1,204.95";
  auto um = figureMarks(u, s);
  CHECK(pointNudges(u, um, resolveRuns(u, um, {{"figure.point", cents}}), base).empty());
  StyleFields small;
  small.fontSize = 40;
  CHECK(pointNudges(t, marks, runs, small).empty());
  CHECK(pointNudges(t, marks, resolveRuns(t, marks, {{"figure.fraction", cents}}), base).empty());
}

void composition() {
  auto name = [](const char *s) {
    auto c = composeNamed(s);
    return c ? c->look->name : std::string("null");
  };
  // A list's name: its first plugin, then each later one that decorates
  // (what moves which kind: tests/composition.cpp).
  CHECK(name("classic|wave") == "classic");
  CHECK(name("wave|classic") == "wave");
  CHECK(name("trend|wave") == "trend");
  CHECK(name("wave|trend") == "wave|trend"); // wave moves, trend flashes
  CHECK(name("trend") == "trend");
  // Markers and fill never change what moves.
  CHECK(name("figure") == "classic");
  CHECK(name("figure|wave") == "wave" && name("wave|figure") == "wave");
  CHECK(name("fill?colors=7B61FF,3AD1FF|wave") == "wave");
  auto c = composeNamed("counter|figure|fill?colors=#7B61FF,%233AD1FF");
  CHECK(c && c->markers == std::vector<std::string>{"figure"});
  CHECK(c && c->fill == (std::vector<uint32_t>{0xFF7B61FF, 0xFF3AD1FF}));
  CHECK(c && !c->prefixFade()); // counter drops its prefix fade under a fill
  CHECK(composeNamed("counter")->prefixFade());
  CHECK(composeNamed("fill?colors=112233")->fill == std::vector<uint32_t>{0xFF112233}); // one colour: solid
  // Invalid lists.
  CHECK(!composeNamed("nope"));
  CHECK(!composeNamed("wave|nope"));
  CHECK(!composeNamed("fill"));
  CHECK(!composeNamed("fill?colors=zz"));
  CHECK(presetNamed("nope") == nullptr);
  // trend's flash on the look and its whenDown, with its colours.
  for (const char *spec : {"odometer|trend", "mask?from=auto|trend"}) {
    auto look = presetNamed(spec);
    CHECK(look && look->tintUp == 0xFF4ADE80u && look->whenDown);
    for (auto *p : {look.get(), look->whenDown.get()}) {
      bool tween = false;
      for (auto &[k, spec2] : p->kinds)
        for (auto &tw : spec2.enter.tweens)
          tween = tween || tw.channel == Channel::Tint;
      CHECK(tween && p->tintUp == 0xFF4ADE80u && p->tintDown == 0xFFFF6B6Bu);
    }
  }
  // Under a fill the flash isn't drawn; a lone trend still moves as classic.
  auto filled = composeNamed("wave|trend|fill?colors=7B61FF,3AD1FF");
  CHECK(filled && filled->look->name == "wave" && filled->look->tintUp == 0 && filled->trend);
  CHECK(name("trend|fill?colors=7B61FF") == "classic");
  // A session's marks come from its composition, in its locale.
  Platform p;
  p.segment = [](const Text &t, bool) { return std::vector<Text>{t}; };
  p.decimal = u",";
  p.group = u".";
  Session s(p);
  s.setComposition(*composeNamed("figure"));
  CHECK(s.marks(u"1.234,5").size() == 4);
}
} // namespace

int main() {
  figures();
  resolver();
  nudges();
  composition();
  if (failures) {
    std::fprintf(stderr, "%d failure(s)\n", failures);
    return 1;
  }
  std::puts("marks: ok");
  return 0;
}
