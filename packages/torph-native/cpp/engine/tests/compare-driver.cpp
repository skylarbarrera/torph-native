// clang-format off
// Motion comparison driver (tools/motion-compare): replays one change through
// Session with the browser's own segmentation and measured boxes, and prints
// every segment's visual pose at each requested time.
//
// Input, whitespace-separated; strings are UTF-16 hex, "-" for empty:
//   preset <name>
//   font <fontSize> <lineHeight> <slotTop> <slotBottom>   lineHeight 0: normal
//   decimal <hex>
//   currency <hex>
//   rtl <0|1>                      the paragraph runs right to left
//   shaped <text>                  every character of a joining script (upstream
//                                  SHAPED): neighbours in one share a box
//   from <text>                    optional: the value the first one arrives from
//   seg <n> { <text> <byWord> <count> <piece>... }
//   a <text> <n> { x y w h }       the first value's boxes, in segment order
//   letters <n> { aIndex charIndex x y w h }   code-unit boxes of A's boxes
//   b <text> <n> { x y w h }       the second value's boxes, at rest
//   times <n> { ms }
//   end
// Output: "missing <text> <byWord>" for any segmentation the engine needed but
// was not given (the harness adds it and reruns), then splits, ids and frames.
// clang-format on
#include "Session.hpp"
#include <iomanip>
#include <iostream>
#include <set>

using namespace torph;

static Text readText() {
  std::string s;
  std::cin >> s;
  if (s == "-")
    return {};
  Text t;
  for (size_t i = 0; i + 3 < s.size(); i += 4)
    t += static_cast<char16_t>(std::stoul(s.substr(i, 4), nullptr, 16));
  return t;
}
static std::string hex(const Text &t) {
  if (t.empty())
    return "-";
  static const char *h = "0123456789abcdef";
  std::string out;
  for (auto c : t)
    for (int n = 12; n >= 0; n -= 4)
      out += h[(c >> n) & 15];
  return out;
}
static std::vector<Box> readBoxes(size_t n) {
  std::vector<Box> boxes(n);
  for (auto &b : boxes)
    std::cin >> b.x >> b.y >> b.width >> b.height;
  return boxes;
}

