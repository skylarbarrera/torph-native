#pragma once
#include "Engine.hpp"
#include <array>
#include <functional>
#include <memory>
#include <optional>
#include <set>

namespace torph {
using Curve = std::function<double(double)>;
std::optional<Curve> parseEasing(const std::string &);
// parseEasing plus CSS steps(n[, position]), for effect keyframes.
std::optional<Curve> parseEffectEasing(const std::string &);
double slopeAt(const Curve &, double progress);
struct CarriedCurve {
  Curve curve;
  double k;
};
CarriedCurve carry(const Curve &, double normalizedVelocity);
std::vector<double> sampleEasing(const Curve &, double durationMs);
struct SpringParams {
  double stiffness = 100, damping = 10, mass = 1, precision = .001;
};
struct Spring {
  double durationMs;
  std::vector<double> points;
  Curve curve;
};
Spring spring(SpringParams = {});
// Parses "spring(stiffness, damping[, mass[, precision]])", upstream's spring ease.
std::optional<Spring> parseSpring(const std::string &);

struct AxisSample {
  double value, velocity;
  bool settled;
};
// Time is passed in explicitly (ms); no global clock, timers or threads.
class Axis {
  double from = 0, to = 0, startedAt = 0, duration = 0, delay = 0;
  Curve curve, renderedCurve;
  // When stacked (animateOver), the still-running motion underneath; its value
  // is this one's start, like a Web Animations implicit first keyframe.
  std::shared_ptr<const Axis> under;

public:
  explicit Axis(double value = 0);
  AxisSample sample(double nowMs) const;
  void animate(double fromValue, double target, double nowMs, double durationMs,
               Curve easing, double delayMs = 0);
  // Follows upstream's momentum carry and same-target phase reuse.
  void retarget(double target, double nowMs, double durationMs, Curve easing,
                bool carryMomentum = true, double sameTargetTolerance = .5);
  double target() const { return to; }
  // Animates to `target` over any motion still running, which carries on underneath.
  void animateOver(double target, double nowMs, double durationMs, Curve easing,
                   double delayMs = 0);
  // Moves the whole run by k.
  void shift(double k);
};
// Upstream flip.ts findNearestAnchor.
std::optional<Text> nearestAnchor(size_t index, const std::vector<Text> &ids,
                                  const std::set<Text> &persistent,
                                  bool backwardFirst = true);
// Upstream resolveExitingAnchors over IDs. `ids` is the old in-flow order.
std::map<Text, std::optional<Text>> exitAnchors(const std::vector<Text> &ids,
                                                const std::set<Text> &leaving,
                                                const std::set<Text> &newIds);

struct Box {
  Segment segment;
  double x = 0, y = 0, width = 0, height = 0;
  // Advance of a "0" in this box's style, px (odometer place slides); 0 if unmeasured.
  double zeroAdvance = 0;
};
enum class Phase { Enter, Persist, Exit };

// What a preset animates on a box besides its layout position. Glow, GlowAlpha
// and Split model upstream's text-shadow (neon's halo, glitch's colour split).
enum class Channel { X, Y, Opacity, Scale, Rotate, Blur, ClipTop, ClipBottom, Tint, Roll, Caret, RotateX, RotateY, ClipSides, Glow, GlowAlpha, Split };
constexpr size_t kChannels = 17;
// A length relative to the text: px + em·fontSize + clear·lineClear + box·height.
// `delta` is a share of the box's layout move (upstream's hook context `delta`).
struct Amount {
  double px = 0, em = 0, clear = 0, box = 0, delta = 0;
  // Share of the box's width (upstream's translateX(100%)).
  double width = 0;
  // A CSS px length, scaled by TransitionOptions::cssPx.
  double cssPx = 0;
};
// CSS perspective(d) and transform-origin for a hook's 3D turn.
struct Lens {
  Amount perspective;
  double originX = .5, originY = .5;
  Amount originZ;
  // backface-visibility: hidden.
  bool backfaceHidden = false;
};
// One channel's motion within a hook. Absent `from` starts where the channel
// is; absent `to` ends at rest. Durations and delays are shares of the morph.
struct Tween {
  Channel channel;
  std::optional<Amount> from, to;
  double duration = 1, delay = 0;
  bool stagger = false; // delayed by the box's index among its side's boxes
  Curve curve;          // empty: the morph's ease
};
// One upstream `element.animate(keyframes, options)` call, as data, sampled
// with Web Animations semantics.
enum class Fill { None, Backwards, Forwards, Both };
enum class Composite { Replace, Add };
// Only Box is used so far.
enum class EffectTarget { Box, Root, Mover };
// One function of a keyframe's `transform` list. `byIndex` scales by the
// effect's per-index table (upstream's DRIFT and TILT tables).
struct TransformFn {
  enum class Kind { Translate, Scale, Rotate, SkewX } kind = Kind::Translate;
  Amount x, y;
  Amount xByIndex, yByIndex;
};
struct Keyframe {
  // Absent: spaced as Web Animations computes missing offsets.
  std::optional<double> offset;
  // A channel missing from its first or last keyframe uses its underlying value there.
  std::vector<std::pair<Channel, Amount>> values;
  // Easing to the next keyframe; empty: linear.
  std::string easing;
};
struct Effect {
  EffectTarget target = EffectTarget::Box;
  std::vector<Keyframe> keyframes;
  // Over the whole iteration; empty: linear.
  std::string easing;
  // Use the morph's own ease (upstream ctx.ease).
  bool morphEase = false;
  // Scale inside `transform` rather than the `scale` property, so the
  // translation isn't scaled and an interrupted scale is read back.
  bool transformScale = false;
  // Shares of the morph's duration, or ms when set.
  double duration = 1, delay = 0;
  std::optional<double> durationMs, delayMs;
  bool stagger = false;
  // Upstream ripple: delay by distance from the first difference, `spread` per unit.
  std::optional<double> ripple;
  // Typewriter: one keystroke (ms) per box; `reverse` backspaces, `afterLeaving`
  // waits for the old text to go.
  std::optional<double> keystrokeMs;
  bool reverse = false, afterLeaving = false;
  // Reveal: delay by the box's hook index, this share of the duration each.
  std::optional<double> placeDelay;
  // Neon: delay by (index mod first) × second of the duration.
  std::optional<std::pair<int, double>> indexCycle;
  // Neon: start only when the box moved (upstream's `x || y`).
  bool ifMoved = false;
  // Glitch: keyframes are redrawn per box from the seeded RNG as upstream's
  // frames() does; the keyframes here only name the channels.
  struct Glitch {
    int cuts = 7;
    bool leaving = false;
  };
  std::shared_ptr<const Glitch> glitch;
  // Plain `element.animate` (not ctx.animate): starts from its own first
  // keyframe and cancels nothing.
  bool plain = false;
  // Runs after the hook's previous effect (`finished.then`); a restart before
  // it begins drops it.
  bool chained = false;
  // On start, cancels the box's earlier effects (ctx.animate's animateFrom).
  bool cancels = false;
  Fill fill = Fill::None;
  Composite composite = Composite::Replace;
  // Per keyframe, the whole `transform` list, interpolated as CSS Transforms 2
  // (matching functions pairwise, the rest by matrix decomposition, as Blink).
  std::vector<std::optional<std::vector<TransformFn>>> transforms;
  // transform-origin for the lists, shares of the box, when `originSet`;
  // otherwise the box's centre.
  bool originSet = false;
  double originX = .5, originY = .5;
  // Per-index factors (index modulo their count) for TransformFn::byIndex.
  std::vector<double> table;
  // Smoke: delay by index / max(1, count) of `spread` of the duration.
  std::optional<double> spread;
  // Squash: delay by (index mod first) × second of the duration.
  std::optional<std::pair<int, double>> cycle;
  // Delta includes the box's on-screen translation (upstream's `delta.x + (from?.tx ?? 0)`).
  bool withFrom = false;
};
// What the last update started, for goldens (upstream's animate records).
struct EffectRecord {
  Text id, text;
  Phase phase;
  double delayMs, durationMs;
  std::string easing;
  Fill fill;
  Composite composite;
  std::vector<double> offsets; // computed
  size_t keyframes;
  // Bits: transform 1, scale 2, opacity 4, filter 8, clip-path 16, colour 32, wheel 64.
  uint32_t props = 0;
};
struct Hook {
  // Whether the layout move (FLIP, anchored) applies on each axis.
  bool flipX = true, flipY = true;
  double flipDuration = 1;
  Curve flipCurve; // empty: the morph's ease
  // The layout move waits out the box's stagger (wave, blur).
  bool flipStagger = false;
  // Exit only: channels the leaving box waits out besides opacity.
  std::vector<Channel> waits;
  // Tweens without `from` stack over the running motion instead of cancelling it.
  bool stacks = false;
  // Exit only: the box stays until the whole change settles (mask).
  bool lingers = false;
  std::vector<Tween> tweens;
  // Keyframe effects started with the hook. On restart they are cancelled:
  // translation and opacity hold their pose, other channels snap back.
  std::vector<Effect> effects;
  // Persist only: show the old text until the first effect ends (reveal).
  bool showsWas = false;
  // Glyph programs (upstream's textContent writes on timers), scheduled at
  // change time: lookalike, flap and scramble.
  struct Glyphs {
    enum class Kind { Lookalike, Flap, Scramble } kind = Kind::Lookalike;
    Text set;
    std::vector<Text> families;
    double rate = 45, stagger = .08, hold = .5;
    int flips = 6;
  };
  std::shared_ptr<const Glyphs> glyphs;
  // On restart, cancel only chained effects not yet begun (reveal, flap).
  bool keepsEffects = false;
  // None: the box keeps its last lens.
  std::optional<Lens> lens;
  // Persist only: with zero move on both axes the hook does nothing (squash).
  bool stillNone = false;
  // Persist only: the hook used when the box's text changed, not just moved.
  std::shared_ptr<const Hook> changed;
};
struct KindSpec {
  Hook enter, persist, exit;
  // Clipped to its line, plus the ink and a fade band (digits).
  bool slot = false;
  // Fade the slot's edges while the box moves (upstream masks only moving slots).
  bool feather = false;
  // Glyphs whose ink a slot must clear (upstream KindSpec.ink); empty: digits and signs.
  Text ink;
  // How far inside its box a slot clips, px (upstream's inset(1px …)).
  double slotInset = 1;
  // Odometer: a digit turns through every digit between old and new.
  bool wheel = false;
  // Odometer preset: extra spacing between wheel digits; 0: one line per digit.
  double wheelSpacing = 0;
  // Turn straight from old to new digit without wrapping.
  bool wheelByDigit = false;
  // An arriving digit turns from 0; false: it just arrives.
  bool wheelOnEnter = true;
};
// A look: per-kind hooks plus the options it needs. "text" covers plain text.
struct Preset {
  std::string name;
  std::map<Text, KindSpec> kinds;
  std::optional<SpringParams> spring; // its own ease, which sets the duration
  bool letters = false;
  double maxShift = std::numeric_limits<double>::infinity();
  bool groups = true; // classic's replaced-run groups
  double stagger = 0; // share of the duration between staggered boxes
  // The most the stagger spreads a side's boxes over, as a share of the duration.
  double staggerSpan = .3;
  // Stagger by line instead of by box (mask's "line" cascade).
  bool staggerByLine = false;
  // from: "auto": played instead when the figure goes down (upstream went()).
  std::shared_ptr<const Preset> whenDown;
  // from: a function: the look per side the platform picks (Session::setSide).
  std::map<std::string, std::shared_ptr<const Preset>> sides;
  // Trend tint colours (ARGB; 0: none).
  uint32_t tintUp = 0, tintDown = 0;
  // Figures segment as wheels; whenDown plays when the figure went down.
  bool odometer = false;
  int odometerTrend = 0;
  // Its own duration and curve, overriding the morph's.
  std::optional<std::pair<double, Curve>> ease;
  // New places slide out from behind the prefix and lost ones slide back.
  bool placeSlide = false;
  // Fade content that overlaps the figure's prefix (done by renderers: it depends on ink).
  bool prefixFade = false;
  // Keep the prefix fade under a fill decoration.
  bool prefixFadeWithFill = false;
  // Glow colour (ARGB; 0: the text's) and split colours (right, left).
  uint32_t glowColor = 0;
  std::optional<std::pair<uint32_t, uint32_t>> splitColors;
  // Nudge a point after a 7 left at large sizes (Marks.hpp pointNudges).
  bool pointNudge = false;
  // Unchanged runs stay one box; false: every segment is its own box.
  bool runs = true;
  // Segmentation plugins in order (Options::plugins) and the fold.
  std::optional<std::vector<std::function<SegmentPlugin(Engine &)>>> segmenters;
  std::function<Text(const Text &)> fold;
  // whole(): the value is cut into lines as rows (Engine::rows), not diffed.
  bool rows = false;
  // whole(): the value is one "face" segment, new each change (roll).
  bool faces = false;
  // Countup: (time ms, steps); the platform plays each step as a change.
  std::optional<std::pair<double, int>> countup;
  const KindSpec &kind(const Text &) const;
  // Upstream slotInk.
  Text slotInk() const;
  // The most blur any tween reaches, px; renderers size blur ladders by it.
  double maxBlur(double fontSize) const;
};
// torph's own look: fade, digit slots and replaced-run groups.
Preset classicPreset();
struct BlurOptions {
  double amountEm = .1, riseEm = .35, stagger = .15;
};
// Letter by letter, text rises into focus and blurs away upwards.
Preset blurPreset(BlurOptions = {});
// Each change rolls through a window the size of its box.
Preset slotPreset(bool up = true);
struct WaveOptions {
  double heightEm = .6, stagger = .12;
};
// Letter by letter, text drops in with a bounce and falls away.
Preset wavePreset(WaveOptions = {});
struct MaskOptions {
  double stagger = .04; // between words, a share of the duration
  bool lineCascade = false;
  bool letters = false;
  bool fromAbove = false;
  bool bounce = false;
  double clear = .25; // the head start leaving text gets, a share
  // Slide in from the side instead (overrides fromAbove).
  bool fromLeft = false, fromRight = false;
  // How far text tips back as it goes behind its line, degrees (0: flat).
  double tilt = 0;
};
// Text enters and leaves from behind its own line.
Preset maskPreset(MaskOptions = {});
// Changed figures flash `up` or `down` (ARGB), then fade back.
Preset trendPreset(uint32_t up = 0xFF4ADE80, uint32_t down = 0xFFFF6B6B);
// Counting label: mode 0 rolls each digit straight to its new one, 1 rolls
// with the value (wrapping), 2 swaps digits, 3 swaps the whole value.
Preset counterPreset(int mode = 0);
// UIKit's spring(duration:, dampingRatio: 1) over `ms`.
Curve criticallyDamped(double ms);
// Each place turns through every digit between. `trend` 0 follows the value,
// 1 always up, 2 always down; `exitUp` is the way leaving places go.
Preset odometerPreset(int trend = 0, bool exitUp = true);

struct Frame {
  Box box; // its layout position, carrying the FLIP move
  double opacity;
  Phase phase;
  // Scale about (originX, originY), in the box's local coordinates.
  double scale = 1, originX = 0, originY = 0;
  // In the box's own coordinates: offset, rotation (degrees, about the centre),
  // blur (px), and top/bottom clips (shares of its height).
  double dx = 0, dy = 0, rotate = 0, blur = 0, clipTop = 0, clipBottom = 0;
  bool slot = false, feather = false;
  double tint = 0;
  // A turning wheel: digits from rollFrom, rollDir +1 up or -1 down, `roll` of
  // rollSteps turned so far. rollSteps 0: not turning.
  double roll = 0;
  int rollFrom = 0, rollDir = 1, rollSteps = 0;
  double slotInset = 1;
  // Wheel spacing (KindSpec::wheelSpacing); negative means counting up, next digit above.
  double rollSpacing = 0;
  // Typewriter caret, 0–1; at 1 a 0.06em bar past the right edge.
  double caret = 0;
  // 3D turn (degrees, CSS sign) through `perspective` px (0: none) about
  // (turnX, turnY, turnZ). Projection divides x, y by 1 − z/perspective.
  double rotateX = 0, rotateY = 0, perspective = 0, turnX = 0, turnY = 0, turnZ = 0;
  // 1 clips the box at all four of its edges.
  double clipSides = 0;
  // 0: the box's own text; k: its k-th substitute (Transition::substitutes).
  int glyph = 0;
  // Renderers skip the box while cos(rotateX)·cos(rotateY) < 0.
  int backfaceHidden = 0;
  // 2D linear transform matrix(ma, mb, mc, md, 0, 0) about mOrigin, applied first.
  double ma = 1, mb = 0, mc = 0, md = 1, mOriginX = 0, mOriginY = 0;
  // Neon halo: blur radii `glow` and 4 × `glow` px at `glowAlpha`. 0: none.
  double glow = 0, glowAlpha = 0;
  // Glitch: two tinted copies `split` px right and left. 0: none.
  double split = 0;
};
struct TransitionOptions {
  double durationMs = 400;
  Curve easing = *parseEasing("cubic-bezier(0.19, 1, 0.22, 1)");
  bool reducedMotion = false;
  // A preset with its own spring replaces the duration and easing.
  std::shared_ptr<const Preset> preset;
  // Text metrics for preset lengths. lineClear 0 uses upstream's rule: one
  // line's height plus slot padding (lineHeight 0 means "normal").
  double fontSize = 16, lineClear = 0, lineHeight = 0;
  // Slot padding above and below the line (upstream's padding-block).
  double slotTop = 0, slotBottom = 0;
  // Right-to-left: boxes hang from the right edge and ride the root's width.
  bool rtl = false;
  double digitWidth = 0, fractionDigitWidth = 0; // unused: Box::zeroAdvance
  // Goldens only: an interrupted box hands on its resting pose, as the
  // happy-dom recorder reads it, not the one on screen.
  bool restPose = false;
  // Frame grid for scramble's glyph writes (upstream's requestAnimationFrame).
  double frameMs = 1000. / 60, frameOrigin = 0;
  // A chained effect starts on the next frame after the previous ends, as a
  // browser settles `finished`; off: exactly at the end (goldens).
  bool chainFrames = false;
  // Device units per CSS px (Android px, iOS points).
  double cssPx = 1;
  // Leaving slots start from whole CSS px offsets, as upstream does; off: from
  // the layout rect.
  bool wholePixelExits = true;
};
// The morph's duration and curve: the preset's spring if any, else the
// options' (0 with reduced motion). Shared with upstream's container resize.
std::pair<double, Curve> morphEase(const TransitionOptions &);
// The planner. Takes measured target boxes in text order, with a "\n" box for
// each line break. New boxes start offset by their nearest persisting
// neighbour's move (backward first); leaving boxes travel with theirs (forward
// first). With a grouping preset, a run of at least kGroupMin replaced boxes
// moves as one shape.
class Transition {
public:
  // A resolved transform function; Matrix holds a whole 2D matrix (a..f).
  struct Fn {
    enum Kind { Translate, Scale, Rotate, SkewX, Matrix } kind = Translate;
    std::array<double, 6> v{};
  };
  // CSS matrix(a, b, c, d, e, f).
  struct Affine {
    double a = 1, b = 0, c = 0, d = 1, e = 0, f = 0;
  };
  // One effect started on a box, resolved.
  struct Running {
    double start = 0, delay = 0, duration = 0;
    Curve easing; // empty: linear
    Fill fill = Fill::None;
    Composite composite = Composite::Replace;
    bool chained = false, cancels = false;
    struct Key {
      double offset;
      std::array<double, kChannels> value{};
      uint32_t has = 0; // bit per channel
      Curve easing;     // empty: linear
    };
    std::vector<Key> keys;
    std::vector<std::optional<std::vector<Fn>>> keyLists;
    uint32_t channels = 0; // every channel some key sets
    // CSS property bits (see propsOf): animateFrom cancels only overlapping animations.
    uint32_t props = 0;
    double end() const { return start + delay + duration; }
    // The channel's value over `underlying`; unchanged where the effect has no say.
    double apply(Channel, double underlying, double now) const;
    bool lists = false;
    std::vector<std::optional<std::pair<double, double>>> keyOrigins;
    // Iteration progress (easing applied); none: no say.
    std::optional<double> progress(double now) const;
    std::pair<double, double> originAt(double now) const;
    std::optional<Affine> applyList(const std::vector<Fn> &underlying, double now) const;
  };

private:
  struct Track {
    Box box;
    Axis x, y;
    std::array<Axis, kChannels> channel;
    Phase phase;
    double originX = 0, originY = 0;
    bool slot = false, feather = false, lingers = false;
    int rollFrom = 0, rollDir = 1, rollSteps = 0;
    double slotInset = 1, rollSpacing = 0;
    // Running effects in composite order. `waits` bits: channels, then x and y
    // at kChannels and kChannels + 1.
    std::vector<Running> effects = {};
    bool centred = false;
    bool unscaled = false;
    uint32_t waits = 0;
    // Underlying 2D linear transform (readDetached's "rest of the transform").
    std::array<double, 4> base{1, 0, 0, 1};
    double perspective = 0, turnX = .5, turnY = .5, turnZ = 0;
    // A restart mid-turn eases the origin across (upstream carries transform-origin).
    Axis turnXEase = Axis(.5), turnYEase = Axis(.5);
    bool backfaceHidden = false;
    // Substitute texts (glyph k is subs[k − 1]) and their schedule (time, k).
    std::vector<Text> subs = {};
    int glyph0 = 0;
    std::vector<std::pair<double, int>> sched = {};
  };
  // Whether anything but lingering exits still moves.
  bool moving(double now) const;
  bool gone(const Track &, double now) const;
  double value(const Track &, Channel, double now) const;
  bool listed(const Track &) const;
  Affine transformOf(const Track &, double now, double &originX, double &originY) const;
  std::vector<EffectRecord> started;
  size_t reborn = 0;
  // Effects on the whole view (stamp's shake), additive.
  std::vector<Running> rootEffects;
  // Upstream holdContainerSize: an emptied value holds the size for the morph.
  double holdUntil = -std::numeric_limits<double>::infinity();
  std::map<Text, Track> tracks;
  std::vector<Text> order;
  // The last layout's IDs in text order, line breaks included.
  std::vector<Text> layout;
  std::set<Text> breaks;
  // The root's animated width; RTL boxes are offset by its difference from widthTarget.
  Axis width;
  double widthTarget = 0;
  bool rtl = false;

public:
  static constexpr size_t kGroupMin = 6;
  void reset(const std::vector<Box> &, const TransitionOptions & = {});
  // Letter ID -> (word ID, letter's box in the old word). Letters continue
  // from the word's pose; the word leaves without an exit.
  using Splits = std::map<Text, std::pair<Text, Box>>;
  void update(const std::vector<Box> &, double nowMs,
              const TransitionOptions & = {},
              const std::map<Text, std::pair<double, double>> &exitTargets = {},
              const Splits &splits = {},
              const std::map<Text, std::pair<double, double>> &enterOrigins = {});
  std::vector<Frame> sample(double nowMs) const;
  bool active(double nowMs) const;
  // The effects the last update started (goldens).
  const std::vector<EffectRecord> &effectsStarted() const { return started; }
  // Whole-view offset from root effects; renderers move the view, not boxes.
  std::pair<double, double> rootOffset(double nowMs) const;
  // Each box's substitute texts this change, by ID.
  const std::map<Text, std::vector<Text>> &substitutes() const { return substituted; }
  // Seeds scramble's mulberry32 RNG (matching upstream's Math.random in goldens).
  void seed(uint32_t s) {
    rng = s;
    pendingDraws.clear();
  }

private:
  std::map<Text, std::vector<Text>> substituted;
  uint32_t rng = 1;
  // (frame time, state before) per future draw, so an interruption can rewind.
  std::vector<std::pair<double, uint32_t>> pendingDraws;

public:
};
// Web Animations' computed keyframe offsets (missing ones spaced evenly).
std::vector<double> computedOffsets(const std::vector<std::optional<double>> &);
} // namespace torph
