// Algorithm port of lochie/torph c4c2359, MIT. See UPSTREAM-LICENSE.
// Match JavaScript arithmetic: no fused multiply-add, so the bezier search decides as torph does.
// In the source rather than as -ffp-contract=off, so every build of this file gets it (SwiftPM
// refuses unsafe flags from a remote package). GCC builds pass the flag (CMakeLists.txt).
#if defined(__clang__)
#pragma clang fp contract(off)
#endif
#include "Engine.hpp"
#include <array>
#include <algorithm>
#include <cmath>
#include <limits>
#include <stdexcept>
namespace torph {
namespace {
Text digits(uint64_t n) {
  auto s = std::to_string(n);
  return Text(s.begin(), s.end());
}
std::vector<Text> chars(const Text &s) {
  std::vector<Text> r;
  for (auto c : s)
    r.emplace_back(1, c);
  return r;
}
bool digit(char16_t c) { return c >= u'0' && c <= u'9'; }
bool hasDigit(const Text &s) { return std::any_of(s.begin(), s.end(), digit); }
const Text core = u".,'\u00a0\u202f\u2009\u2007";
bool contains(const Text &s, char16_t c) { return s.find(c) != Text::npos; }
Text skeleton(const Text &s) {
  Text r;
  for (auto c : s)
    if (!digit(c) && !contains(core, c))
      r += c;
  return r;
}
bool separator(const Text &s) { return s == u"\u00a0" || s == u"\n"; }
struct Group {
  Text word;
  Segments segments;
};
std::vector<Group> groups(const Segments &segments) {
  std::vector<Group> out;
  Group current;
  for (auto &s : segments) {
    if (separator(s.text)) {
      if (!current.segments.empty()) {
        out.push_back(current);
        current = {};
      }
    } else {
      current.word += s.text;
      current.segments.push_back(s);
    }
  }
  if (!current.segments.empty())
    out.push_back(current);
  return out;
}
} // namespace
Text IdAllocator::take(const Text &base, const std::set<Text> &held) {
  Text id = base;
  uint64_t i = 0;
  while (used.count(id) || held.count(id))
    id = base + u"~" + digits(++i);
  used.insert(id);
  return id;
}
std::pair<std::vector<int>, std::vector<int>> lcs(const std::vector<Text> &a,
                                                  const std::vector<Text> &b) {
  int m = static_cast<int>(a.size()), n = static_cast<int>(b.size()), p = 0;
  std::vector<int> ai, bi;
  while (p < m && p < n && a[p] == b[p]) {
    ai.push_back(p);
    bi.push_back(p++);
  }
  if (p == m || p == n)
    return {ai, bi};
  size_t cols = static_cast<size_t>(n - p) + 1;
  std::vector<uint32_t> dp((static_cast<size_t>(m - p) + 1) * cols);
  for (int i = m - 1; i >= p; --i)
    for (int j = n - 1; j >= p; --j) {
      size_t row = static_cast<size_t>(i - p) * cols, c = j - p;
      dp[row + c] = a[i] == b[j]
                        ? dp[row + cols + c + 1] + 1
                        : std::max(dp[row + cols + c], dp[row + c + 1]);
    }
  int i = p, j = p;
  while (i < m && j < n) {
    if (a[i] == b[j]) {
      ai.push_back(i++);
      bi.push_back(j++);
    } else if (dp[static_cast<size_t>(i - p + 1) * cols + j - p] >=
               dp[static_cast<size_t>(i - p) * cols + j - p + 1])
      ++i;
    else
      ++j;
  }
  return {ai, bi};
}
Text Engine::mint(const Text &prefix) {
  if (nextId == std::numeric_limits<uint64_t>::max())
    throw std::overflow_error("segment ID exhausted");
  return prefix + digits(nextId++);
}
bool Engine::numeric(const Text &s) const {
  size_t start = 0, end = s.size();
  auto affix = [&](char16_t c, const Text &set) {
    return contains(set, c) || (platform.currency && platform.currency(c));
  };
  while (start < end && affix(s[start], u"+-\u2212(#"))
    ++start;
  while (end > start && affix(s[end - 1], u"%.,!?:;)\"'\u201d\u2019"))
    --end;
  if (start >= end || !digit(s[start]) || !digit(s[end - 1]))
    return false;
  for (size_t i = start; i < end; ++i)
    if (!digit(s[i]) && !contains(core, s[i]))
      return false;
  return true;
}
Segments Engine::number(const Text &value, const Segments &prev,
                        std::optional<int> cursor, const Text &decimal,
                        const std::function<Text()> &suppliedMint) {
  auto fresh = [&]() {
    return suppliedMint ? suppliedMint() : mint(Text(u"\0n", 2));
  };
  Text old;
  for (auto &s : prev) {
    if (s.text.size() != 1)
      throw std::invalid_argument("number requires UTF-16 character segments");
    old += s.text == u"\u00a0" ? u" " : s.text;
  }
  int on = static_cast<int>(old.size()), nn = static_cast<int>(value.size());
  std::map<int, int> matches;
  auto grouping = [&](char16_t c) {
    return Text(1, c) != decimal && contains(core, c);
  };
  auto indices = [&](const Text &s, bool group) {
    std::vector<int> r;
    for (int i = 0; i < static_cast<int>(s.size()); ++i)
      if (grouping(s[i]) == group)
        r.push_back(i);
    return r;
  };
  if (!prev.empty() && cursor) {
    auto ok = indices(old, false), nk = indices(value, false);
    int k = 0;
    while (k < static_cast<int>(nk.size()) && nk[k] < *cursor)
      ++k;
    int delta = static_cast<int>(nk.size()) - static_cast<int>(ok.size());
    auto pair = [&](int ni, int oi) { matches[nk.at(ni)] = ok.at(oi); };
    if (delta > 0) {
      for (int i = 0; i < k - delta && i < static_cast<int>(ok.size()); ++i)
        pair(i, i);
      for (int i = k; i < static_cast<int>(nk.size()); ++i)
        if (i - delta >= 0 && i - delta < static_cast<int>(ok.size()))
          pair(i, i - delta);
    } else if (delta < 0) {
      for (int i = 0; i < k && i < static_cast<int>(nk.size()); ++i)
        pair(i, i);
      for (int i = k; i < static_cast<int>(nk.size()); ++i)
        if (i - delta >= 0 && i - delta < static_cast<int>(ok.size()))
          pair(i, i - delta);
    } else
      for (int i = 0; i < static_cast<int>(nk.size()); ++i)
        if (value[nk[i]] == old[ok[i]])
          pair(i, i);
    auto os = indices(old, true), ns = indices(value, true);
    for (size_t i = 1; i <= std::min(os.size(), ns.size()); ++i)
      if (old[os[os.size() - i]] == value[ns[ns.size() - i]])
        matches[ns[ns.size() - i]] = os[os.size() - i];
  } else if (!prev.empty()) {
    int start = 0, oe = on, ne = nn;
    while (start < on && start < nn && old[start] == value[start] &&
           !digit(old[start])) {
      matches[start] = start;
      ++start;
    }
    while (oe > start && ne > start && old[oe - 1] == value[ne - 1] &&
           !digit(old[oe - 1])) {
      matches[ne - 1] = oe - 1;
      --oe;
      --ne;
    }
    auto pivot = [&](const Text &s, int end) {
      for (int i = end - 1; i >= start; --i)
        if (Text(1, s[i]) == decimal)
          return i;
      return end;
    };
    int op = pivot(old, oe), np = pivot(value, ne);
    auto di = [](const Text &s, int from, int to) {
      std::vector<int> r;
      for (int i = from; i < to; ++i)
        if (digit(s[i]))
          r.push_back(i);
      return r;
    };
    auto od = di(old, start, op), nd = di(value, start, np);
    if (od.empty() || nd.empty() ||
        std::abs(static_cast<int>(od.size()) - static_cast<int>(nd.size())) <
            3) {
      auto matchDigits = [&](int of, int ot, int nf, int nt, bool towards) {
        auto oi = di(old, of, ot), ni = di(value, nf, nt);
        if (oi.size() == ni.size() || !towards) {
          for (size_t k = 0; k < std::min(oi.size(), ni.size()); ++k)
            if (old[oi[k]] == value[ni[k]])
              matches[ni[k]] = oi[k];
          return false;
        }
        std::vector<Text> a, b;
        for (auto i = oi.rbegin(); i != oi.rend(); ++i)
          a.emplace_back(1, old[*i]);
        for (auto i = ni.rbegin(); i != ni.rend(); ++i)
          b.emplace_back(1, value[*i]);
        auto [ai, bi] = lcs(a, b);
        for (size_t k = 0; k < ai.size(); ++k)
          matches[ni[ni.size() - 1 - bi[k]]] = oi[oi.size() - 1 - ai[k]];
        return !ai.empty();
      };
      auto matchSep = [&](int oi, int ni) {
        if (!digit(old[oi]) && old[oi] == value[ni])
          matches[ni] = oi;
      };
      if (!matchDigits(start, op, start, np, true))
        for (int k = 1; op - k >= start && np - k >= start; ++k)
          matchSep(op - k, np - k);
      if (op < oe && np < ne) {
        matches[np] = op;
        for (int k = 1; op + k < oe && np + k < ne; ++k)
          matchSep(op + k, np + k);
        matchDigits(op + 1, oe, np + 1, ne, false);
      }
    }
  }
  std::set<Text> used;
  for (auto [ni, oi] : matches)
    used.insert(prev.at(oi).id);
  Segments result;
  for (int i = 0; i < nn; ++i) {
    Text id;
    if (matches.count(i))
      id = prev.at(matches.at(i)).id;
    else {
      do {
        id = fresh();
      } while (used.count(id));
      used.insert(id);
    }
    result.push_back({id, Text(1, value[i] == u' ' ? u'\u00a0' : value[i]),
                      digit(value[i]) ? u"digit" : u"symbol"});
  }
  return result;
}
// plugins/odometer: prefix (up to the first digit), core (to the last digit),
// suffix; the figure's value (separators dropped, "." kept; JavaScript's
// Number, 0 when that fails), negative with a minus or "(" in the prefix.
namespace {
std::array<Text, 3> figureParts(const Text &t) {
  size_t first = 0, last = t.size();
  while (first < t.size() && !digit(t[first]))
    ++first;
  if (first == t.size())
    return {t, u"", u""};
  while (last > first && !digit(t[last - 1]))
    --last;
  return {t.substr(0, first), t.substr(first, last - first), t.substr(last)};
}
double figureValue(const Text &t) {
  auto parts = figureParts(t);
  std::string s;
  int dots = 0;
  for (auto c : parts[1])
    if (digit(c))
      s += static_cast<char>(c);
    else if (c == u'.')
      s += '.', ++dots;
  double n = s.empty() || dots > 1 || s == "." ? 0 : std::stod(s);
  for (auto c : parts[0])
    if (c == u'-' || c == u'\u2212' || c == u'(')
      return -n;
  return n;
}
} // namespace

Segments Engine::wheels(const Text &word, const Segments &previous, int trend,
                        const std::function<Text()> &mintId) {
  Text before;
  bool perChar = true;
  for (auto &s : previous) {
    before += s.text;
    perChar = perChar && s.text.size() == 1;
  }
  bool up = trend == 1 ||
            (trend == 0 && (before.empty() || figureValue(word) >= figureValue(before)));
  Text kind = up ? u"wheel-up" : u"wheel-down";
  auto next = figureParts(word);
  std::array<Text, 3> old = perChar ? figureParts(before) : std::array<Text, 3>{};
  // Each old part's segments, by the part lengths.
  std::array<Segments, 3> was;
  size_t at = 0;
  for (size_t p = 0; p < 3; ++p)
    for (size_t i = 0; i < old[p].size() && at < previous.size(); ++i)
      was[p].push_back(previous[at++]);
  Segments out;
  for (size_t p = 0; p < 3; ++p) {
    // The figure lines up from the right, so the ones stay the ones; the prefix
    // from the left, the suffix from the right, so "$" stays "$".
    long shift = p > 0 ? static_cast<long>(was[p].size()) - static_cast<long>(next[p].size()) : 0;
    for (size_t i = 0; i < next[p].size(); ++i) {
      long k = static_cast<long>(i) + shift;
      bool kept = k >= 0 && k < static_cast<long>(was[p].size());
      out.push_back({kept ? was[p][k].id : mintId(), Text(1, next[p][i]),
                     digit(next[p][i]) ? kind : Text()});
    }
  }
  return out;
}

SegmentPlugin Engine::numbersPlugin() {
  SegmentPlugin p;
  p.name = u"classic";
  p.touches = hasDigit;
  p.claim = [this](const Text &w) { return numeric(w); };
  p.segment = [this](const Text &w, const SegmentContext &ctx) {
    auto id = [&] { return ctx.id(std::nullopt); };
    return ctx.previous ? number(w, ctx.split(), ctx.cursor, platform.decimal, id)
                        : number(w, {}, std::nullopt, u".", id);
  };
  // Numbers share too few characters to pair, so they all share one token.
  p.token = [](const Text &) { return Text(u"#"); };
  // A matching numeric skeleton beats shared characters.
  p.affinity = [](const Text &a, const Text &b) -> std::optional<double> {
    if ((hasDigit(a) || hasDigit(b)) && skeleton(a) == skeleton(b))
      return 1;
    return std::nullopt;
  };
  return p;
}

SegmentPlugin Engine::odometerPlugin(int trend) {
  auto p = numbersPlugin();
  // Upstream reads `previous` whole; cutting the old letters gives the same characters.
  p.segment = [this, trend](const Text &w, const SegmentContext &ctx) {
    auto id = [&] { return ctx.id(std::nullopt); };
    return wheels(w, ctx.previous ? ctx.split() : Segments{}, trend, id);
  };
  return p;
}

namespace {
// toLowerCase's one-code-point mappings, generated from JavaScript: runs of
// [first, last] mapping by +delta, every `stride`-th code point.
struct LowerRun {
  char32_t first, last;
  int32_t delta, stride;
};
constexpr LowerRun kLower[] = {
    {0x41, 0x5a, 32, 1},
    {0xc0, 0xd6, 32, 1},
    {0xd8, 0xde, 32, 1},
    {0x100, 0x12e, 1, 2},
    {0x132, 0x136, 1, 2},
    {0x139, 0x147, 1, 2},
    {0x14a, 0x176, 1, 2},
    {0x178, 0x178, -121, 1},
    {0x179, 0x17d, 1, 2},
    {0x181, 0x181, 210, 1},
    {0x182, 0x184, 1, 2},
    {0x186, 0x186, 206, 1},
    {0x187, 0x187, 1, 1},
    {0x189, 0x18a, 205, 1},
    {0x18b, 0x18b, 1, 1},
    {0x18e, 0x18e, 79, 1},
    {0x18f, 0x18f, 202, 1},
    {0x190, 0x190, 203, 1},
    {0x191, 0x191, 1, 1},
    {0x193, 0x193, 205, 1},
    {0x194, 0x194, 207, 1},
    {0x196, 0x196, 211, 1},
    {0x197, 0x197, 209, 1},
    {0x198, 0x198, 1, 1},
    {0x19c, 0x19c, 211, 1},
    {0x19d, 0x19d, 213, 1},
    {0x19f, 0x19f, 214, 1},
    {0x1a0, 0x1a4, 1, 2},
    {0x1a6, 0x1a6, 218, 1},
    {0x1a7, 0x1a7, 1, 1},
    {0x1a9, 0x1a9, 218, 1},
    {0x1ac, 0x1ac, 1, 1},
    {0x1ae, 0x1ae, 218, 1},
    {0x1af, 0x1af, 1, 1},
    {0x1b1, 0x1b2, 217, 1},
    {0x1b3, 0x1b5, 1, 2},
    {0x1b7, 0x1b7, 219, 1},
    {0x1b8, 0x1b8, 1, 1},
    {0x1bc, 0x1bc, 1, 1},
    {0x1c4, 0x1c4, 2, 1},
    {0x1c5, 0x1c5, 1, 1},
    {0x1c7, 0x1c7, 2, 1},
    {0x1c8, 0x1c8, 1, 1},
    {0x1ca, 0x1ca, 2, 1},
    {0x1cb, 0x1db, 1, 2},
    {0x1de, 0x1ee, 1, 2},
    {0x1f1, 0x1f1, 2, 1},
    {0x1f2, 0x1f4, 1, 2},
    {0x1f6, 0x1f6, -97, 1},
    {0x1f7, 0x1f7, -56, 1},
    {0x1f8, 0x21e, 1, 2},
    {0x220, 0x220, -130, 1},
    {0x222, 0x232, 1, 2},
    {0x23a, 0x23a, 10795, 1},
    {0x23b, 0x23b, 1, 1},
    {0x23d, 0x23d, -163, 1},
    {0x23e, 0x23e, 10792, 1},
    {0x241, 0x241, 1, 1},
    {0x243, 0x243, -195, 1},
    {0x244, 0x244, 69, 1},
    {0x245, 0x245, 71, 1},
    {0x246, 0x24e, 1, 2},
    {0x370, 0x372, 1, 2},
    {0x376, 0x376, 1, 1},
    {0x37f, 0x37f, 116, 1},
    {0x386, 0x386, 38, 1},
    {0x388, 0x38a, 37, 1},
    {0x38c, 0x38c, 64, 1},
    {0x38e, 0x38f, 63, 1},
    {0x391, 0x3a1, 32, 1},
    {0x3a3, 0x3ab, 32, 1},
    {0x3cf, 0x3cf, 8, 1},
    {0x3d8, 0x3ee, 1, 2},
    {0x3f4, 0x3f4, -60, 1},
    {0x3f7, 0x3f7, 1, 1},
    {0x3f9, 0x3f9, -7, 1},
    {0x3fa, 0x3fa, 1, 1},
    {0x3fd, 0x3ff, -130, 1},
    {0x400, 0x40f, 80, 1},
    {0x410, 0x42f, 32, 1},
    {0x460, 0x480, 1, 2},
    {0x48a, 0x4be, 1, 2},
    {0x4c0, 0x4c0, 15, 1},
    {0x4c1, 0x4cd, 1, 2},
    {0x4d0, 0x52e, 1, 2},
    {0x531, 0x556, 48, 1},
    {0x10a0, 0x10c5, 7264, 1},
    {0x10c7, 0x10c7, 7264, 1},
    {0x10cd, 0x10cd, 7264, 1},
    {0x13a0, 0x13ef, 38864, 1},
    {0x13f0, 0x13f5, 8, 1},
    {0x1c89, 0x1c89, 1, 1},
    {0x1c90, 0x1cba, -3008, 1},
    {0x1cbd, 0x1cbf, -3008, 1},
    {0x1e00, 0x1e94, 1, 2},
    {0x1e9e, 0x1e9e, -7615, 1},
    {0x1ea0, 0x1efe, 1, 2},
    {0x1f08, 0x1f0f, -8, 1},
    {0x1f18, 0x1f1d, -8, 1},
    {0x1f28, 0x1f2f, -8, 1},
    {0x1f38, 0x1f3f, -8, 1},
    {0x1f48, 0x1f4d, -8, 1},
    {0x1f59, 0x1f5f, -8, 2},
    {0x1f68, 0x1f6f, -8, 1},
    {0x1f88, 0x1f8f, -8, 1},
    {0x1f98, 0x1f9f, -8, 1},
    {0x1fa8, 0x1faf, -8, 1},
    {0x1fb8, 0x1fb9, -8, 1},
    {0x1fba, 0x1fbb, -74, 1},
    {0x1fbc, 0x1fbc, -9, 1},
    {0x1fc8, 0x1fcb, -86, 1},
    {0x1fcc, 0x1fcc, -9, 1},
    {0x1fd8, 0x1fd9, -8, 1},
    {0x1fda, 0x1fdb, -100, 1},
    {0x1fe8, 0x1fe9, -8, 1},
    {0x1fea, 0x1feb, -112, 1},
    {0x1fec, 0x1fec, -7, 1},
    {0x1ff8, 0x1ff9, -128, 1},
    {0x1ffa, 0x1ffb, -126, 1},
    {0x1ffc, 0x1ffc, -9, 1},
    {0x2126, 0x2126, -7517, 1},
    {0x212a, 0x212a, -8383, 1},
    {0x212b, 0x212b, -8262, 1},
    {0x2132, 0x2132, 28, 1},
    {0x2160, 0x216f, 16, 1},
    {0x2183, 0x2183, 1, 1},
    {0x24b6, 0x24cf, 26, 1},
    {0x2c00, 0x2c2f, 48, 1},
    {0x2c60, 0x2c60, 1, 1},
    {0x2c62, 0x2c62, -10743, 1},
    {0x2c63, 0x2c63, -3814, 1},
    {0x2c64, 0x2c64, -10727, 1},
    {0x2c67, 0x2c6b, 1, 2},
    {0x2c6d, 0x2c6d, -10780, 1},
    {0x2c6e, 0x2c6e, -10749, 1},
    {0x2c6f, 0x2c6f, -10783, 1},
    {0x2c70, 0x2c70, -10782, 1},
    {0x2c72, 0x2c72, 1, 1},
    {0x2c75, 0x2c75, 1, 1},
    {0x2c7e, 0x2c7f, -10815, 1},
    {0x2c80, 0x2ce2, 1, 2},
    {0x2ceb, 0x2ced, 1, 2},
    {0x2cf2, 0x2cf2, 1, 1},
    {0xa640, 0xa66c, 1, 2},
    {0xa680, 0xa69a, 1, 2},
    {0xa722, 0xa72e, 1, 2},
    {0xa732, 0xa76e, 1, 2},
    {0xa779, 0xa77b, 1, 2},
    {0xa77d, 0xa77d, -35332, 1},
    {0xa77e, 0xa786, 1, 2},
    {0xa78b, 0xa78b, 1, 1},
    {0xa78d, 0xa78d, -42280, 1},
    {0xa790, 0xa792, 1, 2},
    {0xa796, 0xa7a8, 1, 2},
    {0xa7aa, 0xa7aa, -42308, 1},
    {0xa7ab, 0xa7ab, -42319, 1},
    {0xa7ac, 0xa7ac, -42315, 1},
    {0xa7ad, 0xa7ad, -42305, 1},
    {0xa7ae, 0xa7ae, -42308, 1},
    {0xa7b0, 0xa7b0, -42258, 1},
    {0xa7b1, 0xa7b1, -42282, 1},
    {0xa7b2, 0xa7b2, -42261, 1},
    {0xa7b3, 0xa7b3, 928, 1},
    {0xa7b4, 0xa7c2, 1, 2},
    {0xa7c4, 0xa7c4, -48, 1},
    {0xa7c5, 0xa7c5, -42307, 1},
    {0xa7c6, 0xa7c6, -35384, 1},
    {0xa7c7, 0xa7c9, 1, 2},
    {0xa7cb, 0xa7cb, -42343, 1},
    {0xa7cc, 0xa7da, 1, 2},
    {0xa7dc, 0xa7dc, -42561, 1},
    {0xa7f5, 0xa7f5, 1, 1},
    {0xff21, 0xff3a, 32, 1},
    {0x10400, 0x10427, 40, 1},
    {0x104b0, 0x104d3, 40, 1},
    {0x10570, 0x1057a, 39, 1},
    {0x1057c, 0x1058a, 39, 1},
    {0x1058c, 0x10592, 39, 1},
    {0x10594, 0x10595, 39, 1},
    {0x10c80, 0x10cb2, 64, 1},
    {0x10d50, 0x10d65, 32, 1},
    {0x118a0, 0x118bf, 32, 1},
    {0x16e40, 0x16e5f, 32, 1},
    {0x16ea0, 0x16eb8, 27, 1},
    {0x1e900, 0x1e921, 34, 1}
};
char32_t lowerOf(char32_t c) {
  for (auto &r : kLower) {
    if (c < r.first)
      break;
    if (c <= r.last && (c - r.first) % r.stride == 0)
      return static_cast<char32_t>(static_cast<int32_t>(c) + r.delta);
  }
  return c;
}
void append(Text &out, char32_t c) {
  if (c < 0x10000) {
    out += static_cast<char16_t>(c);
    return;
  }
  c -= 0x10000;
  out += static_cast<char16_t>(0xD800 + (c >> 10));
  out += static_cast<char16_t>(0xDC00 + (c & 0x3FF));
}
// Unicode's Cased and Case_Ignorable properties, generated from JavaScript's
// \p{Cased} and \p{Case_Ignorable}: for the Final_Sigma context.
struct Range {
  char32_t first, last;
};
constexpr Range kCased[] = {{0x41, 0x5a}, {0x61, 0x7a}, {0xaa, 0xaa}, {0xb5, 0xb5}, {0xba, 0xba}, {0xc0, 0xd6}, {0xd8, 0xf6}, {0xf8, 0x1ba}, {0x1bc, 0x1bf}, {0x1c4, 0x293}, {0x296, 0x2b8}, {0x2c0, 0x2c1}, {0x2e0, 0x2e4}, {0x345, 0x345}, {0x370, 0x373}, {0x376, 0x377}, {0x37a, 0x37d}, {0x37f, 0x37f}, {0x386, 0x386}, {0x388, 0x38a}, {0x38c, 0x38c}, {0x38e, 0x3a1}, {0x3a3, 0x3f5}, {0x3f7, 0x481}, {0x48a, 0x52f}, {0x531, 0x556}, {0x560, 0x588}, {0x10a0, 0x10c5}, {0x10c7, 0x10c7}, {0x10cd, 0x10cd}, {0x10d0, 0x10fa}, {0x10fc, 0x10ff}, {0x13a0, 0x13f5}, {0x13f8, 0x13fd}, {0x1c80, 0x1c8a}, {0x1c90, 0x1cba}, {0x1cbd, 0x1cbf}, {0x1d00, 0x1dbf}, {0x1e00, 0x1f15}, {0x1f18, 0x1f1d}, {0x1f20, 0x1f45}, {0x1f48, 0x1f4d}, {0x1f50, 0x1f57}, {0x1f59, 0x1f59}, {0x1f5b, 0x1f5b}, {0x1f5d, 0x1f5d}, {0x1f5f, 0x1f7d}, {0x1f80, 0x1fb4}, {0x1fb6, 0x1fbc}, {0x1fbe, 0x1fbe}, {0x1fc2, 0x1fc4}, {0x1fc6, 0x1fcc}, {0x1fd0, 0x1fd3}, {0x1fd6, 0x1fdb}, {0x1fe0, 0x1fec}, {0x1ff2, 0x1ff4}, {0x1ff6, 0x1ffc}, {0x2071, 0x2071}, {0x207f, 0x207f}, {0x2090, 0x209c}, {0x2102, 0x2102}, {0x2107, 0x2107}, {0x210a, 0x2113}, {0x2115, 0x2115}, {0x2119, 0x211d}, {0x2124, 0x2124}, {0x2126, 0x2126}, {0x2128, 0x2128}, {0x212a, 0x212d}, {0x212f, 0x2134}, {0x2139, 0x2139}, {0x213c, 0x213f}, {0x2145, 0x2149}, {0x214e, 0x214e}, {0x2160, 0x217f}, {0x2183, 0x2184}, {0x24b6, 0x24e9}, {0x2c00, 0x2ce4}, {0x2ceb, 0x2cee}, {0x2cf2, 0x2cf3}, {0x2d00, 0x2d25}, {0x2d27, 0x2d27}, {0x2d2d, 0x2d2d}, {0xa640, 0xa66d}, {0xa680, 0xa69d}, {0xa722, 0xa787}, {0xa78b, 0xa78e}, {0xa790, 0xa7dc}, {0xa7f1, 0xa7f6}, {0xa7f8, 0xa7fa}, {0xab30, 0xab5a}, {0xab5c, 0xab69}, {0xab70, 0xabbf}, {0xfb00, 0xfb06}, {0xfb13, 0xfb17}, {0xff21, 0xff3a}, {0xff41, 0xff5a}, {0x10400, 0x1044f}, {0x104b0, 0x104d3}, {0x104d8, 0x104fb}, {0x10570, 0x1057a}, {0x1057c, 0x1058a}, {0x1058c, 0x10592}, {0x10594, 0x10595}, {0x10597, 0x105a1}, {0x105a3, 0x105b1}, {0x105b3, 0x105b9}, {0x105bb, 0x105bc}, {0x10780, 0x10780}, {0x10783, 0x10785}, {0x10787, 0x107b0}, {0x107b2, 0x107ba}, {0x10c80, 0x10cb2}, {0x10cc0, 0x10cf2}, {0x10d50, 0x10d65}, {0x10d70, 0x10d85}, {0x118a0, 0x118df}, {0x16e40, 0x16e7f}, {0x16ea0, 0x16eb8}, {0x16ebb, 0x16ed3}, {0x1d400, 0x1d454}, {0x1d456, 0x1d49c}, {0x1d49e, 0x1d49f}, {0x1d4a2, 0x1d4a2}, {0x1d4a5, 0x1d4a6}, {0x1d4a9, 0x1d4ac}, {0x1d4ae, 0x1d4b9}, {0x1d4bb, 0x1d4bb}, {0x1d4bd, 0x1d4c3}, {0x1d4c5, 0x1d505}, {0x1d507, 0x1d50a}, {0x1d50d, 0x1d514}, {0x1d516, 0x1d51c}, {0x1d51e, 0x1d539}, {0x1d53b, 0x1d53e}, {0x1d540, 0x1d544}, {0x1d546, 0x1d546}, {0x1d54a, 0x1d550}, {0x1d552, 0x1d6a5}, {0x1d6a8, 0x1d6c0}, {0x1d6c2, 0x1d6da}, {0x1d6dc, 0x1d6fa}, {0x1d6fc, 0x1d714}, {0x1d716, 0x1d734}, {0x1d736, 0x1d74e}, {0x1d750, 0x1d76e}, {0x1d770, 0x1d788}, {0x1d78a, 0x1d7a8}, {0x1d7aa, 0x1d7c2}, {0x1d7c4, 0x1d7cb}, {0x1df00, 0x1df09}, {0x1df0b, 0x1df1e}, {0x1df25, 0x1df2a}, {0x1e030, 0x1e06d}, {0x1e900, 0x1e943}, {0x1f130, 0x1f149}, {0x1f150, 0x1f169}, {0x1f170, 0x1f189}};
constexpr Range kIgnorable[] = {{0x27, 0x27}, {0x2e, 0x2e}, {0x3a, 0x3a}, {0x5e, 0x5e}, {0x60, 0x60}, {0xa8, 0xa8}, {0xad, 0xad}, {0xaf, 0xaf}, {0xb4, 0xb4}, {0xb7, 0xb8}, {0x2b0, 0x36f}, {0x374, 0x375}, {0x37a, 0x37a}, {0x384, 0x385}, {0x387, 0x387}, {0x483, 0x489}, {0x559, 0x559}, {0x55f, 0x55f}, {0x591, 0x5bd}, {0x5bf, 0x5bf}, {0x5c1, 0x5c2}, {0x5c4, 0x5c5}, {0x5c7, 0x5c7}, {0x5f4, 0x5f4}, {0x600, 0x605}, {0x610, 0x61a}, {0x61c, 0x61c}, {0x640, 0x640}, {0x64b, 0x65f}, {0x670, 0x670}, {0x6d6, 0x6dd}, {0x6df, 0x6e8}, {0x6ea, 0x6ed}, {0x70f, 0x70f}, {0x711, 0x711}, {0x730, 0x74a}, {0x7a6, 0x7b0}, {0x7eb, 0x7f5}, {0x7fa, 0x7fa}, {0x7fd, 0x7fd}, {0x816, 0x82d}, {0x859, 0x85b}, {0x888, 0x888}, {0x890, 0x891}, {0x897, 0x89f}, {0x8c9, 0x902}, {0x93a, 0x93a}, {0x93c, 0x93c}, {0x941, 0x948}, {0x94d, 0x94d}, {0x951, 0x957}, {0x962, 0x963}, {0x971, 0x971}, {0x981, 0x981}, {0x9bc, 0x9bc}, {0x9c1, 0x9c4}, {0x9cd, 0x9cd}, {0x9e2, 0x9e3}, {0x9fe, 0x9fe}, {0xa01, 0xa02}, {0xa3c, 0xa3c}, {0xa41, 0xa42}, {0xa47, 0xa48}, {0xa4b, 0xa4d}, {0xa51, 0xa51}, {0xa70, 0xa71}, {0xa75, 0xa75}, {0xa81, 0xa82}, {0xabc, 0xabc}, {0xac1, 0xac5}, {0xac7, 0xac8}, {0xacd, 0xacd}, {0xae2, 0xae3}, {0xafa, 0xaff}, {0xb01, 0xb01}, {0xb3c, 0xb3c}, {0xb3f, 0xb3f}, {0xb41, 0xb44}, {0xb4d, 0xb4d}, {0xb55, 0xb56}, {0xb62, 0xb63}, {0xb82, 0xb82}, {0xbc0, 0xbc0}, {0xbcd, 0xbcd}, {0xc00, 0xc00}, {0xc04, 0xc04}, {0xc3c, 0xc3c}, {0xc3e, 0xc40}, {0xc46, 0xc48}, {0xc4a, 0xc4d}, {0xc55, 0xc56}, {0xc62, 0xc63}, {0xc81, 0xc81}, {0xcbc, 0xcbc}, {0xcbf, 0xcbf}, {0xcc6, 0xcc6}, {0xccc, 0xccd}, {0xce2, 0xce3}, {0xd00, 0xd01}, {0xd3b, 0xd3c}, {0xd41, 0xd44}, {0xd4d, 0xd4d}, {0xd62, 0xd63}, {0xd81, 0xd81}, {0xdca, 0xdca}, {0xdd2, 0xdd4}, {0xdd6, 0xdd6}, {0xe31, 0xe31}, {0xe34, 0xe3a}, {0xe46, 0xe4e}, {0xeb1, 0xeb1}, {0xeb4, 0xebc}, {0xec6, 0xec6}, {0xec8, 0xece}, {0xf18, 0xf19}, {0xf35, 0xf35}, {0xf37, 0xf37}, {0xf39, 0xf39}, {0xf71, 0xf7e}, {0xf80, 0xf84}, {0xf86, 0xf87}, {0xf8d, 0xf97}, {0xf99, 0xfbc}, {0xfc6, 0xfc6}, {0x102d, 0x1030}, {0x1032, 0x1037}, {0x1039, 0x103a}, {0x103d, 0x103e}, {0x1058, 0x1059}, {0x105e, 0x1060}, {0x1071, 0x1074}, {0x1082, 0x1082}, {0x1085, 0x1086}, {0x108d, 0x108d}, {0x109d, 0x109d}, {0x10fc, 0x10fc}, {0x135d, 0x135f}, {0x1712, 0x1714}, {0x1732, 0x1733}, {0x1752, 0x1753}, {0x1772, 0x1773}, {0x17b4, 0x17b5}, {0x17b7, 0x17bd}, {0x17c6, 0x17c6}, {0x17c9, 0x17d3}, {0x17d7, 0x17d7}, {0x17dd, 0x17dd}, {0x180b, 0x180f}, {0x1843, 0x1843}, {0x1885, 0x1886}, {0x18a9, 0x18a9}, {0x1920, 0x1922}, {0x1927, 0x1928}, {0x1932, 0x1932}, {0x1939, 0x193b}, {0x1a17, 0x1a18}, {0x1a1b, 0x1a1b}, {0x1a56, 0x1a56}, {0x1a58, 0x1a5e}, {0x1a60, 0x1a60}, {0x1a62, 0x1a62}, {0x1a65, 0x1a6c}, {0x1a73, 0x1a7c}, {0x1a7f, 0x1a7f}, {0x1aa7, 0x1aa7}, {0x1ab0, 0x1add}, {0x1ae0, 0x1aeb}, {0x1b00, 0x1b03}, {0x1b34, 0x1b34}, {0x1b36, 0x1b3a}, {0x1b3c, 0x1b3c}, {0x1b42, 0x1b42}, {0x1b6b, 0x1b73}, {0x1b80, 0x1b81}, {0x1ba2, 0x1ba5}, {0x1ba8, 0x1ba9}, {0x1bab, 0x1bad}, {0x1be6, 0x1be6}, {0x1be8, 0x1be9}, {0x1bed, 0x1bed}, {0x1bef, 0x1bf1}, {0x1c2c, 0x1c33}, {0x1c36, 0x1c37}, {0x1c78, 0x1c7d}, {0x1cd0, 0x1cd2}, {0x1cd4, 0x1ce0}, {0x1ce2, 0x1ce8}, {0x1ced, 0x1ced}, {0x1cf4, 0x1cf4}, {0x1cf8, 0x1cf9}, {0x1d2c, 0x1d6a}, {0x1d78, 0x1d78}, {0x1d9b, 0x1dff}, {0x1fbd, 0x1fbd}, {0x1fbf, 0x1fc1}, {0x1fcd, 0x1fcf}, {0x1fdd, 0x1fdf}, {0x1fed, 0x1fef}, {0x1ffd, 0x1ffe}, {0x200b, 0x200f}, {0x2018, 0x2019}, {0x2024, 0x2024}, {0x2027, 0x2027}, {0x202a, 0x202e}, {0x2060, 0x2064}, {0x2066, 0x206f}, {0x2071, 0x2071}, {0x207f, 0x207f}, {0x2090, 0x209c}, {0x20d0, 0x20f0}, {0x2c7c, 0x2c7d}, {0x2cef, 0x2cf1}, {0x2d6f, 0x2d6f}, {0x2d7f, 0x2d7f}, {0x2de0, 0x2dff}, {0x2e2f, 0x2e2f}, {0x3005, 0x3005}, {0x302a, 0x302d}, {0x3031, 0x3035}, {0x303b, 0x303b}, {0x3099, 0x309e}, {0x30fc, 0x30fe}, {0xa015, 0xa015}, {0xa4f8, 0xa4fd}, {0xa60c, 0xa60c}, {0xa66f, 0xa672}, {0xa674, 0xa67d}, {0xa67f, 0xa67f}, {0xa69c, 0xa69f}, {0xa6f0, 0xa6f1}, {0xa700, 0xa721}, {0xa770, 0xa770}, {0xa788, 0xa78a}, {0xa7f1, 0xa7f4}, {0xa7f8, 0xa7f9}, {0xa802, 0xa802}, {0xa806, 0xa806}, {0xa80b, 0xa80b}, {0xa825, 0xa826}, {0xa82c, 0xa82c}, {0xa8c4, 0xa8c5}, {0xa8e0, 0xa8f1}, {0xa8ff, 0xa8ff}, {0xa926, 0xa92d}, {0xa947, 0xa951}, {0xa980, 0xa982}, {0xa9b3, 0xa9b3}, {0xa9b6, 0xa9b9}, {0xa9bc, 0xa9bd}, {0xa9cf, 0xa9cf}, {0xa9e5, 0xa9e6}, {0xaa29, 0xaa2e}, {0xaa31, 0xaa32}, {0xaa35, 0xaa36}, {0xaa43, 0xaa43}, {0xaa4c, 0xaa4c}, {0xaa70, 0xaa70}, {0xaa7c, 0xaa7c}, {0xaab0, 0xaab0}, {0xaab2, 0xaab4}, {0xaab7, 0xaab8}, {0xaabe, 0xaabf}, {0xaac1, 0xaac1}, {0xaadd, 0xaadd}, {0xaaec, 0xaaed}, {0xaaf3, 0xaaf4}, {0xaaf6, 0xaaf6}, {0xab5b, 0xab5f}, {0xab69, 0xab6b}, {0xabe5, 0xabe5}, {0xabe8, 0xabe8}, {0xabed, 0xabed}, {0xfb1e, 0xfb1e}, {0xfbb2, 0xfbc2}, {0xfe00, 0xfe0f}, {0xfe13, 0xfe13}, {0xfe20, 0xfe2f}, {0xfe52, 0xfe52}, {0xfe55, 0xfe55}, {0xfeff, 0xfeff}, {0xff07, 0xff07}, {0xff0e, 0xff0e}, {0xff1a, 0xff1a}, {0xff3e, 0xff3e}, {0xff40, 0xff40}, {0xff70, 0xff70}, {0xff9e, 0xff9f}, {0xffe3, 0xffe3}, {0xfff9, 0xfffb}, {0x101fd, 0x101fd}, {0x102e0, 0x102e0}, {0x10376, 0x1037a}, {0x10780, 0x10785}, {0x10787, 0x107b0}, {0x107b2, 0x107ba}, {0x10a01, 0x10a03}, {0x10a05, 0x10a06}, {0x10a0c, 0x10a0f}, {0x10a38, 0x10a3a}, {0x10a3f, 0x10a3f}, {0x10ae5, 0x10ae6}, {0x10d24, 0x10d27}, {0x10d4e, 0x10d4e}, {0x10d69, 0x10d6d}, {0x10d6f, 0x10d6f}, {0x10eab, 0x10eac}, {0x10ec5, 0x10ec5}, {0x10efa, 0x10eff}, {0x10f46, 0x10f50}, {0x10f82, 0x10f85}, {0x11001, 0x11001}, {0x11038, 0x11046}, {0x11070, 0x11070}, {0x11073, 0x11074}, {0x1107f, 0x11081}, {0x110b3, 0x110b6}, {0x110b9, 0x110ba}, {0x110bd, 0x110bd}, {0x110c2, 0x110c2}, {0x110cd, 0x110cd}, {0x11100, 0x11102}, {0x11127, 0x1112b}, {0x1112d, 0x11134}, {0x11173, 0x11173}, {0x11180, 0x11181}, {0x111b6, 0x111be}, {0x111c9, 0x111cc}, {0x111cf, 0x111cf}, {0x1122f, 0x11231}, {0x11234, 0x11234}, {0x11236, 0x11237}, {0x1123e, 0x1123e}, {0x11241, 0x11241}, {0x112df, 0x112df}, {0x112e3, 0x112ea}, {0x11300, 0x11301}, {0x1133b, 0x1133c}, {0x11340, 0x11340}, {0x11366, 0x1136c}, {0x11370, 0x11374}, {0x113bb, 0x113c0}, {0x113ce, 0x113ce}, {0x113d0, 0x113d0}, {0x113d2, 0x113d2}, {0x113e1, 0x113e2}, {0x11438, 0x1143f}, {0x11442, 0x11444}, {0x11446, 0x11446}, {0x1145e, 0x1145e}, {0x114b3, 0x114b8}, {0x114ba, 0x114ba}, {0x114bf, 0x114c0}, {0x114c2, 0x114c3}, {0x115b2, 0x115b5}, {0x115bc, 0x115bd}, {0x115bf, 0x115c0}, {0x115dc, 0x115dd}, {0x11633, 0x1163a}, {0x1163d, 0x1163d}, {0x1163f, 0x11640}, {0x116ab, 0x116ab}, {0x116ad, 0x116ad}, {0x116b0, 0x116b5}, {0x116b7, 0x116b7}, {0x1171d, 0x1171d}, {0x1171f, 0x1171f}, {0x11722, 0x11725}, {0x11727, 0x1172b}, {0x1182f, 0x11837}, {0x11839, 0x1183a}, {0x1193b, 0x1193c}, {0x1193e, 0x1193e}, {0x11943, 0x11943}, {0x119d4, 0x119d7}, {0x119da, 0x119db}, {0x119e0, 0x119e0}, {0x11a01, 0x11a0a}, {0x11a33, 0x11a38}, {0x11a3b, 0x11a3e}, {0x11a47, 0x11a47}, {0x11a51, 0x11a56}, {0x11a59, 0x11a5b}, {0x11a8a, 0x11a96}, {0x11a98, 0x11a99}, {0x11b60, 0x11b60}, {0x11b62, 0x11b64}, {0x11b66, 0x11b66}, {0x11c30, 0x11c36}, {0x11c38, 0x11c3d}, {0x11c3f, 0x11c3f}, {0x11c92, 0x11ca7}, {0x11caa, 0x11cb0}, {0x11cb2, 0x11cb3}, {0x11cb5, 0x11cb6}, {0x11d31, 0x11d36}, {0x11d3a, 0x11d3a}, {0x11d3c, 0x11d3d}, {0x11d3f, 0x11d45}, {0x11d47, 0x11d47}, {0x11d90, 0x11d91}, {0x11d95, 0x11d95}, {0x11d97, 0x11d97}, {0x11dd9, 0x11dd9}, {0x11ef3, 0x11ef4}, {0x11f00, 0x11f01}, {0x11f36, 0x11f3a}, {0x11f40, 0x11f40}, {0x11f42, 0x11f42}, {0x11f5a, 0x11f5a}, {0x13430, 0x13440}, {0x13447, 0x13455}, {0x1611e, 0x16129}, {0x1612d, 0x1612f}, {0x16af0, 0x16af4}, {0x16b30, 0x16b36}, {0x16b40, 0x16b43}, {0x16d40, 0x16d42}, {0x16d6b, 0x16d6c}, {0x16f4f, 0x16f4f}, {0x16f8f, 0x16f9f}, {0x16fe0, 0x16fe1}, {0x16fe3, 0x16fe4}, {0x16ff2, 0x16ff3}, {0x1aff0, 0x1aff3}, {0x1aff5, 0x1affb}, {0x1affd, 0x1affe}, {0x1bc9d, 0x1bc9e}, {0x1bca0, 0x1bca3}, {0x1cf00, 0x1cf2d}, {0x1cf30, 0x1cf46}, {0x1d167, 0x1d169}, {0x1d173, 0x1d182}, {0x1d185, 0x1d18b}, {0x1d1aa, 0x1d1ad}, {0x1d242, 0x1d244}, {0x1da00, 0x1da36}, {0x1da3b, 0x1da6c}, {0x1da75, 0x1da75}, {0x1da84, 0x1da84}, {0x1da9b, 0x1da9f}, {0x1daa1, 0x1daaf}, {0x1e000, 0x1e006}, {0x1e008, 0x1e018}, {0x1e01b, 0x1e021}, {0x1e023, 0x1e024}, {0x1e026, 0x1e02a}, {0x1e030, 0x1e06d}, {0x1e08f, 0x1e08f}, {0x1e130, 0x1e13d}, {0x1e2ae, 0x1e2ae}, {0x1e2ec, 0x1e2ef}, {0x1e4eb, 0x1e4ef}, {0x1e5ee, 0x1e5ef}, {0x1e6e3, 0x1e6e3}, {0x1e6e6, 0x1e6e6}, {0x1e6ee, 0x1e6ef}, {0x1e6f5, 0x1e6f5}, {0x1e6ff, 0x1e6ff}, {0x1e8d0, 0x1e8d6}, {0x1e944, 0x1e94b}, {0x1f3fb, 0x1f3ff}, {0xe0001, 0xe0001}, {0xe0020, 0xe007f}, {0xe0100, 0xe01ef}};
template <size_t N> bool in(const Range (&table)[N], char32_t c) {
  size_t lo = 0, hi = N;
  while (lo < hi) {
    size_t mid = (lo + hi) / 2;
    if (c < table[mid].first)
      hi = mid;
    else if (c > table[mid].last)
      lo = mid + 1;
    else
      return true;
  }
  return false;
}
} // namespace

Text toLowerCase(const Text &s) {
  // Code points, so the context looks past surrogate pairs.
  std::vector<char32_t> cps;
  cps.reserve(s.size());
  for (size_t i = 0; i < s.size(); ++i) {
    char32_t c = s[i];
    if (c >= 0xD800 && c < 0xDC00 && i + 1 < s.size() && s[i + 1] >= 0xDC00 &&
        s[i + 1] < 0xE000) {
      c = 0x10000 + ((c - 0xD800) << 10) + (s[i + 1] - 0xDC00);
      ++i;
    }
    cps.push_back(c);
  }
  // SpecialCasing's Final_Sigma: a cased letter before (case-ignorables
  // skipped), and none after.
  auto finalSigma = [&](size_t i) {
    bool before = false;
    for (size_t j = i; j-- > 0;) {
      if (in(kIgnorable, cps[j]))
        continue;
      before = in(kCased, cps[j]);
      break;
    }
    if (!before)
      return false;
    for (size_t j = i + 1; j < cps.size(); ++j) {
      if (in(kIgnorable, cps[j]))
        continue;
      return !in(kCased, cps[j]);
    }
    return true;
  };
  Text out;
  out.reserve(s.size());
  for (size_t i = 0; i < cps.size(); ++i) {
    char32_t c = cps[i];
    // SpecialCasing: İ lowers to i and a combining dot above.
    if (c == 0x130) {
      out += u"i\u0307";
      continue;
    }
    if (c == 0x3A3 && finalSigma(i)) {
      out += u'\u03C2';
      continue;
    }
    append(out, lowerOf(c));
  }
  return out;
}

namespace {
bool upper(char16_t c) { return c >= u'A' && c <= u'Z'; }
bool lower(char16_t c) { return c >= u'a' && c <= u'z'; }
bool ascii(char16_t c) { return c >= u'0' && c <= u'9'; }
bool wordChar(char16_t c) { return upper(c) || lower(c) || ascii(c) || c == u'_'; }
// plugins/tokens TOKEN: /[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+|[^A-Za-z\d]/g, by
// hand (the first alternative backtracks off a hump's capital).
std::vector<Text> tokensOf(const Text &w) {
  std::vector<Text> out;
  for (size_t i = 0; i < w.size();) {
    size_t n = 0;
    while (i + n < w.size() && upper(w[i + n]))
      ++n;
    size_t take = 0;
    for (size_t k = n; k >= 1 && !take; --k)
      if (!(i + k < w.size() && lower(w[i + k])))
        take = k;
    if (!take) {
      size_t j = i + (upper(w[i]) ? 1 : 0);
      size_t e = j;
      while (e < w.size() && lower(w[e]))
        ++e;
      if (e > j)
        take = e - i;
    }
    if (!take && ascii(w[i])) {
      size_t e = i;
      while (e < w.size() && ascii(w[e]))
        ++e;
      take = e - i;
    }
    if (!take)
      take = 1; // [^A-Za-z\d]: one code unit
    out.push_back(w.substr(i, take));
    i += take;
  }
  if (out.empty())
    out.push_back(w);
  return out;
}
// plugins/tokens JOINED: /[a-z\d][A-Z]|[_/]|\w[.:-]\w/
bool joined(const Text &w) {
  for (size_t i = 0; i < w.size(); ++i) {
    if (w[i] == u'_' || w[i] == u'/')
      return true;
    if (i + 1 < w.size() && (lower(w[i]) || ascii(w[i])) && upper(w[i + 1]))
      return true;
    if (i + 2 < w.size() && wordChar(w[i]) &&
        (w[i + 1] == u'.' || w[i + 1] == u':' || w[i + 1] == u'-') &&
        wordChar(w[i + 2]))
      return true;
  }
  return false;
}
// In order, the old token each new one keeps, by index into `old` (-1: none).
std::vector<long> kept(const std::vector<Text> &old, const std::vector<Text> &next) {
  size_t from = 0;
  std::vector<long> out;
  for (auto &t : next) {
    long at = -1;
    for (size_t k = from; k < old.size(); ++k)
      if (old[k] == t) {
        at = static_cast<long>(k);
        break;
      }
    if (at >= 0)
      from = static_cast<size_t>(at) + 1;
    out.push_back(at);
  }
  return out;
}
} // namespace

SegmentPlugin Engine::tokensPlugin() {
  SegmentPlugin p;
  p.name = u"tokens";
  p.claim = joined;
  p.segment = [](const Text &w, const SegmentContext &ctx) {
    auto next = tokensOf(w);
    std::vector<Text> was;
    if (ctx.previous)
      for (auto &s : *ctx.previous)
        was.push_back(s.text);
    auto at = kept(was, next);
    Segments out;
    for (size_t i = 0; i < next.size(); ++i)
      out.push_back({at[i] >= 0 ? (*ctx.previous)[at[i]].id : ctx.id(next[i]),
                     next[i], {}});
    return out;
  };
  p.affinity = [](const Text &a, const Text &b) -> std::optional<double> {
    if (!joined(a) || !joined(b))
      return std::nullopt;
    auto x = tokensOf(a), y = tokensOf(b);
    auto k = kept(x, y);
    double n = double(std::count_if(k.begin(), k.end(), [](long v) { return v >= 0; }));
    return n / double(std::max(x.size(), y.size()));
  };
  return p;
}

SegmentPlugin Engine::wordsPlugin() {
  SegmentPlugin p;
  p.name = u"words";
  p.claim = [](const Text &) { return true; };
  p.segment = [](const Text &w, const SegmentContext &ctx) {
    return Segments{{ctx.id(w), w, {}}};
  };
  return p;
}

SegmentPlugin Engine::revealPlugin(const Text &name) {
  SegmentPlugin p;
  p.name = name;
  p.claim = [](const Text &) { return true; };
  p.segment = [](const Text &w, const SegmentContext &ctx) {
    Segments out;
    size_t i = 0;
    for (size_t at = 0; at < w.size(); ++i) {
      size_t n = (w[at] >= 0xD800 && w[at] <= 0xDBFF && at + 1 < w.size() &&
                  w[at + 1] >= 0xDC00 && w[at + 1] <= 0xDFFF)
                     ? 2
                     : 1;
      Text id = ctx.previous && i < ctx.previous->size() ? (*ctx.previous)[i].id
                                                         : ctx.id(std::nullopt);
      out.push_back({id, w.substr(at, n), {}});
      at += n;
    }
    return out;
  };
  p.affinity = [](const Text &, const Text &) { return std::optional<double>(1); };
  return p;
}

namespace {
// The list an Options names: classic's numbers when it names none.
const std::vector<SegmentPlugin> &active(const Options &o, Engine &engine,
                                         std::vector<SegmentPlugin> &classic) {
  if (o.plugins)
    return *o.plugins;
  classic = {engine.numbersPlugin()};
  return classic;
}
// upstream claimant(): the first plugin with segment() whose claim() takes it.
const SegmentPlugin *claimant(const std::vector<SegmentPlugin> &plugins,
                              const Text &word) {
  for (auto &p : plugins)
    if (p.segment && p.claim && p.claim(word))
      return &p;
  return nullptr;
}
} // namespace

// Upstream pluginIds(). Fresh IDs come from the engine's counter, so they never
// collide with an ID a box still carries from an earlier morph.
std::function<Text(const std::optional<Text> &)>
Engine::pluginIds(const SegmentPlugin &plugin, IdAllocator &alloc) {
  Text prefix = Text(u"\0p", 2) + plugin.name + Text(1, u'\0');
  return [this, prefix, &alloc](const std::optional<Text> &base) {
    if (!base)
      return alloc.take(mint(prefix));
    Text clean;
    for (auto c : *base)
      if (c != u'\0')
        clean += c;
    return alloc.take(prefix + clean);
  };
}

Segments Engine::faces(const Text &value, const Segments &previous) {
  if (value.empty())
    return {};
  SegmentPlugin plugin;
  plugin.name = u"roll";
  IdAllocator alloc;
  for (auto &s : previous)
    alloc.reserve(s.id);
  auto id = pluginIds(plugin, alloc);
  return {{id(std::nullopt), value, u"face"}};
}

Segments Engine::rows(const Text &value, const Segments &previous,
                      const std::vector<Text> &keys,
                      const std::map<Text, Text> &previousKeys) {
  SegmentPlugin plugin;
  plugin.name = u"rows";
  IdAllocator alloc;
  for (auto &s : previous)
    alloc.reserve(s.id);
  auto id = pluginIds(plugin, alloc);
  std::map<Text, Text> was;
  std::vector<Text> breaks;
  for (auto &s : previous) {
    if (s.kind == u"row") {
      auto k = previousKeys.find(s.id);
      was[k != previousKeys.end() ? k->second : s.text] = s.id;
    } else if (s.text == u"\n")
      breaks.push_back(s.id);
  }
  Segments out;
  size_t at = 0, i = 0;
  while (true) {
    size_t end = value.find(u'\n', at);
    Text line = value.substr(at, end == Text::npos ? Text::npos : end - at);
    if (i > 0)
      out.push_back({i - 1 < breaks.size() ? breaks[i - 1] : id(std::nullopt), u"\n", {}});
    Text key = i < keys.size() ? keys[i] : line;
    auto kept = was.find(key);
    Text rowId = kept != was.end() ? kept->second : id(std::nullopt);
    if (kept != was.end())
      was.erase(kept);
    out.push_back({rowId, line, u"row"});
    ++i;
    if (end == Text::npos)
      break;
    at = end + 1;
  }
  return out;
}

Segments Engine::segment(const Text &value, const Options &options) {
  if (!platform.segment)
    throw std::invalid_argument("platform segmentation callback required");
  std::vector<SegmentPlugin> classic;
  auto &plugins = active(options, *this, classic);
  bool letters = options.letters || std::any_of(plugins.begin(), plugins.end(),
                                                [](auto &p) { return p.letters; });
  IdAllocator alloc;
  Segments all;
  bool newlines = contains(value, u'\n'),
       byWord = !letters && (contains(value, u' ') || newlines);
  size_t start = 0;
  do {
    size_t end = value.find(u'\n', start);
    if (end == Text::npos)
      end = value.size();
    if (start > 0)
      all.push_back({alloc.take(u"newline-" + digits(start - 1)), u"\n", {}});
    Text line = value.substr(start, end - start);
    size_t offset = start;
    for (auto &part : platform.segment(line, byWord)) {
      if (part == u" ")
        all.push_back({alloc.take(u"space-" + digits(offset)), u"\u00a0", {}});
      else
        all.push_back(
            {alloc.take(alloc.has(part) ? part + u"-" + digits(offset) : part),
             part,
             {}});
      offset += part.size();
    }
    if (end == value.size())
      break;
    start = end + 1;
  } while (true);
  if (plugins.empty())
    return all;
  // upstream expandClaims: every word a plugin claims, re-cut by it.
  Segments result, run;
  auto flush = [&]() {
    Text word;
    for (auto &s : run)
      word += s.text;
    const SegmentPlugin *plugin = run.empty() ? nullptr : claimant(plugins, word);
    if (plugin) {
      SegmentContext ctx;
      ctx.split = [] { return Segments{}; };
      ctx.id = pluginIds(*plugin, alloc);
      auto segs = plugin->segment(word, ctx);
      result.insert(result.end(), segs.begin(), segs.end());
    } else
      result.insert(result.end(), run.begin(), run.end());
    run.clear();
  };
  for (auto &s : all)
    if (separator(s.text)) {
      flush();
      result.push_back(s);
    } else
      run.push_back(s);
  flush();
  return result;
}
Diff Engine::diff(const Segments &previous, const Text &value,
                  const Options &opt) {
  std::vector<SegmentPlugin> classic;
  auto &plugins = active(opt, *this, classic);
  // upstream diffSegments' combined options: letters if any says so, the first
  // fold, the smallest maxShift.
  bool letters = opt.letters;
  auto fold = opt.fold;
  double maxShift = opt.maxShift;
  for (auto &p : plugins) {
    letters = letters || p.letters;
    if (!fold && p.fold)
      fold = p.fold;
    maxShift = std::min(maxShift, p.maxShift);
  }
  auto claimOf = [&](const Text &w) { return claimant(plugins, w); };
  // NUL-prefixed, so a plugin's token can't equal a real word.
  auto token = [&](const Text &w) {
    auto *p = claimOf(w);
    return p ? Text(u"\0p", 2) + p->name + Text(1, u'\0') +
                   (p->token ? p->token(w) : w)
             : w;
  };
  auto old = groups(previous);
  // Text IDs are derived from the text and survive re-segmentation; minted
  // plugin IDs don't.
  bool involved =
      bool(fold) ||
      std::any_of(plugins.begin(), plugins.end(), [&](const SegmentPlugin &p) {
        return p.claim &&
               (!p.touches || p.touches(value) ||
                std::any_of(old.begin(), old.end(),
                            [&](auto &g) { return p.touches(g.word); }));
      });
  if (old.size() <= 1 && !contains(value, u' ') &&
      !contains(value, u'\u00a0') && !contains(value, u'\n') && !involved)
    return {segment(value, opt), {}};
  std::vector<Text> words;
  std::vector<std::vector<char16_t>> seps;
  std::vector<char16_t> pending;
  Text word;
  auto flushWord = [&]() {
    if (!word.empty()) {
      words.push_back(word);
      seps.push_back(pending);
      pending.clear();
      word.clear();
    }
  };
  for (auto c : value)
    if (c == u' ' || c == u'\u00a0' || c == u'\n') {
      flushWord();
      pending.push_back(c);
    } else
      word += c;
  flushWord();
  if (old.size() * words.size() > 1000000)
    return {segment(value, opt), {}};
  std::vector<Text> a, b;
  for (auto &g : old)
    a.push_back(token(g.word));
  for (auto &w : words)
    b.push_back(token(w));
  auto [ai, bi] = lcs(a, b);
  std::set<int> am(ai.begin(), ai.end()), bm(bi.begin(), bi.end());
  std::map<int, int> paired, morph;
  for (size_t k = 0; k < ai.size(); ++k)
    paired[bi[k]] = ai[k];
  std::vector<int> au, bu;
  for (int i = 0; i < static_cast<int>(old.size()); ++i)
    if (!am.count(i))
      au.push_back(i);
  for (int i = 0; i < static_cast<int>(words.size()); ++i)
    if (!bm.count(i))
      bu.push_back(i);
  std::set<int> exact;
  for (int ni : bu)
    for (int oi : au)
      if (!exact.count(oi) && b[ni] == a[oi]) {
        paired[ni] = oi;
        exact.insert(oi);
        break;
      }
  au.erase(std::remove_if(au.begin(), au.end(),
                          [&](int i) { return exact.count(i); }),
           au.end());
  bu.erase(std::remove_if(bu.begin(), bu.end(),
                          [&](int i) { return paired.count(i); }),
           bu.end());
  auto gaps = [](size_t count, const std::set<int> &matched) {
    std::vector<int> r;
    int n = 0;
    for (int i = 0; i < static_cast<int>(count); ++i) {
      r.push_back(n);
      if (matched.count(i))
        ++n;
    }
    return r;
  };
  auto ag = gaps(old.size(), am), bg = gaps(words.size(), bm);
  std::set<int> used;
  auto folded = [&](const Text &s) {
    auto r = chars(s);
    if (fold)
      for (auto &c : r)
        c = fold(c);
    return r;
  };
  // upstream pairAffinity: the first plugin with an opinion, else shared
  // characters.
  auto affinity = [&](const Text &x, const Text &y) {
    for (auto &p : plugins)
      if (p.affinity)
        if (auto v = p.affinity(x, y))
          return *v;
    if (x.empty() || y.empty())
      return 0.;
    return double(lcs(folded(x), folded(y)).first.size()) /
           std::max(x.size(), y.size());
  };
  if (au.size() * bu.size() <= 2500)
    for (int ni : bu) {
      int best = -1;
      double score = .4;
      for (int oi : au) {
        if (used.count(oi) || ag[oi] != bg[ni])
          continue;
        double sim = affinity(old[oi].word, words[ni]);
        if (sim > score) {
          score = sim;
          best = oi;
        }
      }
      if (best >= 0) {
        morph[ni] = best;
        used.insert(best);
      }
    }
  std::vector<size_t> starts;
  size_t at = 0;
  bool inWord = false;
  for (auto &s : previous) {
    bool sep = separator(s.text);
    if (!sep && !inWord)
      starts.push_back(at);
    inWord = !sep;
    at += s.text.size();
  }
  enum Mode { Fresh, Reuse, Morph, Claimed };
  struct Plan {
    Mode mode = Fresh;
    int oi = -1;
    const SegmentPlugin *plugin = nullptr;
  };
  std::vector<Plan> plans;
  at = 0;
  int claimedCount = 0;
  for (int ni = 0; ni < static_cast<int>(words.size()); ++ni) {
    at += seps[ni].size();
    int oi = paired.count(ni) ? paired[ni] : morph.count(ni) ? morph[ni] : -1;
    Plan p;
    if (oi >= 0) {
      p.oi = oi;
      if (std::abs(double(at) - double(starts.at(oi))) <= maxShift) {
        p.plugin = claimOf(words[ni]);
        p.mode = p.plugin ? Claimed : paired.count(ni) ? Reuse : Morph;
        if (p.mode == Claimed)
          ++claimedCount;
      }
    }
    plans.push_back(p);
    at += words[ni].size();
  }
  IdAllocator alloc;
  for (auto p : plans) {
    if (p.oi < 0)
      continue;
    if (p.mode != Fresh && p.mode != Reuse && old[p.oi].segments.size() == 1)
      continue;
    for (auto &s : old[p.oi].segments)
      alloc.reserve(s.id);
  }
  Diff result;
  std::set<Text> held;
  for (auto &s : previous)
    held.insert(s.id);
  std::map<int, Segments> cuts;
  auto cut = [&](int oi) -> const Segments & {
    if (!cuts.count(oi)) {
      Segments pieces;
      for (auto &s : old[oi].segments) {
        if (s.text.size() <= 1) {
          pieces.push_back(s);
          continue;
        }
        Segments split;
        for (size_t i = 0; i < s.text.size(); ++i)
          split.push_back({alloc.take(s.id + u":" + digits(i), held),
                           Text(1, s.text[i]),
                           {}});
        result.splits[s.id] = split;
        pieces.insert(pieces.end(), split.begin(), split.end());
      }
      cuts[oi] = pieces;
    }
    return cuts.at(oi);
  };
  for (auto p : plans)
    if (p.mode == Morph)
      cut(p.oi);
  at = 0;
  auto pushSeps = [&](const std::vector<char16_t> &ss) {
    for (auto c : ss) {
      result.segments.push_back(
          {alloc.take((c == u'\n' ? u"newline-" : u"space-") + digits(at)),
           Text(1, c == u'\n' ? c : u'\u00a0'),
           {}});
      ++at;
    }
  };
  for (size_t ni = 0; ni < words.size(); ++ni) {
    pushSeps(seps[ni]);
    auto p = plans[ni];
    auto &w = words[ni];
    Segments next;
    if (p.mode == Reuse)
      next = old[p.oi].segments;
    else if (p.mode == Claimed) {
      SegmentContext ctx;
      ctx.previous = &old[p.oi].segments;
      ctx.split = [&cut, oi = p.oi] { return cut(oi); };
      // Meaningless once a value holds several claimed words.
      if (claimedCount == 1 && opt.cursor)
        ctx.cursor = *opt.cursor - static_cast<int>(at);
      ctx.id = pluginIds(*p.plugin, alloc);
      next = p.plugin->segment(w, ctx);
    } else if (p.mode == Morph) {
      auto &pieces = cut(p.oi);
      auto [oi, ci] = lcs(folded(old[p.oi].word), folded(w));
      std::map<int, int> matches;
      for (size_t k = 0; k < ci.size(); ++k)
        if (oi[k] < static_cast<int>(pieces.size()))
          matches[ci[k]] = oi[k];
      for (int i = 0; i < static_cast<int>(w.size()); ++i)
        next.push_back({matches.count(i) ? pieces[matches[i]].id
                                         : alloc.take(w + u"~" + digits(i)),
                        Text(1, w[i]),
                        {}});
    } else if (auto *plugin = claimOf(w)) {
      SegmentContext ctx;
      ctx.split = [] { return Segments{}; };
      ctx.id = pluginIds(*plugin, alloc);
      next = plugin->segment(w, ctx);
    } else if (letters) {
      size_t ci = 0;
      for (auto &c : platform.segment(w, false))
        next.push_back({alloc.take(w + u"~" + digits(ci++)), c, {}});
    } else
      next.push_back({alloc.take(w), w, {}});
    result.segments.insert(result.segments.end(), next.begin(), next.end());
    at += w.size();
  }
  pushSeps(pending);
  return result;
}
} // namespace torph
