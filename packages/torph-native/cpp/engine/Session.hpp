#pragma once
#include "Marks.hpp"
#include "Motion.hpp"

#include <limits>

namespace torph {
// Upstream ligate(): ID of segments the font draws as one glyph ("\0l" then the
// parts' IDs, NUL-separated).
Text joinedId(const Segments &parts);

// One plugin list member: "name?key=value&key=value". Values are
// percent-encoded; a list value is its encoded items joined by ",".
struct Member {
  std::string name;
  std::map<std::string, std::string> options; // decoded keys, encoded values
  std::optional<std::string> value(const std::string &key) const;
  std::optional<std::vector<std::string>> list(const std::string &key) const;
};
Member parseMember(const std::string &);
// Encodes an option value as encodeURIComponent does.
std::string encodeOption(const std::string &);

// One plugin as data. Mirrors upstream TorphPlugin (plugin.ts); dispatched like
// upstream index.ts hook(), decorate() and claimRuns().
struct PluginSpec {
  struct Kind {
    std::optional<Hook> enter, persist, exit;
    // In `animate`, set only when the override masks the kind as a slot
    // (upstream animate.text.slot).
    std::optional<KindSpec> slot;
  };
  // Upstream decorate: tweens that run alongside whichever hook moves a box.
  struct Decoration {
    std::vector<Tween> enter, persist, exit;
  };
  // Upstream runs: claims a wholly replaced run of at least `min` boxes; with
  // no hook for the side, the run falls back to its boxes' own hooks.
  struct Runs {
    size_t min = 0;
    bool enter = false, exit = false;
  };
  std::string name;
  // A kind's owner is the last plugin declaring it.
  std::map<Text, Kind> kinds;
  // Hooks for kinds it doesn't own ("text" for plain text).
  std::map<Text, Kind> animate;
  // Per kind, or "*" for every kind.
  std::map<Text, Decoration> decorate;
  std::optional<Runs> runs;
  std::function<SegmentPlugin(Engine &)> segmenter;
  // Combined over the list as upstream does: letters if any, the smallest
  // maxShift, the first ease, the first fold.
  bool letters = false;
  double maxShift = std::numeric_limits<double>::infinity();
  std::optional<SpringParams> spring;
  std::optional<std::pair<double, Curve>> ease;
  std::function<Text(const Text &)> fold;
  // Read from the plugin whose hook moves plain text.
  double stagger = 0, staggerSpan = .3;
  bool staggerByLine = false, placeSlide = false, prefixFade = false,
       prefixFadeWithFill = false, pointNudge = false, joinRuns = true;
  // Cuts the whole value as rows (Engine::rows).
  bool rows = false;
  // The whole value is one face (Engine::faces).
  bool faces = false;
  // countup's tween: time, steps.
  std::optional<std::pair<double, int>> countup;
  bool odometer = false;
  int odometerTrend = 0;
  // trend's flash colours (ARGB).
  uint32_t tintUp = 0, tintDown = 0;
  // neon's glow colour (ARGB; 0 uses the text colour) and glitch's split
  // colours, taken from the plugin that moves plain text, else the first.
  bool glows = false;
  uint32_t glowColor = 0;
  std::optional<std::pair<uint32_t, uint32_t>> splitColors;
  // Replaces this plugin when the value's figure goes down.
  std::shared_ptr<const PluginSpec> whenDown;
  // Per side picked by the platform's `from` function (Session::setSide).
  std::map<std::string, std::shared_ptr<const PluginSpec>> sides;
};
// A plugin member by name, or nullopt if unknown.
std::optional<PluginSpec> pluginNamed(const std::string &member);
// Upstream hook(): the first plugin with an animate[kind] hook, else one owning
// the kind; none means the engine's own motion.
struct HookSource {
  const PluginSpec *plugin = nullptr; // null: the engine's own motion
  bool animate = false;               // from `animate`, else from `kinds`
};
HookSource hookOf(const std::vector<PluginSpec> &, const Text &kind, Phase);
// Upstream decorate(): each plugin's decorations for the kind, then its "*".
std::vector<std::pair<const PluginSpec *, Text>>
decorationsOf(const std::vector<PluginSpec> &, const Text &kind, Phase);
// Upstream claimRuns(): the first plugin claiming a replaced run. `moves` is
// false when it has no hook for the side.
struct RunClaim {
  const PluginSpec *plugin = nullptr;
  bool moves = false;
};
RunClaim claimRun(const std::vector<PluginSpec> &, size_t length, Phase side);
// Upstream resolvePlugins(): the list folded into one Preset.
std::shared_ptr<const Preset> resolvePlugins(const std::vector<PluginSpec> &);

// A plugin list, "member|member|…". Looks, tokens, trend and words compose as
// upstream plugins do. Two extra roles never change what moves:
//   fill   colors=RRGGBB,… fills the text left to right, replacing glyph colour.
//   figure a marker naming ranges of the text (Marks.hpp).
// Any unknown member, or a fill with no colours, makes the list invalid.
struct Composition {
  std::shared_ptr<const Preset> look;
  std::vector<uint32_t> fill; // ARGB; empty: no fill
  bool trend = false;
  std::vector<std::string> markers;
  // Whether renderers fade what follows a figure's prefix.
  bool prefixFade() const {
    return look && look->prefixFade && (fill.empty() || look->prefixFadeWithFill);
  }
};
std::optional<Composition> composeNamed(const std::string &);
// The composed look alone (null for an invalid list).
std::shared_ptr<const Preset> presetNamed(const std::string &);

// One text view's morph: matching plus motion. Not thread-safe; keep it alive
// while any of its segments are on screen.
//
// Per change: setText(), then layout() with one measured box per segment, then
// sample(now) every frame while active(now).
class Session {
public:
  // One drawn box: a segment, or several drawn as one (an unchanged run or a
  // ligature), covering segments()[first..last].
  struct Group {
    Text id, text, kind;
    size_t first = 0, last = 0;
  };

private:
  Engine engine;
  Transition transition;
  Segments shown;
  Composition composed;
  std::map<Text, Segments> split; // the last change's words split into letters
  bool laidOut = false;
  std::shared_ptr<const Preset> look;
  // Upstream utils/ligature.ts: what a change leaves alone stays one box.
  // `runsBefore` are the same runs in the previous segments.
  using Ranges = std::vector<std::pair<size_t, size_t>>;
  Ranges runsAfter, runsBefore;
  std::map<Text, Segments> runParts; // each drawn run's segments
  // The last layout per segment, before joining (for the old side's runs).
  std::vector<Box> lastParts;
  std::vector<bool> lastJoins;
  Segments lastShown;
  uint32_t tintNow = 0;
  // Each shown row's key, by ID.
  std::map<Text, Text> keyOf;
  std::vector<Group> drawn;
  // Same value set again: boxes just take the new geometry.
  bool same = false;
  std::string side;

public:
  // `motion.preset` is managed by setPreset().
  TransitionOptions motion;