// Upstream ligate()'s joining scripts: neighbouring segments whose touching
// characters are both shaped are drawn as one box. (Upstream tests the whole
// last and first grapheme; a code unit is enough for the corpus.)
static std::vector<bool> joinsOf(const Segments &segs,
                                 const std::set<char16_t> &shaped) {
  std::vector<bool> joins(segs.size(), false);
  for (size_t i = 0; i + 1 < segs.size(); ++i) {
    auto &l = segs[i].text, &r = segs[i + 1].text;
    joins[i] = !l.empty() && !r.empty() && l != u"\n" && r != u"\n" &&
               shaped.count(l.back()) && shaped.count(r.front());
  }
  return joins;
}
int main() {
  std::string preset = "classic", key;
  double fontSize = 16, lineHeight = 0, slotTop = 0, slotBottom = 0;
  bool rtl = false;
  Text decimal = u".", currency, a, b, from;
  bool hasFrom = false;
  std::set<char16_t> shaped;
  std::map<std::pair<Text, bool>, std::vector<Text>> table;
  std::vector<Box> aBoxes, bBoxes;
  std::map<std::pair<size_t, size_t>, Box> units; // (aIndex, codeUnit) -> box
  std::vector<double> times;
  while (std::cin >> key && key != "end") {
    if (key == "preset") {
      std::cin >> preset;
    } else if (key == "font") {
      std::cin >> fontSize >> lineHeight >> slotTop >> slotBottom;
    } else if (key == "rtl") {
      std::cin >> rtl;
    } else if (key == "shaped") {
      for (auto c : readText())
        shaped.insert(c);
    } else if (key == "from") {
      from = readText();
      hasFrom = true;
    } else if (key == "decimal") {
      decimal = readText();
    } else if (key == "currency") {
      currency = readText();
    } else if (key == "seg") {
      size_t n;
      std::cin >> n;
      for (size_t i = 0; i < n; ++i) {
        Text t = readText();
        int byWord;
        size_t count;
        std::cin >> byWord >> count;
        std::vector<Text> pieces;
        for (size_t k = 0; k < count; ++k)
          pieces.push_back(readText());
        table[{t, byWord != 0}] = pieces;
      }
    } else if (key == "a" || key == "b") {
      Text t = readText();
      size_t n;
      std::cin >> n;
      (key == "a" ? a : b) = t;
      (key == "a" ? aBoxes : bBoxes) = readBoxes(n);
    } else if (key == "letters") {
      size_t n;
      std::cin >> n;
      for (size_t i = 0; i < n; ++i) {
        size_t ai, ci;
        Box box;
        std::cin >> ai >> ci >> box.x >> box.y >> box.width >> box.height;
        units[{ai, ci}] = box;
      }
    } else if (key == "times") {
      size_t n;
      std::cin >> n;
      times.resize(n);
      for (auto &t : times)
        std::cin >> t;
    } else {
      std::cerr << "unknown key " << key << "\n";
      return 2;
    }
  }
  std::set<std::pair<Text, bool>> missing;
  Platform platform{[&](const Text &t, bool byWord) {
                      auto found = table.find({t, byWord});
                      if (found != table.end())
                        return found->second;
                      missing.insert({t, byWord});
                      std::vector<Text> chars;
                      for (auto c : t)
                        chars.push_back(Text(1, c));
                      return chars;
                    },
                    [&](char16_t c) { return currency.find(c) != Text::npos; },
                    decimal};
  auto look = presetNamed(preset);
  if (!look) {
    std::cerr << "unknown preset " << preset << "\n";
    return 2;
  }
  Session s(platform);
  s.setPreset(look);
  s.motion.fontSize = fontSize;
  s.motion.lineHeight = lineHeight;
  s.motion.slotTop = slotTop;
  s.motion.slotBottom = slotBottom;
  s.motion.rtl = rtl;
  if (hasFrom)
    s.layout(std::vector<Box>(s.setText(from).size()), -1e6);
  auto first = s.setText(a);
  auto second = s.setText(b);
  if (!missing.empty()) {
    for (auto &[t, w] : missing)
      std::cout << "missing " << hex(t) << ' ' << (w ? 1 : 0) << '\n';
    return 0;
  }
  auto firstJoins = joinsOf(first, shaped),
       secondJoins = joinsOf(second, shaped);
  // A is captured at rest (plain text), one box per segment.
  if (first.size() != aBoxes.size()) {
    std::cout << "mismatch " << first.size() << ' ' << aBoxes.size() << '\n';
    return 0;
  }
  // Replay for real: lay out A, then B with the letters of split words.
  Session run(platform);
  run.setPreset(look);
  run.motion.fontSize = fontSize;
  run.motion.lineHeight = lineHeight;
  run.motion.slotTop = slotTop;
  run.motion.slotBottom = slotBottom;
  run.motion.rtl = rtl;
  // The first value comes from `from` long before the change, so it is at rest.
  if (hasFrom)
    run.layout(std::vector<Box>(run.setText(from).size()), -2e6);
  run.setText(a);
  run.layout(aBoxes, -1e6, {}, firstJoins);
  // The change comes from rest: runs the change leaves alone are one box.
  run.setText(b, 0);
  // B's web boxes are what torph drew (runs and ligatures whole): each spreads
  // over its segments, whose union the session takes again.
  Session probe = run;
  probe.layout(std::vector<Box>(second.size()), 0, {}, secondJoins);
  const auto groups = probe.groups();
  if (groups.size() != bBoxes.size()) {
    std::cout << "mismatch " << first.size() << ' ' << aBoxes.size() << ' '
              << groups.size() << ' ' << bBoxes.size() << '\n';
    return 0;
  }
  std::vector<Box> bParts(second.size());
  for (size_t g = 0; g < groups.size(); ++g)
    for (size_t i = groups[g].first; i <= groups[g].last; ++i)
      bParts[i] = bBoxes[g];
  // A segment of A: its web box and its first code unit in that box.
  std::map<Text, std::pair<size_t, size_t>> aIndex;
  for (size_t i = 0; i < first.size(); ++i)
    aIndex[first[i].id] = {i, 0};
  std::map<Text, Box> letters;
  std::cout << "splits";
  size_t splitCount = 0;
  for (auto &[word, parts] : run.splits())
    splitCount += parts.size();
  std::cout << ' ' << splitCount;
  for (auto &[word, parts] : run.splits()) {
    auto at = aIndex.find(word);
    size_t unit = 0;
    for (auto &l : parts) {
      if (at != aIndex.end()) {
        // The letter's code units, unioned.
        Box box{};
        bool any = false;
        for (size_t k = unit; k < unit + l.text.size(); ++k) {
          auto u = units.find({at->second.first, at->second.second + k});
          if (u == units.end())
            continue;
          if (!any) {
            box = u->second;
            any = true;
          } else {
            double r =
                std::max(box.x + box.width, u->second.x + u->second.width);
            box.x = std::min(box.x, u->second.x);
            box.width = r - box.x;
          }
        }
        if (any)
          letters[l.id] = box;
      }
      std::cout << ' ' << hex(word) << ' ' << hex(l.id) << ' '
                << (at == aIndex.end() ? -1 : long(at->second.first)) << ' '
                << unit;
      unit += l.text.size();
    }
  }
  std::cout << '\n';
  run.layout(bParts, 0, letters, secondJoins);
  std::cout << "ida " << first.size();
  for (auto &x : first)
    std::cout << ' ' << hex(x.id);
  std::cout << "\nidb " << groups.size();
  for (auto &g : groups)
    std::cout << ' ' << hex(g.id);
  std::cout << '\n' << std::setprecision(10);
  for (double t : times) {
    auto frames = run.sample(t);
    std::cout << "frame " << t << ' ' << frames.size();
    for (auto &f : frames) {
      // The glyph box on screen: layout move and offset, scaled about the
      // origin.
      double s = f.scale;
      double left = f.originX + s * (f.box.x + f.dx - f.originX);
      double top = f.originY + s * (f.box.y + f.dy - f.originY);
      std::cout << ' ' << hex(f.box.segment.id) << ' ' << int(f.phase) << ' '
                << left + s * f.box.width / 2 << ' '
                << top + s * f.box.height / 2 << ' ' << s * f.box.width << ' '
                << f.opacity << ' ' << s << ' ' << f.blur << ' ' << f.rotate
                << ' ' << f.clipTop << ' ' << f.clipBottom;
    }
    std::cout << '\n';
  }
  return 0;
}
