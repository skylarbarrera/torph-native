// caseless (C2), tokens (segmentation) and ripple (C4), against upstream's
// rules; tools/motion-compare/goldens holds them to upstream's traces.
#include "Session.hpp"
#include "Tween.hpp"
#include <cassert>
#include <cmath>
#include <iostream>
#include <set>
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
// Lays out a change, each split word's letters where they sat in the word.
static void change(Session &s, const Text &value, double now) {
  auto before = s.segments();
  auto boxes = lineOf(before);
  auto segs = s.setText(value, now);
  std::map<Text, Box> letters;
  for (auto &[word, parts] : s.splits())
    for (size_t i = 0; i < before.size(); ++i)
      if (before[i].id == word) {
        double x = boxes[i].x;
        for (auto &l : parts) {
          letters[l.id] = {{}, x, 0, 10.0 * l.text.size(), 20};
          x += 10.0 * l.text.size();
        }
      }
  s.layout(lineOf(segs), now, letters);
}
static Session session(const char *plugins) {
  Session s(latin());
  s.setComposition(*composeNamed(plugins));
  s.motion.durationMs = 400;
  s.motion.lineHeight = 20;
  return s;
}

int main() {
  // JavaScript's toLowerCase (table generated from it).
  assert(toLowerCase(u"HeLLo") == u"hello");
  assert(toLowerCase(u"ÀÉÎÕÜ") == u"àéîõü");
  assert(toLowerCase(u"ΑΒΓ") == u"αβγ");
  assert(toLowerCase(u"ДОМ") == u"дом");
  assert(toLowerCase(u"İ") == u"i̇"); // two units, as SpecialCasing has it
  assert(toLowerCase(u"\U00010400") == u"\U00010428"); // Deseret, a surrogate pair
  assert(toLowerCase(u"ß1_") == u"ß1_");
  // Final_Sigma, each pair as JavaScript's toLowerCase gives it (bun).
  const std::pair<const char16_t *, const char16_t *> sigma[] = {
      {u"ΟΔΟΣ", u"οδος"}, {u"Σ", u"σ"},       {u"ΑΣ", u"ας"},         {u"ΑΣ.", u"ας."},
      {u"ΑΣΑ", u"ασα"},   {u"Α'Σ", u"α'ς"},   {u"ΑΣ'", u"ας'"},       {u"ΑΣ'Α", u"ασ'α"},
      {u"ΑΣ Β", u"ας β"}, {u"1Σ", u"1σ"},     {u"ΑΣ\u0301", u"ας\u0301"}, {u"ΑΣ\u0301Α", u"ασ\u0301α"},
      {u"ΣΑΣ ΣΣ", u"σας σς"}, {u"ὈΔΥΣΣΕΎΣ", u"ὀδυσσεύς"}, {u"Α\U00010400Σ", u"α\U00010428ς"}};
  for (auto &[in, out] : sigma)
    assert(toLowerCase(in) == out);

  // tokens: humps, acronyms, digits and separators; kept tokens keep IDs.
  {
    Engine e(latin());
    Options o;
    o.plugins = std::vector<SegmentPlugin>{Engine::tokensPlugin()};
    auto a = e.segment(u"XMLHttpRequest", o);
    assert(a.size() == 3 && a[0].text == u"XML" && a[1].text == u"Http" && a[2].text == u"Request");
    auto p = e.segment(u"src/app/page.tsx", o);
    assert(p.size() == 7 && p[1].text == u"/" && p[5].text == u".");
    Engine f(latin());
    auto before = f.segment(u"getUserName", o);
    auto after = f.diff(before, u"getUserEmail", o).segments;
    assert(after.size() == 3 && after[0].id == before[0].id && after[1].id == before[1].id &&
           after[2].id != before[2].id && after[2].text == u"Email");
    // A plain word, even with a comma, stays text.
    assert(!Engine::tokensPlugin().claim(u"hello,"));
    assert(Engine::tokensPlugin().claim(u"a-b") && Engine::tokensPlugin().claim(u"aB") &&
           Engine::tokensPlugin().claim(u"a_b"));
    auto aff = *Engine::tokensPlugin().affinity(u"fetchUserData", u"fetchUserProfile");
    assert(std::abs(aff - 2. / 3) < 1e-12);
  }

  // caseless: a case-only change keeps every box; the changed ones pop
  // (scale 0.7, opacity 0.4), the unchanged ones don't move at all.
  {
    auto s = session("caseless");
    s.layout(lineOf(s.setText(u"hello world")), 0);
    change(s, u"Hello World", 100);
    size_t pops = 0;
    for (auto &e : s.effectsStarted()) {
      assert(e.phase == Phase::Persist && e.easing == "morph");
      pops += e.text == u"H" || e.text == u"W";
    }
    assert(pops == 2 && s.effectsStarted().size() == 2);
    for (auto &f : s.sample(100)) {
      if (f.box.segment.text == u"H") {
        assert(std::abs(f.scale - .7) < 1e-12 && std::abs(f.opacity - .4) < 1e-12);
        assert(f.phase == Phase::Persist);
      }
      if (f.box.segment.text == u"e")
        assert(f.scale == 1 && f.opacity == 1);
    }
  }

  // ripple: delay by distance from the first difference, the last ring within
  // half the duration: "hello world" → "hello there", start 6, far 6, step
  // min(0.06, 0.5/6) × 400 = 24ms per unit.
  {
    auto s = session("ripple");
    s.layout(lineOf(s.setText(u"hello world")), 0);
    change(s, u"hello there", 100);
    size_t entered = 0;
    for (auto &e : s.effectsStarted())
      if (e.phase == Phase::Enter) {
        ++entered;
        assert(e.durationMs == 400 && e.easing == "morph" && e.fill == Fill::Backwards);
      } else {
        assert(e.durationMs == 140 && e.easing == "ease-in" && e.fill == Fill::Both);
      }
    assert(entered > 0);
    double first = -1, last = -1;
    for (auto &e : s.effectsStarted())
      if (e.phase == Phase::Enter) {
        first = first < 0 ? e.delayMs : std::min(first, e.delayMs);
        last = std::max(last, e.delayMs);
      }
    assert(first == 0 && std::abs(last - 4 * 24) < 1e-9); // "e" of "there" sits 4 out
    // A transform's scale: the box's translation isn't scaled (its offset is
    // divided out of the frame), and it's about its own centre.
    for (auto &f : s.sample(100))
      if (f.phase == Phase::Enter)
        assert(std::abs(f.scale - .4) < 1e-12 && f.originX == f.box.x + f.box.width / 2);
  }
  // Nested split: mid-morph, a run drawn whole ("hello big") is reopened and
  // its word "big", paired with "bag", splits into letters: "b" and "g" carry
  // on from where they were, only "a" arrives.
  {
    auto s = session("classic");
    s.layout(lineOf(s.setText(u"hello big world")), 0);
    change(s, u"hello big earth", 100);
    bool joined = false;
    for (auto &g : s.groups())
      joined = joined || g.text == u"hello\u00A0big";
    assert(joined);
    change(s, u"hello bag earth", 200);
    auto frames = s.sample(200);
    size_t staying = 0, arriving = 0;
    for (auto &f : frames) {
      if (f.box.segment.text == u"b" || f.box.segment.text == u"g")
        staying += f.phase == Phase::Persist;
      if (f.box.segment.text == u"a")
        arriving += f.phase == Phase::Enter;
      assert(f.box.segment.text != u"big" && f.box.segment.text != u"hello\u00A0big");
    }
    assert(staying == 2 && arriving == 1);
  }
  // countup (C7): every frame as upstream's own tween() gives it (generated
  // by running plugins/countup under bun), formatting and timing exact.
  {
    struct Vector {
      const char16_t *from, *to;
      double time;
      int steps;
      std::vector<std::pair<const char16_t *, double>> frames;
    };
    const std::vector<Vector> vectors = {
  {u"$100", u"$1,250", 1000, 24, {{u"$238", 0}, {u"$364", 41.666666666666664}, {u"$480", 83.33333333333333}, {u"$584", 125}, {u"$679", 166.66666666666666}, {u"$765", 208.33333333333334}, {u"$841", 250}, {u"$909", 291.6666666666667}, {u"$969", 333.3333333333333}, {u"$1,022", 375}, {u"$1,067", 416.6666666666667}, {u"$1,106", 458.3333333333333}, {u"$1,139", 500}, {u"$1,167", 541.6666666666666}, {u"$1,189", 583.3333333333334}, {u"$1,207", 625}, {u"$1,221", 666.6666666666666}, {u"$1,232", 708.3333333333334}, {u"$1,240", 750}, {u"$1,245", 791.6666666666666}, {u"$1,248", 833.3333333333334}, {u"$1,249", 875}, {u"$1,250", 916.6666666666666}}},
  {u"$100", u"$1,250", 500, 7, {{u"$526", 0}, {u"$831", 71.42857142857143}, {u"$1,035", 142.85714285714286}, {u"$1,159", 214.28571428571428}, {u"$1,223", 285.7142857142857}, {u"$1,247", 357.14285714285717}, {u"$1,250", 428.57142857142856}}},
  {u"42", u"7", 1000, 24, {{u"38", 0}, {u"34", 41.666666666666664}, {u"30", 83.33333333333333}, {u"27", 125}, {u"24", 166.66666666666666}, {u"22", 208.33333333333334}, {u"19", 250}, {u"17", 291.6666666666667}, {u"16", 333.3333333333333}, {u"14", 375}, {u"13", 416.6666666666667}, {u"11", 458.3333333333333}, {u"10", 500}, {u"9", 583.3333333333334}, {u"8", 625}, {u"7", 750}}},
  {u"42", u"7", 500, 7, {{u"29", 0}, {u"20", 71.42857142857143}, {u"14", 142.85714285714286}, {u"10", 214.28571428571428}, {u"8", 285.7142857142857}, {u"7", 357.14285714285717}}},
  {u"3.5%", u"12.25%", 1000, 24, {{u"4.55%", 0}, {u"5.51%", 41.666666666666664}, {u"6.39%", 83.33333333333333}, {u"7.19%", 125}, {u"7.91%", 166.66666666666666}, {u"8.56%", 208.33333333333334}, {u"9.14%", 250}, {u"9.66%", 291.6666666666667}, {u"10.11%", 333.3333333333333}, {u"10.51%", 375}, {u"10.86%", 416.6666666666667}, {u"11.16%", 458.3333333333333}, {u"11.41%", 500}, {u"11.62%", 541.6666666666666}, {u"11.79%", 583.3333333333334}, {u"11.93%", 625}, {u"12.03%", 666.6666666666666}, {u"12.11%", 708.3333333333334}, {u"12.17%", 750}, {u"12.21%", 791.6666666666666}, {u"12.23%", 833.3333333333334}, {u"12.24%", 875}, {u"12.25%", 916.6666666666666}}},
  {u"3.5%", u"12.25%", 500, 7, {{u"6.74%", 0}, {u"9.06%", 71.42857142857143}, {u"10.62%", 142.85714285714286}, {u"11.56%", 214.28571428571428}, {u"12.05%", 285.7142857142857}, {u"12.22%", 357.14285714285717}, {u"12.25%", 428.57142857142856}}},
  {u"0", u"1,000", 1000, 24, {{u"120", 0}, {u"230", 41.666666666666664}, {u"330", 83.33333333333333}, {u"421", 125}, {u"504", 166.66666666666666}, {u"578", 208.33333333333334}, {u"645", 250}, {u"704", 291.6666666666667}, {u"756", 333.3333333333333}, {u"802", 375}, {u"841", 416.6666666666667}, {u"875", 458.3333333333333}, {u"904", 500}, {u"928", 541.6666666666666}, {u"947", 583.3333333333334}, {u"963", 625}, {u"975", 666.6666666666666}, {u"984", 708.3333333333334}, {u"991", 750}, {u"995", 791.6666666666666}, {u"998", 833.3333333333334}, {u"999", 875}, {u"1,000", 916.6666666666666}}},
  {u"0", u"1,000", 500, 7, {{u"370", 0}, {u"636", 71.42857142857143}, {u"813", 142.85714285714286}, {u"921", 214.28571428571428}, {u"977", 285.7142857142857}, {u"997", 357.14285714285717}, {u"1,000", 428.57142857142856}}},
  {u"1,000", u"250", 1000, 24, {{u"910", 0}, {u"828", 41.666666666666664}, {u"752", 83.33333333333333}, {u"684", 125}, {u"622", 166.66666666666666}, {u"566", 208.33333333333334}, {u"517", 250}, {u"472", 291.6666666666667}, {u"433", 333.3333333333333}, {u"399", 375}, {u"369", 416.6666666666667}, {u"344", 458.3333333333333}, {u"322", 500}, {u"304", 541.6666666666666}, {u"290", 583.3333333333334}, {u"278", 625}, {u"269", 666.6666666666666}, {u"262", 708.3333333333334}, {u"257", 750}, {u"253", 791.6666666666666}, {u"251", 833.3333333333334}, {u"250", 875}}},
  {u"1,000", u"250", 500, 7, {{u"722", 0}, {u"523", 71.42857142857143}, {u"390", 142.85714285714286}, {u"309", 214.28571428571428}, {u"267", 285.7142857142857}, {u"252", 357.14285714285717}, {u"250", 428.57142857142856}}},
  {u"-5", u"5", 1000, 24, {{u"-4", 0}, {u"-3", 41.666666666666664}, {u"-2", 83.33333333333333}, {u"-1", 125}, {u"0", 166.66666666666666}, {u"1", 208.33333333333334}, {u"2", 291.6666666666667}, {u"3", 333.3333333333333}, {u"4", 458.3333333333333}, {u"5", 625}}},
  {u"-5", u"5", 500, 7, {{u"-1", 0}, {u"1", 71.42857142857143}, {u"3", 142.85714285714286}, {u"4", 214.28571428571428}, {u"5", 285.7142857142857}}},
  {u"(12)", u"8.75", 1000, 24, {{u"-9.51", 0}, {u"-7.23", 41.666666666666664}, {u"-5.15", 83.33333333333333}, {u"-3.26", 125}, {u"-1.55", 166.66666666666666}, {u"-0.00", 208.33333333333334}, {u"1.38", 250}, {u"2.60", 291.6666666666667}, {u"3.68", 333.3333333333333}, {u"4.63", 375}, {u"5.45", 416.6666666666667}, {u"6.16", 458.3333333333333}, {u"6.75", 500}, {u"7.25", 541.6666666666666}, {u"7.66", 583.3333333333334}, {u"7.98", 625}, {u"8.24", 666.6666666666666}, {u"8.43", 708.3333333333334}, {u"8.56", 750}, {u"8.65", 791.6666666666666}, {u"8.71", 833.3333333333334}, {u"8.74", 875}, {u"8.75", 916.6666666666666}}},
  {u"(12)", u"8.75", 500, 7, {{u"-4.32", 0}, {u"1.19", 71.42857142857143}, {u"4.88", 142.85714285714286}, {u"7.12", 214.28571428571428}, {u"8.27", 285.7142857142857}, {u"8.69", 357.14285714285717}, {u"8.75", 428.57142857142856}}},
  {u"1.005", u"2.995", 1000, 24, {{u"1.244", 0}, {u"1.462", 41.666666666666664}, {u"1.662", 83.33333333333333}, {u"1.843", 125}, {u"2.008", 166.66666666666666}, {u"2.155", 208.33333333333334}, {u"2.288", 250}, {u"2.405", 291.6666666666667}, {u"2.509", 333.3333333333333}, {u"2.600", 375}, {u"2.679", 416.6666666666667}, {u"2.746", 458.3333333333333}, {u"2.803", 500}, {u"2.851", 541.6666666666666}, {u"2.890", 583.3333333333334}, {u"2.921", 625}, {u"2.946", 666.6666666666666}, {u"2.964", 708.3333333333334}, {u"2.977", 750}, {u"2.986", 791.6666666666666}, {u"2.991", 833.3333333333334}, {u"2.994", 875}, {u"2.995", 916.6666666666666}}},
  {u"1.005", u"2.995", 500, 7, {{u"1.742", 0}, {u"2.270", 71.42857142857143}, {u"2.624", 142.85714285714286}, {u"2.838", 214.28571428571428}, {u"2.949", 285.7142857142857}, {u"2.989", 357.14285714285717}, {u"2.995", 428.57142857142856}}},
  {u"99", u"1,000,000", 1000, 24, {{u"119,951", 0}, {u"229,822", 41.666666666666664}, {u"330,144", 83.33333333333333}, {u"421,354", 125}, {u"503,883", 166.66666666666666}, {u"578,167", 208.33333333333334}, {u"644,639", 250}, {u"703,733", 291.6666666666667}, {u"755,884", 333.3333333333333}, {u"801,524", 375}, {u"841,089", 416.6666666666667}, {u"875,012", 458.3333333333333}, {u"903,728", 500}, {u"927,669", 541.6666666666666}, {u"947,271", 583.3333333333334}, {u"962,967", 625}, {u"975,191", 666.6666666666666}, {u"984,377", 708.3333333333334}, {u"990,959", 750}, {u"995,371", 791.6666666666666}, {u"998,047", 833.3333333333334}, {u"999,421", 875}, {u"999,928", 916.6666666666666}, {u"1,000,000", 958.3333333333334}}},
  {u"99", u"1,000,000", 500, 7, {{u"370,325", 0}, {u"635,605", 71.42857142857143}, {u"813,430", 142.85714285714286}, {u"921,291", 214.28571428571428}, {u"976,679", 285.7142857142857}, {u"997,085", 357.14285714285717}, {u"1,000,000", 428.57142857142856}}},
  {u"abc", u"12", 1000, 24, {}},
  {u"abc", u"12", 500, 7, {}},
  {u"5", u"5.0", 1000, 24, {}},
  {u"5", u"5.0", 500, 7, {}},
  {u"1.2.3", u"4", 1000, 24, {}},
  {u"1.2.3", u"4", 500, 7, {}},
  {u"€0.00", u"€1,234.56 EUR", 1000, 24, {{u"€147.98 EUR", 0}, {u"€283.63 EUR", 41.666666666666664}, {u"€407.50 EUR", 83.33333333333333}, {u"€520.12 EUR", 125}, {u"€622.01 EUR", 166.66666666666666}, {u"€713.73 EUR", 208.33333333333334}, {u"€795.80 EUR", 250}, {u"€868.76 EUR", 291.6666666666667}, {u"€933.15 EUR", 333.3333333333333}, {u"€989.51 EUR", 375}, {u"€1,038.36 EUR", 416.6666666666667}, {u"€1,080.24 EUR", 458.3333333333333}, {u"€1,115.69 EUR", 500}, {u"€1,145.25 EUR", 541.6666666666666}, {u"€1,169.46 EUR", 583.3333333333334}, {u"€1,188.84 EUR", 625}, {u"€1,203.93 EUR", 666.6666666666666}, {u"€1,215.27 EUR", 708.3333333333334}, {u"€1,223.40 EUR", 750}, {u"€1,228.84 EUR", 791.6666666666666}, {u"€1,232.15 EUR", 833.3333333333334}, {u"€1,233.85 EUR", 875}, {u"€1,234.47 EUR", 916.6666666666666}, {u"€1,234.56 EUR", 958.3333333333334}}},
  {u"€0.00", u"€1,234.56 EUR", 500, 7, {{u"€457.11 EUR", 0}, {u"€784.65 EUR", 71.42857142857143}, {u"€1,004.20 EUR", 142.85714285714286}, {u"€1,137.38 EUR", 214.28571428571428}, {u"€1,205.77 EUR", 285.7142857142857}, {u"€1,230.96 EUR", 357.14285714285717}, {u"€1,234.56 EUR", 428.57142857142856}}},
  {u"−3", u"−40", 1000, 24, {{u"-7", 0}, {u"-12", 41.666666666666664}, {u"-15", 83.33333333333333}, {u"-19", 125}, {u"-22", 166.66666666666666}, {u"-24", 208.33333333333334}, {u"-27", 250}, {u"-29", 291.6666666666667}, {u"-31", 333.3333333333333}, {u"-33", 375}, {u"-34", 416.6666666666667}, {u"-35", 458.3333333333333}, {u"-36", 500}, {u"-37", 541.6666666666666}, {u"-38", 583.3333333333334}, {u"-39", 625}, {u"-40", 750}, {u"−40", 958.3333333333334}}},
  {u"−3", u"−40", 500, 7, {{u"-17", 0}, {u"-27", 71.42857142857143}, {u"-33", 142.85714285714286}, {u"-37", 214.28571428571428}, {u"-39", 285.7142857142857}, {u"-40", 357.14285714285717}, {u"−40", 428.57142857142856}}},
    };
    for (auto &v : vectors) {
      auto got = countupFrames(v.from, v.to, v.time, v.steps);
      assert(got.size() == v.frames.size());
      for (size_t i = 0; i < got.size(); ++i)
        assert(got[i].value == v.frames[i].first && got[i].at == v.frames[i].second);
    }
    // The lifecycle: the reader hears the destination before any step is
    // scheduled; steps come due in order, each once; a new value cancels the
    // rest (once) and the next tween starts from what is shown.
    ValueTween tween;
    auto events = tween.start(u"$1,250", countupFrames(u"$100", u"$1,250"), 100);
    assert(events.front().kind == TweenEvent::Announce && events.front().text == u"$1,250");
    for (size_t i = 1; i < events.size(); ++i)
      assert(events[i].kind == TweenEvent::Schedule);
    assert(*tween.due(100) == u"$238" && !tween.due(100));
    assert(*tween.due(150) == u"$364" && !tween.due(150));
    Text shown = u"$364";
    assert(tween.cancel() && !tween.cancel() && !tween.pending());
    auto again = tween.start(u"$7", countupFrames(shown, u"$7"), 150);
    assert(again.front().text == u"$7" && again.size() > 1);
    while (tween.due(1e9)) {
    }
    assert(!tween.running());
    assert(countupFrames(u"$5", u"$5.00").empty()); // the same number: no tween
  }

  // rows: each line one box by its key; a kept row that moved slides, and one
  // whose text changed also blinks (C2). Keys here: the text before ":".
  {
    auto s = session("rows");
    auto keys = [](const Text &v) {
      std::vector<Text> out;
      size_t at = 0;
      while (true) {
        size_t end = v.find(u'\n', at);
        Text line = v.substr(at, end == Text::npos ? Text::npos : end - at);
        out.push_back(line.substr(0, line.find(u':')));
        if (end == Text::npos)
          break;
        at = end + 1;
      }
      return out;
    };
    Text a = u"apple: 1\nbanana: 2", b = u"banana: 3\napple: 1";
    s.layout(lineOf(s.setText(a, NAN, std::nullopt, keys(a))), 0);
    auto before = s.segments();
    auto after = s.setText(b, 100, std::nullopt, keys(b));
    assert(after[0].id == before[2].id && after[2].id == before[0].id); // kept by key
    std::vector<Box> boxes;
    double y = 0;
    for (auto &seg : after) {
      boxes.push_back({{}, 0, y, 10.0 * seg.text.size(), 20});
      if (seg.text == u"\n")
        y += 20;
    }
    s.layout(boxes, 100);
    size_t slides = 0, blinks = 0;
    for (auto &e : s.effectsStarted()) {
      slides += e.durationMs == 400 && e.delayMs == 0;
      blinks += e.durationMs == 200 && e.delayMs == 200 && e.text == u"banana: 3";
    }
    assert(slides == 2 && blinks == 1);
  }
  // mask's exits have no fade: a leaving box lasts until its slide out ends
  // (the motion its hook returns), not until the next change comes.
  {
    auto s = session("mask");
    s.layout(lineOf(s.setText(u"hello world")), 0);
    change(s, u"hello there", 100);
    change(s, u"hello again", 150);
    bool world = false;
    for (auto &f : s.sample(150))
      world = world || (f.box.segment.text == u"world" && f.phase == Phase::Exit);
    assert(world);
  }
  // typewriter (C4): the old text backspaces last letter first, one 45ms
  // keystroke each holding the caret, then the new types in, in order.
  {
    auto s = session("typewriter");
    s.layout(lineOf(s.setText(u"abc")), 0);
    change(s, u"xy", 100);
    std::map<Text, double> exitAt, enterAt;
    for (auto &e : s.effectsStarted())
      (e.phase == Phase::Exit ? exitAt : enterAt)[e.text] = e.delayMs;
    assert(exitAt.at(u"c") == 0 && exitAt.at(u"b") == 45 && exitAt.at(u"a") == 90);
    assert(enterAt.at(u"x") == 135 && enterAt.at(u"y") == 180);
    double caretC = 0, caretX = -1;
    for (auto &f : s.sample(120)) {
      if (f.box.segment.text == u"c") caretC = f.caret;
      if (f.box.segment.text == u"x") caretX = f.caret;
    }
    assert(caretC == 1 && caretX == 0); // "c" holds the caret; "x" hasn't typed yet
    bool cGone = true;
    for (auto &f : s.sample(146))
      cGone = cGone && f.box.segment.text != u"c";
    assert(cGone);
  }
  // stamp: the whole line shudders once per morph (a root effect), however
  // many letters land; boxes don't carry it.
  {
    auto s = session("stamp");
    s.layout(lineOf(s.setText(u"ab")), 0);
    change(s, u"cd", 100);
    size_t roots = 0;
    for (auto &e : s.effectsStarted())
      roots += e.id == Text(u"\0root", 5);
    assert(roots == 1);
    // At impact plus a quarter of the shake (0.45 + 0.1 of 400ms): 0.05em down.
    auto [x, y] = s.rootOffset(100 + 400 * .45 + 400 * .1);
    assert(std::abs(x) < 1e-9 && std::abs(y - .05 * 16) < 1e-9);
    auto [x2, y2] = s.rootOffset(100 + 400);
    assert(x2 == 0 && y2 == 0);
  }
  // An interrupted box's new hook carries only translation and opacity from
  // the screen (upstream animateFrom / readDetached): blur's exit on a letter
  // caught mid-arrival starts sharp (filter from none), not at its blur.
  {
    auto s = session("blur");
    s.layout(lineOf(s.setText(u"Copy")), 0);
    change(s, u"Copied", 0);
    double arriving = -1;
    for (auto &f : s.sample(120))
      if (f.box.segment.text == u"i")
        arriving = f.blur;
    assert(arriving > .1); // still blurred as it comes in
    change(s, u"Copy", 120);
    for (auto &f : s.sample(120))
      if (f.box.segment.text == u"i")
        assert(f.phase == Phase::Exit && f.blur < 1e-9);
  }
  // C5/C10 (step 6). roll: the whole value one face, a new one each change,
  // turned on rotateX through perspective(12em) about an axis 0.6em behind.
  {
    auto s = session("roll");
    s.layout(lineOf(s.setText(u"Monday")), 0);
    auto segs = s.setText(u"Tuesday", 0);
    assert(segs.size() == 1 && segs[0].kind == u"face" && segs[0].text == u"Tuesday");
    s.layout(lineOf(segs), 0);
    bool in = false, out = false;
    for (auto &f : s.sample(0)) {
      if (f.phase == Phase::Enter) {
        in = true;
        assert(std::abs(f.rotateX + 90) < 1e-9 && f.opacity == 0);
        assert(std::abs(f.perspective - 12 * 16) < 1e-9 && std::abs(f.turnZ + .6 * 16) < 1e-9);
        assert(std::abs(f.turnX - (f.box.x + f.box.width / 2)) < 1e-9);
      }
      if (f.phase == Phase::Exit) {
        out = true;
        assert(std::abs(f.rotateX) < 1e-9 && f.opacity == 1);
      }
    }
    assert(in && out);
    for (auto &f : s.sample(400))
      assert(f.phase != Phase::Exit && std::abs(f.rotateX) < 1e-9);
    // Down: the other way round.
    auto d = session("roll?direction=down");
    d.layout(lineOf(d.setText(u"a")), 0);
    d.layout(lineOf(d.setText(u"b", 0)), 0);
    for (auto &f : d.sample(0))
      if (f.phase == Phase::Enter)
        assert(std::abs(f.rotateX - 90) < 1e-9);
  }
  // mask sideways and tilted: from the right, the new text slides its width
  // plus 0.2em, tipped rotateY(30deg) about its left edge (origin "0 50%"),
  // clipped at its box's edges; the old one leaves to the left.
  {
    auto s = session("mask?from=right&tilt=30");
    s.layout(lineOf(s.setText(u"ab")), 0);
    change(s, u"cd", 0);
    for (auto &f : s.sample(0)) {
      if (f.phase == Phase::Enter) {
        assert(std::abs(f.dx - (f.box.width + .2 * 16)) < 1e-9 && f.dy == 0);
        assert(std::abs(f.rotateY - 30) < 1e-9 && f.clipSides == 1);
        assert(std::abs(f.turnX - f.box.x) < 1e-9 && std::abs(f.perspective - 160) < 1e-9);
      }
    }
    for (auto &f : s.sample(399))
      if (f.phase == Phase::Exit)
        assert(std::abs(f.dx + f.box.width + .2 * 16) < 1e-9 && std::abs(f.rotateY + 30) < 1e-9 &&
               f.clipSides == 1 && std::abs(f.turnX - (f.box.x + f.box.width)) < 1e-9);
    // The enter clip lasts the morph and its head start (1.25 of it), then lifts.
    for (auto &f : s.sample(600))
      if (f.phase != Phase::Exit)
        assert(f.clipSides == 0 && f.dx == 0 && f.rotateY == 0);
  }
  // from: a function: the platform's side for each change picks the look.
  {
    auto s = session("mask?from=fn");
    s.layout(lineOf(s.setText(u"ab")), 0);
    s.setSide("above");
    change(s, u"cd", 0);
    for (auto &f : s.sample(0))
      if (f.phase == Phase::Enter)
        assert(f.dy < 0 && f.dx == 0);
    s.setSide("left");
    change(s, u"ef", 1000);
    for (auto &f : s.sample(1000))
      if (f.phase == Phase::Enter)
        assert(f.dx < 0 && f.clipSides == 1);
  }
  // C6 step 7, as upstream's own tests check them. What a box shows at `t`.
  auto shown = [](const Session &s, double t) {
    Text out;
    for (auto &f : s.sample(t)) {
      if (f.phase == Phase::Exit)
        continue;
      auto sub = s.substitutes().find(f.box.segment.id);
      out += f.glyph && sub != s.substitutes().end() ? sub->second[size_t(f.glyph) - 1] : f.box.segment.text;
    }
    return out;
  };
  // scramble: lands on the real text; writes on the 60 Hz grid every `rate`
  // (40ms → every third frame), hidden until its turn; leaving letters
  // scramble away one after another.
  {
    auto s = session("scramble?glyphs=%23&rate=40");
    s.motion.frameOrigin = 0;
    s.seed(1);
    s.layout(lineOf(s.setText(u"ab")), 0);
    change(s, u"abcd", 0);
    std::vector<double> writes;
    int last = 0;
    for (double t = 0; t <= 400; t += 1000. / 60) {
      for (auto &f : s.sample(t))
        if (f.box.segment.text == u"c") {
          if (f.glyph != last && f.glyph)
            writes.push_back(t);
          last = f.glyph;
        }
    }
    assert(writes.size() >= 3);
    for (size_t i = 1; i < writes.size(); ++i)
      assert(std::abs(writes[i] - writes[i - 1] - 50) < 1e-6);
    assert(shown(s, 1000) == u"abcd");
    // Mid-scramble its glyph is the set's.
    bool hashed = false;
    for (double t = 0; t < 300; t += 5)
      hashed = hashed || shown(s, t).find(u'#') != Text::npos;
    assert(hashed);
    // Leaving letters go one after another (turn + a quarter of the morph).
    change(s, u"a", 1000);
    std::vector<double> gone;
    std::set<Text> there;
    for (auto &f : s.sample(1000))
      if (f.phase == Phase::Exit)
        there.insert(f.box.segment.text);
    assert(there.size() == 3);
    for (double t = 1000; t < 1400; t += 1) {
      std::set<Text> now;
      for (auto &f : s.sample(t))
        if (f.phase == Phase::Exit)
          now.insert(f.box.segment.text);
      for (auto &x : there)
        if (!now.count(x))
          gone.push_back(t);
      there = now;
    }
    assert(gone.size() == 3 && gone[0] < gone[1] && gone[1] < gone[2]);
  }
  // lookalike: each place keeps its box and steps through look-alikes to the
  // new letter, `rate` apart; it ends on the new text.
  {
    auto s = session("lookalike?rate=5");
    s.layout(lineOf(s.setText(u"IDLE")), 0);
    auto ids = s.segments();
    change(s, u"BUSY", 0);
    for (size_t i = 0; i < 4; ++i)
      assert(s.segments()[i].id == ids[i].id);
    std::set<Text> seen;
    for (double t = 0; t < 100; t += 1)
      seen.insert(shown(s, t).substr(0, 1));
    assert(seen.size() > 2 && shown(s, 400) == u"BUSY");
  }
  // flap: A to U is twenty turns; the last `flips` show, ending on the new
  // letter, each folding down (rotateX −90 at its start).
  {
    auto s = session("flap?flips=10");
    s.layout(lineOf(s.setText(u"CAT")), 0);
    change(s, u"CUT", 0);
    std::vector<Text> faces;
    for (double t = 0; t <= 400; t += 1) {
      auto x = shown(s, t).substr(1, 1);
      if (faces.empty() || faces.back() != x)
        faces.push_back(x);
    }
    assert(faces.size() == 10);
    assert(faces[7] == u"S" && faces[8] == u"T" && faces[9] == u"U");
    for (auto &f : s.sample(40))
      if (f.box.segment.text == u"U")
        assert(f.rotateX < 0 && f.clipSides == 1 && std::abs(f.perspective - 320) < 1e-9);
    assert(shown(s, 500) == u"CUT");
  }
  // neon (C8): new text flickers on in steps (off, 0.7, 0.1, 0.9, 0.9, 0.2,
  // on), its glow with it, over 1.6 of the morph, each tube (index mod 3)
  // 0.08 of the morph out of step; then plain text, no glow.
  {
    auto s = session("neon");
    s.layout(lineOf(s.setText(u"ab")), 0);
    change(s, u"cde", 100);
    std::map<Text, double> delay;
    for (auto &e : s.effectsStarted())
      if (e.phase == Phase::Enter) {
        assert(e.keyframes == 8 && e.durationMs == 640 && e.easing == "linear");
        delay[e.text] = e.delayMs;
      }
    assert(delay.at(u"c") == 0 && delay.at(u"d") == 32 && delay.at(u"e") == 64);
    // "c": 640ms, 7 intervals: a step holds its keyframe across the interval.
    auto at = [&](double t) {
      for (auto &f : s.sample(t))
        if (f.box.segment.text == u"c")
          return f;
      return Frame{};
    };
    double step = 640. / 7;
    for (auto [k, o] : std::vector<std::pair<int, double>>{{0, 0}, {1, .7}, {2, .1}, {3, .9}, {5, .2}}) {
      for (double into : {1., step - 1}) {
        auto f = at(100 + k * step + into);
        assert(std::abs(f.opacity - o) < 1e-9);
        assert(std::abs(f.glow - .1 * o * 16) < 1e-9 && f.glowAlpha == (o > 0 ? 1 : 0));
      }
    }
    // On for good, glowing fully until the effect ends (the last step holds).
    auto f = at(100 + 6.5 * step);
    assert(std::abs(f.opacity - 1) < 1e-9 && f.glowAlpha == 1 && std::abs(f.glow - 1.6) < 1e-9);
    assert(!s.active(100 + 64 + 640 + 1));
    for (auto &f : s.sample(1000))
      assert(f.opacity == 1 && f.glow == 0 && f.glowAlpha == 0 && f.split == 0);
    // Leaving text buzzes off in half the morph, with its glow.
    change(s, u"", 1000);
    for (auto &e : s.effectsStarted())
      assert(e.phase == Phase::Exit && e.durationMs == 200 && e.keyframes == 4);
    for (auto &f : s.sample(1000 + 200 / 3. + 1))
      assert(std::abs(f.opacity - .3) < 1e-9 && f.glowAlpha == 1);
    assert(s.sample(1201).empty());
  }
  // glitch (C1 steps, C8, seeded RNG): a run of `cuts` hard cuts, each band,
  // shove and split held until the next (never eased), smaller each time,
  // then a clean last frame; the same seed draws the same glitch; at rest
  // the text is plain.
  {
    auto run = [](uint32_t seed) {
      auto s = session("glitch?cuts=5");
      s.seed(seed);
      s.layout(lineOf(s.setText(u"ok")), 0);
      change(s, u"no", 100);
      return s;
    };
    auto s = run(1);
    size_t enters = 0, exits = 0;
    for (auto &e : s.effectsStarted()) {
      assert(e.keyframes == 6 && e.easing == "linear");
      assert(e.offsets.size() == 6 && std::abs(e.offsets[1] - .2) < 1e-12);
      if (e.phase == Phase::Enter) {
        ++enters;
        assert(e.durationMs == 320 && e.fill == Fill::Backwards);
      } else {
        ++exits;
        assert(e.durationMs == 180 && e.fill == Fill::Both);
      }
    }
    assert(enters == 1 && exits == 1); // "n" arrives, "k" leaves; "o" moves
    auto n = [&](const Session &s, double t) {
      for (auto &f : s.sample(t))
        if (f.box.segment.text == u"n" && f.phase == Phase::Enter)
          return f;
      return Frame{};
    };
    double cut = 320. / 5;
    for (int k = 0; k < 5; ++k) {
      auto a = n(s, 100 + k * cut + .5), b = n(s, 100 + (k + 1) * cut - .5);
      // Held, not eased: the same band, shove and split across the cut.
      assert(a.clipTop == b.clipTop && a.clipBottom == b.clipBottom && a.dx == b.dx && a.split == b.split);
      assert(a.clipSides == 1 && a.clipTop + a.clipBottom > 0 && a.split > 0);
      // Each cut's split within a range that shrinks to nothing.
      double left = 1 - k / 5.;
      assert(a.split >= .03 * left * 16 - 1e-9 && a.split <= .09 * left * 16 + 1e-9);
    }
    // Before its first cut (fill backwards) it's already sliced.
    assert(n(s, 100).clipSides == 1);
    // Deterministic per seed, different across seeds.
    auto again = run(1), other = run(2);
    assert(n(again, 150).clipTop == n(s, 150).clipTop && n(again, 150).split == n(s, 150).split);
    assert(n(other, 150).clipTop != n(s, 150).clipTop);
    // The last frame is the plain text: in place, whole, unsplit.
    assert(!s.active(100 + 400 + 1));
    auto rest = s.sample(600);
    assert(rest.size() == 2);
    for (auto &f : rest)
      assert(f.opacity == 1 && f.dx == 0 && f.dy == 0 && f.clipTop == 0 && f.clipBottom == 0 &&
             f.clipSides == 0 && f.split == 0);
    assert(rest[0].box.segment.text + rest[1].box.segment.text == u"no");
  }
  // C8 colours: CSS hex (3, 4, 6 or 8 digits), from the plugin that moves
  // plain text; neon's default is the text's own (0).
  {
    auto look = composeNamed("glitch?colors=%23f00,%2300ff0080&cuts=3")->look;
    assert(look->splitColors && look->splitColors->first == 0xFFFF0000u && look->splitColors->second == 0x8000FF00u);
    assert(composeNamed("glitch")->look->splitColors->first == 0xFFFF2A6Du);
    assert(composeNamed("neon")->look->glowColor == 0);
    assert(composeNamed("neon?color=%2300E5FF")->look->glowColor == 0xFF00E5FFu);
    assert(composeNamed("neon?color=currentColor|trend")->look->glowColor == 0);
  }
  std::cout << "plugins: ok\n";
}
