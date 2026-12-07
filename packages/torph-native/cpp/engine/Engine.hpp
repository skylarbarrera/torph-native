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
// UTF-16 deliberately preserves upstream JavaScript indices, including
// split("").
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
  // Return the contiguous ICU word/grapheme pieces, including whitespace.
  std::function<std::vector<Text>(const Text &, bool byWord)> segment;
  std::function<bool(char16_t)> currency;
  Text decimal = u".";
  // The locale's grouping separator (figure parts, counter's slides).
  Text group = u",";
};
// What a plugin's segment() is handed (upstream SegmentContext, plugin.ts).
struct SegmentContext {
  // The old word this one was paired with, as rendered; null for a fresh word.
  const Segments *previous = nullptr;
  // `previous` cut to one segment per character; the diff records the cut
  // (Diff::splits). A fresh word's is empty.
  std::function<Segments()> split;
  // Caret position within this word, when the value has a single claimed word.
  std::optional<int> cursor;
  // In the plugin's namespace ("\0p<name>\0"): a fresh ID with no base, else
  // one derived from it (upstream pluginIds).
  std::function<Text(const std::optional<Text> &base)> id;
};
// A plugin's segmentation, as upstream TorphPlugin has it (plugin.ts): the
// first plugin, in order, with `segment` whose `claim` takes a word cuts it.
// The rest combine across the list as upstream's diff does: letters if any
// plugin says so, the first fold, the smallest maxShift.
struct SegmentPlugin {
  // Namespaces its IDs and LCS tokens; no NUL.
  Text name;
  std::function<bool(const Text &)> claim;
  std::function<Segments(const Text &, const SegmentContext &)> segment;
  // LCS identity (claimed words only); empty: the word itself.
  std::function<Text(const Text &)> token;
  // 0–1, or none to defer to the next plugin, then to character similarity.
  // Asked of every pair, claimed or not.
  std::function<std::optional<double>(const Text &, const Text &)> affinity;
  // Whether a value could hold a word it claims (gates the diff's fast path);
  // empty: any value could.
  std::function<bool(const Text &)> touches;
  bool letters = false;
  std::function<Text(const Text &)> fold;
  double maxShift = std::numeric_limits<double>::infinity();
};
struct Options {
  // The segmentation plugins, in order. None given: classic's numbers (upstream
  // CLASSIC); empty: the engine alone, no word claimed.
  std::optional<std::vector<SegmentPlugin>> plugins;
  // The engine's own, combined with the plugins' as theirs are with each other.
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
// JavaScript's String.prototype.toLowerCase (locale-independent): every
// one-code-point mapping (tables generated from JavaScript, astral planes
// included), SpecialCasing's İ → "i̇" (two units) and its Final_Sigma context
// (Σ → ς after a cased letter with none following, case-ignorables skipped).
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
  // Instance-owned counter; keep this engine alive for the renderer's lifetime.
  // A new locale's segmentation and decimal separator (upstream `locale`): what
  // is shown stays, and the next change reads with it.
  void setPlatform(Platform p) { platform = std::move(p); }
  const Text &decimal() const { return platform.decimal; }
  const Text &group() const { return platform.group; }
  explicit Engine(Platform p, uint64_t firstId = 0)
      : platform(std::move(p)), nextId(firstId) {}
  Segments number(const Text &, const Segments &previous = {},
                  std::optional<int> cursor = {}, const Text &decimal = u".",
                  const std::function<Text()> &mintId = {});
  // odometer's segment(): `previous` is the figure's last segments.
  Segments wheels(const Text &, const Segments &previous, int trend,
                  const std::function<Text()> &mintId);
  // Classic's numbers (upstream plugins/numbers.ts): numeric words cut into
  // digit and symbol slots. Named "classic", as every look that spreads classic
  // claims figures here: their IDs keep one namespace.
  SegmentPlugin numbersPlugin();
  // The odometer's figures (classic's claim, cut as wheels: see wheels()); in
  // classic's namespace too, so a list's figures keep their IDs whichever claims.
  // `trend` 0 turns with the value, 1 always up, 2 always down.
  SegmentPlugin odometerPlugin(int trend);
  // upstream plugins/words: every word claimed and cut whole, so a changed word
  // swaps rather than morphing the letters it shares. No motion of its own.
  static SegmentPlugin wordsPlugin();
  // upstream plugins/reveal: every word claimed and cut into its characters
  // (code points), character i keeping the old word's i-th ID; any two words
  // pair (affinity 1), so each place keeps its box.
  static SegmentPlugin revealPlugin(const Text &name = u"reveal");
  // upstream plugins/tokens: identifiers and paths (a word with a camelCase
  // hump, "_" or "/", or a ".", ":" or "-" between word characters) are cut
  // into camelCase humps, acronyms, digit runs and single separators; a token
  // the old word had, in order, keeps its ID. Its affinity is the share of
  // tokens kept.
  static SegmentPlugin tokensPlugin();
  // upstream plugins/rows whole(): the whole value cut by lines, each line one
  // "row" segment known by its key, line breaks between. A row whose key the
  // previous value's rows had keeps that row's ID (taken once: a second line
  // with the same key is a new row; among old rows sharing a key the last
  // wins, as a Map built from them does); breaks keep the previous breaks' IDs
  // by position. `keys[i]` is line i's key and `previousKeys` the old rows'
  // (by ID); absent: the line itself.
  // upstream plugins/roll whole(): the whole value one "face" segment with a
  // fresh ID (in roll's namespace), so the old face leaves as the new one
  // arrives; an empty value none.
  Segments faces(const Text &value, const Segments &previous);
  Segments rows(const Text &value, const Segments &previous,
                const std::vector<Text> &keys = {},
                const std::map<Text, Text> &previousKeys = {});
  Segments segment(const Text &, const Options & = {});
  Diff diff(const Segments &, const Text &, const Options & = {});
};
} // namespace torph