  explicit Session(Platform);
  void setPreset(std::shared_ptr<const Preset>);
  void setComposition(Composition);
  const Composition &composition() const { return composed; }
  // The marks of `text` by the composition's markers.
  std::vector<Mark> marks(const Text &) const;
  void setPlatform(Platform p) { engine.setPlatform(std::move(p)); }
  const Preset &preset() const { return *look; }
  // mask's `from` side for the next change ("below", "above", "left",
  // "right"); empty uses the look's own.
  void setSide(std::string s) { side = std::move(s); }
  // trend's flash colour for the last change (ARGB), 0 for none.
  uint32_t tint() const { return tintNow; }
  // `nowMs` tells a change from rest (runs found afresh) from one mid-morph;
  // NaN makes no runs. `cursor` is upstream cursorIndex. `rowKeys` are the
  // rows' keys line by line (empty: each line is its own key).
  const Segments &
  setText(const Text &, double nowMs = std::numeric_limits<double>::quiet_NaN(),
          std::optional<int> cursor = std::nullopt,
          const std::vector<Text> &rowKeys = {});
  const Segments &segments() const { return shown; }
  // Words the last setText() split into letters: word ID -> its letters.
  const std::map<Text, Segments> &splits() const { return split; }
  // Geometry for segments(), in order. `letters` gives each split letter's box
  // inside its old word, in old-layout coordinates. The first layout is static.
  //
  // `joinsNext[i]` draws segments i and i + 1 as one glyph, IDed by joinedId().
  void layout(std::vector<Box> geometry, double nowMs,
              const std::map<Text, Box> &letters = {},
              const std::vector<bool> &joinsNext = {});
  // What layout() drew, in order: frames carry these IDs.
  const std::vector<Group> &groups() const { return drawn; }
  std::vector<Frame> sample(double nowMs) const;
  bool active(double nowMs) const;
  // The whole view's offset in px (e.g. stamp's shake).
  std::pair<double, double> rootOffset(double nowMs) const { return transition.rootOffset(nowMs); }
  // Text each box shows while Frame::glyph is 1 (e.g. reveal's old character),
  // by group ID.
  const std::map<Text, std::vector<Text>> &substitutes() const { return transition.substitutes(); }
  // Reseeds scramble's RNG (mulberry32) so runs are reproducible.
  void seed(uint32_t s) { transition.seed(s); }
  // The keyframe effects the last layout started (for tests).
  const std::vector<EffectRecord> &effectsStarted() const {
    return transition.effectsStarted();
  }
};
} // namespace torph
