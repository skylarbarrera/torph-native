#include "Engine.hpp"
#include <cassert>
#include <iostream>
using namespace torph;
int main() {
  IdAllocator ids;
  ids.reserve(u"x");
  assert(ids.take(u"x", {u"x~1"}) == u"x~2");
  auto [a, b] = lcs({u"a", u"b"}, {u"b", u"a"});
  assert(a == std::vector<int>{1} && b == std::vector<int>{0});
  Platform platform{[](const Text &text, bool words) {
                      std::vector<Text> out;
                      Text word;
                      for (auto c : text) {
                        if (!words)
                          out.emplace_back(1, c);
                        else if (c == u' ') {
                          if (!word.empty())
                            out.push_back(word);
                          word.clear();
                          out.emplace_back(1, c);
                        } else
                          word += c;
                      }
                      if (!word.empty())
                        out.push_back(word);
                      return out;
                    },
                    [](char16_t c) { return c == u'$'; }, u"."};
  Engine engine(platform);
  Options plain;
  plain.plugins.emplace(); // the engine alone
  plain.letters = true;
  auto lettered = engine.segment(u"hello world", plain);
  assert(lettered.size() == 11);
  auto next = engine.diff(lettered, u"hello worlds", plain);
  for (size_t i = 0; i < 11; ++i)
    assert(next.segments[i].id == lettered[i].id);
  plain.fold = [](Text s) {
    for (auto &c : s)
      if (c >= u'A' && c <= u'Z')
        c += 32;
    return s;
  };
  auto folded = engine.diff(engine.segment(u"a", plain), u"A", plain);
  assert(folded.segments.at(0).id == u"a");
  assert(folded.segments.at(0).text == u"A");
  plain.letters = false;
  plain.fold = {};
  plain.maxShift = 0;
  auto shifted = engine.diff(engine.segment(u"hello world", plain),
                             u"new hello world", plain);
  for (auto &s : shifted.segments)
    assert(s.id != u"hello" && s.id != u"world");
  // The word-LCS fallback must remain usable without allocating a million
  // cells.
  Text longOld, longNew;
  for (int i = 0; i < 1001; ++i) {
    longOld += u"a ";
    longNew += u"b ";
  }
  auto fallback = engine.diff(engine.segment(longOld), longNew);
  assert(fallback.splits.empty());
  assert(fallback.segments.size() == 2002);
  auto before = engine.number(u"100");
  auto after = engine.number(u"101", before);
  assert(after[0].id == before[0].id && after[1].id == before[1].id);
  assert(after[2].id != before[2].id);
  bool rejected = false;
  try {
    engine.number(u"1", {{u"bad", u"12", u"digit"}});
  } catch (const std::invalid_argument &) {
    rejected = true;
  }
  assert(rejected);
  std::cout << "Engine invariants passed\n";
}
