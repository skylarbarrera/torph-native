#pragma once
#include <cstdint>
#include <functional>
#include <limits>
#include <map>
#include <optional>
#include <set>
#include <string>
#include <vector>

namespace torph {
// UTF-16 on purpose, so indices match upstream JavaScript (including split("")).
using Text = std::u16string;
struct Segment {
  Text id, text, kind;
};
using Segments = std::vector<Segment>;
struct Diff {
  Segments segments;
  std::map<Text, Segments> splits;
};
struct Platform {
  // Contiguous ICU word or grapheme pieces, whitespace included.
  std::function<std::vector<Text>(const Text &, bool byWord)> segment;
  std::function<bool(char16_t)> currency;
  Text decimal = u".";
  // Locale grouping separator, used by the odometer preset's slides.
  Text group = u",";
};
// Upstream SegmentContext (plugin.ts).
struct SegmentContext {
  // The old word this one was paired with; null for a fresh word.
  const Segments *previous = nullptr;
  // `previous` cut to one segment per character (recorded in Diff::splits).
  std::function<Segments()> split;
  // Caret position, when the value has a single claimed word.
  std::optional<int> cursor;
  // Mints an ID in the plugin's namespace, derived from `base` if given
  // (upstream pluginIds).
  std::function<Text(const std::optional<Text> &base)> id;
};
// Upstream TorphPlugin (plugin.ts). The first plugin whose `claim` takes a
// word cuts it; letters, fold and maxShift combine across plugins as upstream.
struct SegmentPlugin {
  // Namespaces its IDs and LCS tokens; no NUL.
  Text name;
  std::function<bool(const Text &)> claim;
  std::function<Segments(const Text &, const SegmentContext &)> segment;
  // LCS identity for claimed words; empty means the word itself.
  std::function<Text(const Text &)> token;
  // 0–1, or none to defer to the next plugin, then character similarity.
  std::function<std::optional<double>(const Text &, const Text &)> affinity;
  // Whether a value could hold a claimed word (gates the diff's fast path).
  std::function<bool(const Text &)> touches;
  bool letters = false;
  std::function<Text(const Text &)> fold;
  double maxShift = std::numeric_limits<double>::infinity();
};
struct Options {
  // None given: classic's numbers (upstream CLASSIC). Empty: no plugins.
  std::optional<std::vector<SegmentPlugin>> plugins;
  bool letters = false;
  double maxShift = std::numeric_limits<double>::infinity();
  std::function<Text(const Text &)> fold;
  std::optional<int> cursor;
};
class IdAllocator {
  std::set<Text> used;

public:
  void reserve(const Text &id) { used.insert(id); }
  bool has(const Text &id) const { return used.count(id); }
  Text take(const Text &, const std::set<Text> &held = {});
};
// JavaScript's locale-independent String.prototype.toLowerCase, including
// SpecialCasing's İ and Final_Sigma.
Text toLowerCase(const Text &);
std::pair<std::vector<int>, std::vector<int>> lcs(const std::vector<Text> &,
                                                  const std::vector<Text> &);
class Engine {
  Platform platform;
  uint64_t nextId;
  Text mint(const Text &prefix);
  bool numeric(const Text &) const;
  std::function<Text(const std::optional<Text> &)>
  pluginIds(const SegmentPlugin &, IdAllocator &);

public:
  // IDs come from an instance counter, so keep one engine per renderer.
  // A new locale (upstream `locale`) applies from the next change on.
  void setPlatform(Platform p) { platform = std::move(p); }
  const Text &decimal() const { return platform.decimal; }
  const Text &group() const { return platform.group; }
  explicit Engine(Platform p, uint64_t firstId = 0)
      : platform(std::move(p)), nextId(firstId) {}
  Segments number(const Text &, const Segments &previous = {},
                  std::optional<int> cursor = {}, const Text &decimal = u".",
                  const std::function<Text()> &mintId = {});
  // The odometer's segment(); `previous` is the figure's last segments.
  Segments wheels(const Text &, const Segments &previous, int trend,
                  const std::function<Text()> &mintId);
  // Upstream plugins/numbers.ts. Named "classic" so figures keep one ID
  // namespace across every look built on classic.
  SegmentPlugin numbersPlugin();
  // Classic's claim cut as wheels, in classic's namespace. `trend`: 0 follows
  // the value, 1 always up, 2 always down.
  SegmentPlugin odometerPlugin(int trend);
  // Upstream plugins/words: each word cut whole, so a changed word swaps.
  static SegmentPlugin wordsPlugin();
  // Upstream plugins/reveal: words cut into code points, each keeping the old
  // word's ID at that position.
  static SegmentPlugin revealPlugin(const Text &name = u"reveal");
  // Upstream plugins/tokens: identifiers and paths cut into humps, acronyms,
  // digit runs and separators; affinity is the share of tokens kept.
  static SegmentPlugin tokensPlugin();
  // Upstream plugins/roll whole(): the value as one "face" with a fresh ID.
  Segments faces(const Text &value, const Segments &previous);
  // Upstream plugins/rows whole(): one "row" per line, matched by key (the
  // line itself if `keys` is empty). Among old rows sharing a key the last
  // wins, as a JS Map does.
  Segments rows(const Text &value, const Segments &previous,
                const std::vector<Text> &keys = {},
                const std::map<Text, Text> &previousKeys = {});
  Segments segment(const Text &, const Options & = {});
  Diff diff(const Segments &, const Text &, const Options & = {});
};
} // namespace torph
