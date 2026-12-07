#pragma once
#include "Marks.hpp"
#include "Motion.hpp"

#include <limits>

namespace torph {
// Upstream ligate(): segments the font draws as one glyph share one box, with
// this ID ("\0l" then the parts' IDs, NUL-separated). The matcher never sees
// it.
Text joinedId(const Segments &parts);

// One member of a plugin list: "name?key=value&key=value". Values are
// percent-encoded (as encodeURIComponent), so "&", "|", "=", "?", "%" and ","
// survive in them; a list value is its encoded items joined by ",". A value
// with nothing encoded reads as itself ("fill?colors=7B61FF,3AD1FF").
struct Member {
  std::string name;
  std::map<std::string, std::string> options; // decoded keys, encoded values
  std::optional<std::string> value(const std::string &key) const;
  std::optional<std::vector<std::string>> list(const std::string &key) const;
};
Member parseMember(const std::string &);
// What the bridges write for a value or a list item (encodeURIComponent's
// unreserved set kept, every other UTF-8 byte as %XX).
std::string encodeOption(const std::string &);

// One plugin of a list as data: upstream TorphPlugin's composition fields
// (plugin.ts), dispatched as upstream's engine does (index.ts hook(),
// decorate(), claimRuns(); see hookOf, decorationsOf, claimRun).
struct PluginSpec {
  // A kind's hooks, each phase optional, and with them the kind's slot.
  struct Kind {
    std::optional<Hook> enter, persist, exit;
    // Its non-hook fields (slot, ink, wheel…). In `animate`, set only when the
    // override masks the kind as a slot (upstream animate.text.slot).
    std::optional<KindSpec> slot;
  };
  // Tweens that run alongside whichever hook moves a box (upstream decorate).
  struct Decoration {
    std::vector<Tween> enter, persist, exit;
  };
  // upstream runs: claims a wholly replaced run of at least `min` boxes; with
  // no hook for the side, the run goes back to its boxes' own hooks.
  struct Runs {
    size_t min = 0;
    bool enter = false, exit = false;
  };
  std::string name;
  // Kinds it emits; a kind's owner is the last plugin declaring it.
  std::map<Text, Kind> kinds;
  // Hooks for kinds it needn't own ("text" for plain text), phase by phase.
  std::map<Text, Kind> animate;
  // Per kind, or "*" for every kind.
  std::map<Text, Decoration> decorate;
  std::optional<Runs> runs;
  // Its segmentation; empty: it claims no word.
  std::function<SegmentPlugin(Engine &)> segmenter;
  // Plugin options, combined over the list as upstream combines them: letters
  // if any, the smallest maxShift, the first ease (spring or curve), the first
  // fold.
  bool letters = false;
  double maxShift = std::numeric_limits<double>::infinity();
  std::optional<SpringParams> spring;
  std::optional<std::pair<double, Curve>> ease;
  std::function<Text(const Text &)> fold;
  // What its hooks read when they move plain text in (Preset's fields of the
  // same names), taken from the plugin whose hook does.
  double stagger = 0, staggerSpan = .3;
  bool staggerByLine = false, placeSlide = false, prefixFade = false,
       prefixFadeWithFill = false, pointNudge = false, joinRuns = true;
  // C3 whole(): it cuts the whole value as rows (Engine::rows).
  bool rows = false;
  // C3 whole(): the value is one face (Engine::faces; roll).
  bool faces = false;
  // C7: its tween (countup: time, steps).
  std::optional<std::pair<double, int>> countup;
  // Its segmenter cuts figures as wheels (from the first plugin that segments).
  bool odometer = false;
  int odometerTrend = 0;
  // trend's flash (ARGB), from the first plugin with one.
  uint32_t tintUp = 0, tintDown = 0;
  // C8: neon's glow colour (ARGB; 0: the text's own) when `glows`, glitch's
  // split colours; the look takes them from the plugin that moves plain text,
  // else the first with any.
  bool glows = false;
  uint32_t glowColor = 0;
  std::optional<std::pair<uint32_t, uint32_t>> splitColors;
  // Takes its place in the list when the value's figure goes down.
  std::shared_ptr<const PluginSpec> whenDown;
  // from: a function: takes its place in the list for the side the platform's
  // function picks per change (Session::setSide).
  std::map<std::string, std::shared_ptr<const PluginSpec>> sides;
};
// One plugin member by name: the looks (classic, blur, slot, slot-down, wave,
// mask, odometer, counter, inflate, caseless, ripple, neon, glitch…),
// trend, words and tokens. Null for anything else.
std::optional<PluginSpec> pluginNamed(const std::string &member);
// Which plugin moves a box of `kind` in `phase` (upstream hook()): in list
// order, each plugin's animate[kind] hook, else its own kinds[kind] hook if it
// owns the kind; then the next plugin; none: the engine's own.
struct HookSource {
  const PluginSpec *plugin = nullptr; // null: the engine's own motion
  bool animate = false;               // from `animate`, else from `kinds`
};
HookSource hookOf(const std::vector<PluginSpec> &, const Text &kind, Phase);
// The decorations that run alongside (upstream decorate()), in order: each
// plugin's for the kind, then its "*".
std::vector<std::pair<const PluginSpec *, Text>>
decorationsOf(const std::vector<PluginSpec> &, const Text &kind, Phase);
// Who takes a wholly replaced run of `length` boxes (upstream claimRuns()):
// the first plugin claiming it. `moves`: it has a hook for the side, else the
// boxes move by their own hooks.
struct RunClaim {
  const PluginSpec *plugin = nullptr;
  bool moves = false;
};
RunClaim claimRun(const std::vector<PluginSpec> &, size_t length, Phase side);
// The list as one Preset: every kind's hooks per phase by hookOf with
// decorations appended, the options combined, the segmenters in order.
std::shared_ptr<const Preset> resolvePlugins(const std::vector<PluginSpec> &);

// A plugin list, "member|member|…" (see Member).
//   Looks (classic, blur, slot, slot-down, wave, mask, odometer, counter,
//   inflate, caseless, ripple), tokens,
//   trend and words compose as upstream torph's plugins do (resolvePlugins).
//   Every look spreads classic, so the last one in the list owns classic's
//   kinds, plain text's fade among them; a look that restyles text (blur,
//   slot, wave, mask, counter) does so with an override, which wins over
//   the owner unless an earlier plugin handles that phase. So [classic, wave]
//   and [wave, classic] both move text by wave; trend adds its flash.
//   Two roles torph-native adds sit beside them and never change what moves:
//     fill   a decoration: colors=RRGGBB,RRGGBB… fills the text left to right
//            (one colour: solid), replacing glyph colour; trend's flash isn't
//            drawn under it.
//     figure a marker: names ranges of the text (Marks.hpp).
// Any unknown member, or a fill with no colours, makes the whole list invalid.
struct Composition {
  std::shared_ptr<const Preset> look;
  std::vector<uint32_t> fill; // ARGB; empty: no fill
  bool trend = false;
  std::vector<std::string> markers;
  // Whether renderers fade what follows a figure's prefix (the look's, kept or
  // dropped under a fill as the look says).
  bool prefixFade() const {
    return look && look->prefixFade && (fill.empty() || look->prefixFadeWithFill);
  }
};
std::optional<Composition> composeNamed(const std::string &);
// The composed look alone (null for an invalid list).
std::shared_ptr<const Preset> presetNamed(const std::string &);

// One text view's morph: matching plus motion. Used serially on the renderer's
// animation thread; keep it alive while any of its segments are on screen.
//
// Per change: setText() matches the new value against what is shown and returns
// its segments in text order; the platform measures one box per segment (line
// breaks included, any geometry) and passes them to layout(); then it draws
// sample(now) every frame while active(now).
class Session {
public:
  // One box the transition moves: a segment, or several drawn as one (a run the
  // change leaves alone, or a ligature), covering segments()[first..last].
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
  // Upstream's runs (utils/ligature.ts): what a change leaves alone stays one
  // box. From rest the stretches that keep their order and text; mid-change
  // the runs already drawn whole that still hold. `runsBefore` are the same
  // runs in the previous segments, which then come back together too.
  using Ranges = std::vector<std::pair<size_t, size_t>>;
  Ranges runsAfter, runsBefore;
  std::map<Text, Segments> runParts; // each drawn run's segments
  // The last layout, per segment, before any joining (for the old side's runs).
  std::vector<Box> lastParts;
  std::vector<bool> lastJoins;
  Segments lastShown;
  uint32_t tintNow = 0;
  // Each shown row's key (rows' key option), by ID.
  std::map<Text, Text> keyOf;
  std::vector<Group> drawn;
  // The same value set again (a re-render): nothing changes, the boxes just
  // take the new geometry, as upstream's text would reflow.
  bool same = false;
  std::string side;

public:
  // Duration, easing, reduced motion and text metrics. `motion.preset` is
  // managed by setPreset().
  TransitionOptions motion;

