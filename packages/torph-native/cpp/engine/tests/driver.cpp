#include "Engine.hpp"
#include <iostream>
#include <sstream>
using namespace torph;
Text readText() {
  std::string s;
  std::cin >> s;
  if (s == "-")
    return {};
  if (s.size() % 4)
    throw std::runtime_error("invalid UTF16 hex");
  Text t;
  for (size_t i = 0; i < s.size(); i += 4)
    t += static_cast<char16_t>(std::stoul(s.substr(i, 4), nullptr, 16));
  return t;
}
void writeText(const Text &t) {
  if (t.empty()) {
    std::cout << "- ";
    return;
  }
  static const char *h = "0123456789abcdef";
  for (auto c : t)
    for (int n = 12; n >= 0; n -= 4)
      std::cout << h[(c >> n) & 15];
  std::cout << ' ';
}
void writeSegments(const Segments &ss) {
  std::cout << ss.size() << ' ';
  for (auto &s : ss) {
    writeText(s.id);
    writeText(s.text);
    writeText(s.kind);
  }
}
int main() {
  try {
    int op;
    uint64_t seed;
    while (std::cin >> op >> seed) {
      Text value = readText(), decimal = readText();
      int cursor;
      std::cin >> cursor;
      Options options;
      int letters, numbers;
      std::cin >> letters >> numbers;
      options.letters = letters;
      if (!numbers)
        options.plugins.emplace();
      if (cursor != -999999)
        options.cursor = cursor;
      size_t n;
      std::cin >> n;
      Segments prev;
      for (size_t i = 0; i < n; ++i)
        prev.push_back({readText(), readText(), readText()});
      std::map<std::pair<Text, bool>, std::vector<Text>> parts;
      std::cin >> n;
      for (size_t i = 0; i < n; ++i) {
        Text s = readText();
        int byWord;
        size_t count;
        std::cin >> byWord >> count;
        std::vector<Text> chunks;
        for (size_t k = 0; k < count; ++k)
          chunks.push_back(readText());
        parts[{s, bool(byWord)}] = chunks;
      }
      Text currencies = readText();
      Platform platform{
          [&](const Text &s, bool w) { return parts.at({s, w}); },
          [&](char16_t c) { return currencies.find(c) != Text::npos; },
          decimal};
      Engine e(platform, seed);
      Diff d;
      if (op == 0)
        d.segments = e.segment(value, options);
      else if (op == 1)
        d = e.diff(prev, value, options);
      else
        d.segments = e.number(value, prev, options.cursor, decimal);
      writeSegments(d.segments);
      std::cout << d.splits.size() << ' ';
      for (auto &[id, ss] : d.splits) {
        writeText(id);
        writeSegments(ss);
      }
      std::cout << '\n';
    }
  } catch (const std::exception &e) {
    std::cerr << e.what() << '\n';
    return 1;
  }
}
