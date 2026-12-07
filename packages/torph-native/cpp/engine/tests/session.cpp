// Session: matching and motion together, with a simple host segmenter.
#include "Session.hpp"
#include <cassert>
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
            // Words and the spaces between them, contiguous.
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
    double w = 8.0 * s.text.size();
    boxes.push_back({{}, x, 0, w, 20});
    x += w;
  }
  return boxes;
}
static const Frame *find(const std::vector<Frame> &f, const Text &text) {
  for (auto &v : f)
    if (v.box.segment.text == text)
      return &v;
  return nullptr;
}

int main() {
  Session s(latin());
  s.motion.easing = [](double t) { return t; };
  auto first = s.setText(u"Hello world");
  s.layout(lineOf(first), 0);
  auto still = s.sample(0);
  assert(!s.active(0));
  for (auto &f : still)
    assert(f.opacity == 1 && f.phase == Phase::Persist);
  // "Hello" keeps its identity; "world" leaves, "there" arrives.
  auto second = s.setText(u"Hello there");
  s.layout(lineOf(second), 100);
  assert(s.active(100));
  auto mid = s.sample(100);
  auto hello = find(mid, u"Hello");
  assert(hello && hello->phase == Phase::Persist);
  assert(find(mid, u"world") && find(mid, u"world")->phase == Phase::Exit);
  assert(find(mid, u"there") && find(mid, u"there")->phase == Phase::Enter);
  assert(!s.active(600));
  // Numbers get digit slots in classic.
  auto price = s.setText(u"$12");
  s.layout(lineOf(price), 1000);
  bool slot = false;
  for (auto &f : s.sample(1000))
    slot = slot || f.slot;
  assert(slot);
  // A letters preset re-matches letter by letter.
  s.setPreset(presetNamed("wave"));
  auto wave = s.setText(u"Hi");
  s.layout(lineOf(wave), 2000);
  assert(wave.size() == 2);
  assert(presetNamed("nope") == nullptr);
  bool threw = false;
  try {
    s.layout({}, 3000);
  } catch (const std::invalid_argument &) {
    threw = true;
  }
  assert(threw);
  {
    // A word the matcher splits into letters hands them its place.
    Session w(latin());
    w.motion.easing = [](double t) { return t; };
    w.setText(u"Processing now");
    w.layout(lineOf(w.segments()), 0);
    auto next = w.setText(u"Processed now");
    assert(!w.splits().empty());
    std::map<Text, Box> letters;
    for (auto &[word, parts] : w.splits()) {
      double x = 0;
      for (auto &l : parts) {
        letters[l.id] = Box{{}, x, 0, 8, 20};
        x += 8;
      }
    }
    w.layout(lineOf(next), 100, letters);
    // Every letter of the old word starts where it sat inside it: no jump.
    size_t found = 0;
    for (auto &v : w.sample(100))
      for (auto &[word, parts] : w.splits())
        for (size_t i = 0; i < parts.size(); ++i)
          if (v.box.segment.id == parts[i].id) {
            assert(v.box.x == 8.0 * i);
            assert(v.phase != Phase::Enter);
            ++found;
          }
    assert(found > 0);
  }
  {
    // Ligatures: letters drawn as one glyph move as one box with upstream's ID.
    Session l(latin());
    l.setPreset(presetNamed("wave")); // letters
    auto first = l.setText(u"fi");
    assert(first.size() == 2);
    l.layout(lineOf(first), 0, {}, {true, false});
    auto f = l.sample(0);
    assert(f.size() == 1);
    assert(f[0].box.segment.id == joinedId(first));
    assert(f[0].box.segment.id[0] == u'\0' && f[0].box.segment.id[1] == u'l');
    assert(f[0].box.segment.text == u"fi");
    assert(f[0].box.width == 16);
    // The same pair again keeps its joined identity: it persists.
    auto again = l.setText(u"fi!");
    l.layout(lineOf(again), 100, {}, {true, false, false});
    for (auto &v : l.sample(100))
      if (v.box.segment.text == u"fi")
        assert(v.phase == Phase::Persist);
  }
  std::cout << "Session: matching, motion, slots, splits, ligatures and "
               "presets passed\n";
}
