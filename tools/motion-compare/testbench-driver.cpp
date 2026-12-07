// Testbench driver (tools/motion-compare/testbench.ts): one call of the engine's own text
// segmentation, diff or number segmentation, for upstream's TestCase/NumberCase.verify.
//
// Input, whitespace-separated; strings are UTF-16 hex, "-" for empty:
//   first <n>                      the engine's ID counter to start from (the last call's "next")
//   decimal <hex>                  the platform's decimal separator
//   currency <hex>                 every currency symbol the request holds (upstream /\p{Sc}/u)
//   seg <n> { <text> <byWord> <count> <piece>... }   Intl.Segmenter's pieces
//   segment <value>                                   upstream segmentText(value)
//   diff <value> <n> { <id> <text> <kind> }           upstream diffSegments(old, value)
//   number <value> <n> { <id> <text> <kind> } <cursor|-> <decimal>   upstream segmentNumber
//   end
// Output: "missing <text> <byWord>" for each segmentation the engine asked for and wasn't given
// (the runner adds it and reruns); else "segments", "splits" and "next" (the counter to resume).
#include "Engine.hpp"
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
static Segments readSegments() {
  size_t n;
  std::cin >> n;
  Segments out(n);
  for (auto &s : out) {
    s.id = readText();
    s.text = readText();
    s.kind = readText();
  }
  return out;
}
static std::string line(const Segments &segs) {
  std::string out = std::to_string(segs.size());
  for (auto &s : segs)
    out += " " + hex(s.id) + " " + hex(s.text) + " " + hex(s.kind);
  return out;
}

int main() {
  uint64_t first = 0;
  Text decimal = u".", currency, value;
  std::map<std::pair<Text, bool>, std::vector<Text>> table;
  std::string op, key;
  Segments previous;
  std::optional<int> cursor;
  Text numberDecimal = u".";
  while (std::cin >> key && key != "end") {
    if (key == "first")
      std::cin >> first;
    else if (key == "decimal")
      decimal = readText();
    else if (key == "currency")
      currency = readText();
    else if (key == "seg") {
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
    } else if (key == "segment") {
      op = key;
      value = readText();
    } else if (key == "diff") {
      op = key;
      value = readText();
      previous = readSegments();
    } else if (key == "number") {
      op = key;
      value = readText();
      previous = readSegments();
      std::string c;
      std::cin >> c;
      if (c != "-")
        cursor = std::stoi(c);
      numberDecimal = readText();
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
  Engine engine(platform, first);
  Diff result;
  try {
    if (op == "segment")
      result.segments = engine.segment(value);
    else if (op == "diff")
      result = engine.diff(previous, value);
    else if (op == "number")
      result.segments = engine.number(value, previous, cursor, numberDecimal);
    else {
      std::cerr << "no operation\n";
      return 2;
    }
  } catch (const std::exception &e) {
    if (missing.empty()) {
      std::cerr << "engine threw: " << e.what() << "\n";
      return 1;
    }
  }
  if (!missing.empty()) {
    for (auto &[t, byWord] : missing)
      std::cout << "missing " << hex(t) << " " << byWord << "\n";
    return 0;
  }
  std::cout << "segments " << line(result.segments) << "\n";
  std::cout << "splits " << result.splits.size();
  for (auto &[id, segs] : result.splits)
    std::cout << " " << hex(id) << " " << line(segs);
  std::cout << "\n";
  // The counter to resume from: the next ID a bare number() would mint (`\0n<k>`).
  auto probe = engine.number(u"0");
  std::cout << "next " << std::string(probe.at(0).id.begin() + 2, probe.at(0).id.end()) << "\n";
}