  explicit Session(Platform);
  void setPreset(std::shared_ptr<const Preset>);
  // A whole plugin list: its look, decorations and markers.
  void setComposition(Composition);
  const Composition &composition() const { return composed; }
  // The marks of `text` by the composition's markers, in this session's locale.
  std::vector<Mark> marks(const Text &) const;
  // A new locale (see Engine::setPlatform): the morph carries on with it.
  void setPlatform(Platform p) { engine.setPlatform(std::move(p)); }
  const Preset &preset() const { return *look; }
  // mask's `from` as a function: the side the author's function picked for
  // the next change ("below", "above", "left", "right"; computed by the
  // platform, passed with the change). Empty: the look's own.
  void setSide(std::string s) { side = std::move(s); }
  // The tint colour the last change flashes (trend: by the way its figure
  // went; ARGB), 0 for none.
  uint32_t tint() const { return tintNow; }
  // `nowMs` says whether the change comes from rest (upstream's plain text,
  // where runs are found afresh) or mid-morph; without it, no runs are made.
  // `cursor`: the caret, for a single-number value (upstream cursorIndex).
  // `rowKeys`: rows' key option, line by line (computed by the platform with
  // the author's function, passed with the change; empty: each line is its
  // own key).
  const Segments &
  setText(const Text &, double nowMs = std::numeric_limits<double>::quiet_NaN(),
          std::optional<int> cursor = std::nullopt,
          const std::vector<Text> &rowKeys = {});
  const Segments &segments() const { return shown; }
  // Words the last setText() split into letters: word ID -> its letters.
  const std::map<Text, Segments> &splits() const { return split; }
  // Geometry for segments(), in the same order; their IDs, text and kinds are
  // taken from the session. For split words, `letters` gives each letter's box
  // inside its old word, in the old layout's coordinates (absent letters just
  // arrive). The first layout appears without motion.
  //
  // `joinsNext[i]` says segment i and i + 1 are drawn as one glyph (a ligature
  // or a joining script): they move as one box, IDed by joinedId(), whose
  // geometry is the union of theirs. Frames then carry that ID.
  void layout(std::vector<Box> geometry, double nowMs,
              const std::map<Text, Box> &letters = {},
              const std::vector<bool> &joinsNext = {});
  // What layout() drew, in order: frames carry these IDs.
  const std::vector<Group> &groups() const { return drawn; }
  std::vector<Frame> sample(double nowMs) const;
  bool active(double nowMs) const;
  // The whole view's offset (root effects: stamp's shake), px.
  std::pair<double, double> rootOffset(double nowMs) const { return transition.rootOffset(nowMs); }
  // C6: the substitute text each box shows while Frame::glyph is 1 (reveal's
  // old character until its half-turn), by group ID; set per change, for the
  // renderer to shape once.
  const std::map<Text, std::vector<Text>> &substitutes() const { return transition.substitutes(); }
  // C6 scramble's RNG (mulberry32), reseeded: the oracle and the goldens seed
  // upstream's Math.random the same way at the script's start.
  void seed(uint32_t s) { transition.seed(s); }
  // The keyframe effects the last layout started (goldens).
  const std::vector<EffectRecord> &effectsStarted() const {
    return transition.effectsStarted();
  }
};
} // namespace torph
