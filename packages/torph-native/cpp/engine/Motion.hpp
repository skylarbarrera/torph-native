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
// An effect's keyframe easing: parseEasing's, plus CSS steps(n[, position]).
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
// "spring(stiffness, damping[, mass[, precision]])": upstream's spring `ease`,
// which sets the duration too. Null for anything else.
std::optional<Spring> parseSpring(const std::string &);

struct AxisSample {
  double value, velocity;
  bool settled;
};
// Explicit monotonic time in milliseconds; no global clock, timers or threads.
class Axis {
  double from = 0, to = 0, startedAt = 0, duration = 0, delay = 0;
  Curve curve, renderedCurve;
  // Stacked (animateOver): the motion it started over, still running; its
  // value at each moment is this one's start (Web Animations' underlying
  // value for an implicit first keyframe).
  std::shared_ptr<const Axis> under;

public:
  explicit Axis(double value = 0);
  AxisSample sample(double nowMs) const;
  void animate(double fromValue, double target, double nowMs, double durationMs,
               Curve easing, double delayMs = 0);
  // Container sizing follows upstream momentum carry and same-target phase
  // reuse.
  void retarget(double target, double nowMs, double durationMs, Curve easing,
                bool carryMomentum = true, double sameTargetTolerance = .5);
  double target() const { return to; }
  // To `target` from whatever this axis shows meanwhile: a motion still
  // running carries on underneath (upstream's lone `offset: 1` keyframes over
  // an animation nobody cancelled); one at rest is just the start.
  void animateOver(double target, double nowMs, double durationMs, Curve easing,
                   double delayMs = 0);
  // Moves the whole run by k: start, target and every value between.
  void shift(double k);
};
// Upstream flip.ts findNearestAnchor: the nearest persisting neighbour by ID,
// searched backward then forward (or the reverse).
std::optional<Text> nearestAnchor(size_t index, const std::vector<Text> &ids,
                                  const std::set<Text> &persistent,
                                  bool backwardFirst = true);
// Upstream resolveExitingAnchors over IDs: each leaving ID's forward-first
// anchor among the IDs that stay. `ids` is the old in-flow order.
std::map<Text, std::optional<Text>> exitAnchors(const std::vector<Text> &ids,
                                                const std::set<Text> &leaving,
                                                const std::set<Text> &newIds);

struct Box {
  Segment segment;
  double x = 0, y = 0, width = 0, height = 0;
  // The advance of a "0" in this box's own style (counter's place slides,
  // its (a reference counting label) zero template), px; 0 when not measured.
  double zeroAdvance = 0;
};
enum class Phase { Enter, Persist, Exit };

// What a preset animates on a box, besides its layout position.
// Tint: how much of the change's tint colour the glyphs take (trend's flash), 0–1.
// Roll: how far a wheel has turned, in digits (see Frame::roll).
// Caret: typewriter's caret, a bar past the box's right edge (upstream's
// box-shadow 0.06em 0 0 0 currentColor), 0–1 as the shadow interpolates.
// RotateX, RotateY: C5's 3D turn, degrees with CSS's sign (rotateX + tips the
// top away), seen through the hook's Lens. ClipSides: C10, at 1 the box clips
// at its own four edges (upstream mask's sideways `clip-path: inset(0 0 0 0)`
// over the slot's inset(1px -100vw)).
// C8, upstream's text-shadow: Glow, neon's halo, the blur radius of its
// inner shadow (a length; the outer one's is 4 times it), GlowAlpha its alpha
// (1 for a glow, 0 for `none`, so a glow interpolates from none as CSS pads a
// shadow list with transparent ones), and Split, glitch's chromatic split:
// one tinted glyph copy that far right, the other as far left (a length).
enum class Channel { X, Y, Opacity, Scale, Rotate, Blur, ClipTop, ClipBottom, Tint, Roll, Caret, RotateX, RotateY, ClipSides, Glow, GlowAlpha, Split };
constexpr size_t kChannels = 17;
// A length relative to the text: px + em·fontSize + clear·lineClear +
// box·height. Opacity, scale, rotation (degrees) and clips (shares of the box)
// use `px`. In an Effect's keyframes, `delta` is a share of the box's layout
// move on the channel's axis (X, Y): upstream's hook context `delta`, which
// is old − new for a box that arrives or stays and new − old for one that
// leaves (it travels with its anchor).
struct Amount {
  double px = 0, em = 0, clear = 0, box = 0, delta = 0;
  // C10: a share of the box's width (upstream's translateX(100%)).
  double width = 0;
  // A CSS px length (an option such as squash's hop: "8px"), in the
  // platform's units by TransitionOptions::cssPx.
  double cssPx = 0;
};
// C5: how a hook's 3D turn is seen: CSS `perspective(d)` first in the
// transform list, about `transform-origin` (originX, originY shares of the box,
// originZ toward the viewer). Its X/Y offsets are inside it (translate after
// the perspective), so they foreshorten with the turn.
struct Lens {
  Amount perspective;
  double originX = .5, originY = .5;
  Amount originZ;
  // backface-visibility: hidden (roll's faces, flap's tiles): turned past
  // edge-on, the box isn't drawn.
  bool backfaceHidden = false;
};
// One channel's motion within a hook. An absent `from` starts where the channel
// is now; an absent `to` ends at rest (offsets, rotation, blur and clips 0;
// opacity and scale 1). Durations and delays are shares of the morph.
struct Tween {
  Channel channel;
  std::optional<Amount> from, to;
  double duration = 1, delay = 0;
  bool stagger = false; // delayed by the box's index among its side's boxes
  Curve curve;          // empty: the morph's ease
};
// C1, effect tracks: one `element.animate(keyframes, options)` of upstream's,
// as data, sampled with Web Animations semantics. Opt-in per hook, alongside
// its tweens; the Axis path is untouched.
enum class Fill { None, Backwards, Forwards, Both };
enum class Composite { Replace, Add };
// What it animates: the box (now), the root or a slot's mover (reserved).
enum class EffectTarget { Box, Root, Mover };
// C5: one function of a keyframe's `transform` list, in list order. The
// values are Amounts (lengths for translate; factors for scale and degrees
// for rotate and skewX in `px`); each adds `byIndex` times the effect's
// per-index factor (Effect::table, upstream's DRIFT and TILT tables).
struct TransformFn {
  enum class Kind { Translate, Scale, Rotate, SkewX } kind = Kind::Translate;
  Amount x, y;
  Amount xByIndex, yByIndex;
};
struct Keyframe {
  // Absent: spaced as Web Animations computes missing offsets.
  std::optional<double> offset;
  // The channels this keyframe sets. A channel absent from the first (or
  // last) keyframe that sets it is implicit there: its underlying value.
  std::vector<std::pair<Channel, Amount>> values;
  // To the next keyframe (per-interval easing); empty: linear.
  std::string easing;
};
struct Effect {
  EffectTarget target = EffectTarget::Box;
  std::vector<Keyframe> keyframes;
  // Over the whole iteration; empty: linear (or the morph's, below).
  std::string easing;
  // The morph's own ease (upstream ctx.ease), whatever it is.
  bool morphEase = false;
  // Scale as part of `transform` (`translate(…) scale(…)`), not the `scale`
  // property: the translation isn't scaled, and an interrupted box's scale is
  // read back with its transform (upstream's animateFrom, readDetached).
  bool transformScale = false;
  // Shares of the morph's duration, or ms when set.
  double duration = 1, delay = 0;
  std::optional<double> durationMs, delayMs;
  // Delayed by the box's index among its side's boxes (Preset::stagger).
  bool stagger = false;
  // C4, upstream ripple: delayed by its distance (UTF-16) from where the old
  // and new text first differ, `spread` of the duration per unit, the last
  // ring within half the duration.
  std::optional<double> ripple;
  // C4, typewriter: one keystroke (ms) per box in order, the last first when
  // `reverse` (its leaving text backspacing), and after every leaving box's
  // keystroke when `afterLeaving` (the new text types once the old is gone).
  std::optional<double> keystrokeMs;
  bool reverse = false, afterLeaving = false;
  // reveal: delayed by its place among the boxes its hook moves this change
  // (upstream's hook `index`, counted per phase, staying boxes too), this
  // share of the duration each.
  std::optional<double> placeDelay;
  // neon: delayed by (its index mod `first`) × `second` of the duration (its
  // tubes a little out of step with their neighbours).
  std::optional<std::pair<int, double>> indexCycle;
  // neon: started only when the box has a layout move (upstream's `x || y`).
  bool ifMoved = false;
  // C8 glitch: its keyframes are drawn afresh for every box from the seeded
  // RNG (Transition::seed) as upstream's frames() draws them, `cuts` sliced
  // frames and a clean last one; the keyframes here only name the channels.
  struct Glitch {
    int cuts = 7;
    bool leaving = false;
  };
  std::shared_ptr<const Glitch> glitch;
  // Upstream's plain `element.animate` (not ctx.animate): it starts from its
  // own first keyframe and cancels nothing, so a restarted box's earlier
  // effects run on under it (reveal's first half).
  bool plain = false;
  // Chained after the hook's previous effect (`finished.then`): a box
  // restarted before it begins never starts it (the morph's signal aborted).
  bool chained = false;
  // Once it begins it cancels the box's earlier effects (ctx.animate's
  // animateFrom; reveal's second half). Plain `element.animate` doesn't.
  bool cancels = false;
  Fill fill = Fill::None;
  Composite composite = Composite::Replace;
  // C5: per keyframe (index-aligned, may be shorter), the whole `transform`
  // as a function list (an empty list is `none`), interpolated as CSS
  // Transforms 2 does: function by function while the two lists' functions
  // match (the shorter padded with identities), the rest by 2D matrix
  // decomposition (Blink's). A keyframe with one must not set X, Y, Scale or
  // Rotate in its values.
  std::vector<std::optional<std::vector<TransformFn>>> transforms;
  // C5: the transform-origin its transform lists turn and scale about, shares
  // of the box (upstream squash's "50% 100%": the baseline), set in every
  // keyframe when `originSet`; otherwise the box's own (its centre). Either
  // way animateFrom writes the origin on screen into the first keyframe, and
  // transform-origin interpolates discretely.
  bool originSet = false;
  double originX = .5, originY = .5;
  // C4: per-index factors (index modulo their count) for TransformFn::byIndex.
  std::vector<double> table;
  // C4, smoke: delayed by index / max(1, count) of `spread` of the duration
  // (its side's boxes: arriving or leaving).
  std::optional<double> spread;
  // C4, squash: delayed by (index mod cycle.first) · cycle.second of the
  // duration (index: the box's hook index, a staying box's among staying).
  std::optional<std::pair<int, double>> cycle;
  // A delta share is of the move plus the box's on-screen translation when
  // the morph interrupted it (upstream's `delta.x + (from?.tx ?? 0)`).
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
  // The CSS properties it animates (bits: transform 1, scale 2, opacity 4,
  // filter 8, clip-path 16, colour 32, wheel 64).
  uint32_t props = 0;
};
struct Hook {
  // Whether the layout move (FLIP, anchored) applies on each axis.
  bool flipX = true, flipY = true;
  double flipDuration = 1;
  Curve flipCurve; // empty: the morph's ease
  // The layout move waits out the box's stagger, as upstream's plugins that
  // put the delta in the same staggered keyframes as the look (wave, blur).
  bool flipStagger = false;
  // Exit only: the channels whose motion the leaving box lasts out besides
  // its opacity (upstream removes it when the motion its hook returns ends:
  // classic's fade alone, mask's slide).
  std::vector<Channel> waits;
  // Its tweens with no `from` start over the channel's running motion instead
  // of where it is (Axis::animateOver): upstream's number exits don't cancel
  // the arrival still moving the digit.
  bool stacks = false;
  // Exit only: the box stays until the whole change settles, as upstream
  // removes a leaving box once every motion of the morph has finished (mask:
  // it leaves the mask long before the arriving text is in).
  bool lingers = false;
  std::vector<Tween> tweens;
  // C1: keyframe effects started with the hook. A box restarted by a later
  // morph has its effects cancelled: translation and opacity hold the pose
  // they reached (implicit starts read it), as upstream reads them back; any
  // other channel they drove snaps to its underlying value (upstream's
  // `scale` property is never read back); a leaving box with effects lasts until
  // they and its other motion end, and an ID that comes back while it leaves
  // arrives anew beside it (upstream makes a new element).
  std::vector<Effect> effects;
  // C6, persist only: the box shows its old text (`was`) until its first
  // effect ends, then its own (reveal's swap at the half-turn, upstream's
  // `finished.then`). The substitute is Transition::substitutes(); frames
  // carry only Frame::glyph.
  bool showsWas = false;
  // C6 programs: the glyphs a box shows on its way (upstream's textContent
  // writes on timers, frames or `finished.then`). The engine schedules them
  // at change time; frames carry only Frame::glyph.
  struct Glyphs {
    // lookalike: steps through look-alike glyphs, one per `rate` ms, `rate/2`
    // apart by place (enter: from the next of its family, a `rate` later).
    // flap: flips round the drum `set` from the old letter (a space when it
    // arrives), the last `flips` faces, each a turn (rotateX −90→0, ease-out,
    // additive) of duration/faces. scramble: random glyphs of `set` every
    // `rate` ms on the frame grid (TransitionOptions::frameMs), from its turn
    // (index · min(stagger, 0.5/(count−1)) of the duration) for `hold` of
    // the duration (enter: 0.5, then its own text; exit: from 0, its turn plus
    // 0.25, then it goes), drawing from the seeded RNG (Transition::seed).
    enum class Kind { Lookalike, Flap, Scramble } kind = Kind::Lookalike;
    Text set;
    std::vector<Text> families;
    double rate = 45, stagger = .08, hold = .5;
    int flips = 6;
  };
  std::shared_ptr<const Glyphs> glyphs;
  // Restarted, it cancels none of the box's running effects (they are plain
  // element.animate calls): only chained ones not yet begun go (reveal, flap).
  bool keepsEffects = false;
  // C5: the lens its turn is seen through; none: the box keeps the last one.
  std::optional<Lens> lens;
  // Persist only: when its move (the layout delta plus the on-screen
  // translation, upstream's `delta.x + from.tx`) is zero on both axes, the
  // hook returns nothing: the box is left as it is, its effects running on
  // (squash).
  bool stillNone = false;
  // C2, persist only: the hook when the box's text changed (upstream's hook
  // context `was` differs from its text); this one when it only moved.
  std::shared_ptr<const Hook> changed;
};
struct KindSpec {
  Hook enter, persist, exit;
  // Clipped to its line, plus the ink and a fade band (digits).
  bool slot = false;
  // The slot's edges fade over the band while its box moves. Upstream masks a
  // slot only while it is marked moving, which a hook gets by returning its
  // motion: mask's do, numbers' (classic's digits) don't.
  bool feather = false;
  // The glyphs whose ink a slot must clear (upstream KindSpec.ink); empty:
  // digits and their signs.
  Text ink;
  // How far inside its box a slot clips (upstream's inset(1px …); odometer's
  // wheels inset(0 …)), px.
  double slotInset = 1;
  // odometer: a digit that turns from the digit it was (0 when it arrives) to
  // its own, through every digit between, the way its kind says ("wheel-up"
  // counts up, the new digit rising from below).
  bool wheel = false;
  // counter's wheels: the digits a cap height apart plus
  // ceil(capHeight × wheelSpacing), seen through the digit's own ink grown by
  // a fading band above and below (Frame::rollSpacing). 0: one line
  // per digit, inside the slot (odometer).
  double wheelSpacing = 0;
  // The turn by the wheel's own digit: straight from the old digit to the new,
  // through the digits between with no wrap, the next digit up drawn above.
  // false: the way its kind says, wrapping (odometer).
  bool wheelByDigit = false;
  // An arriving digit turns from 0; false: it just arrives.
  bool wheelOnEnter = true;
};
// A look: per-kind hooks plus the matching options it needs. Kinds are the
// engine's segment kinds; "text" covers plain text.
struct Preset {
  std::string name;
  std::map<Text, KindSpec> kinds;
  std::optional<SpringParams> spring; // its own ease, which sets the duration
  bool letters = false;
  double maxShift = std::numeric_limits<double>::infinity();
  bool groups = true; // classic's replaced-run groups
  double stagger = 0; // share of the duration between staggered boxes
  // The most the stagger spreads a side's boxes over, as a share of the
  // duration: the step shrinks to fit (blur and wave 0.3, mask 0.25).
  double staggerSpan = .3;
  // Staggered by line (the line breaks before a box) instead of by box, each
  // line `stagger` after the last (mask's cascade: "line").
  bool staggerByLine = false;
  // from: "auto": when the value's first figure goes down, this look plays
  // instead (mask from above rather than below; upstream went()).
  std::shared_ptr<const Preset> whenDown;
  // from: a function (mask): the look per side the platform's function picks
  // for a change (Session::setSide); a side not listed plays this one.
  std::map<std::string, std::shared_ptr<const Preset>> sides;
  // trend: the tint a change flashes as its figure rises, or falls (ARGB; 0:
  // none). Session picks one per change (Session::tint).
  uint32_t tintUp = 0, tintDown = 0;
  // odometer: figures segment as wheels (Options::odometer), and when the
  // latest figure went down, whenDown plays (its places leave downwards).
  bool odometer = false;
  int odometerTrend = 0;
  // Its own duration and curve, whatever the morph's (counter: 350ms,
  // critically damped).
  std::optional<std::pair<double, Curve>> ease;
  // counter: a figure's new places come out from behind the prefix and
  // lost ones go back behind it (Session's enter and exit origins).
  bool placeSlide = false;
  // counter: while anything overlaps the figure's prefix (the
  // characters before its first digit), everything else is drawn faded in
  // from the middle of the prefix's last character over its right half
  // (renderers do this: it depends on ink).
  bool prefixFade = false;
  // ... and keeps it under a fill decoration (the label draws its masking
  // content without the prefix's edge: false).
  bool prefixFadeWithFill = false;
  // C8 (neon, glitch): the glow's colour (ARGB; 0: the text's own) and the
  // split's two colours (right, left), from the first plugin with any.
  uint32_t glowColor = 0;
  std::optional<std::pair<uint32_t, uint32_t>> splitColors;
  // counter: a figure's point right after a 7 is drawn 5pt left when it
  // is styled apart from the whole digits past 50pt (Marks.hpp pointNudges).
  bool pointNudge = false;
  // Upstream's runs: what a change leaves alone stays one box. false: every
  // segment is its own box (counter: each character an element).
  bool runs = true;
  // The segmentation plugins, in list order (Options::plugins), and the first
  // fold. None: classic's numbers, or odometer's wheels with `odometer`.
  std::optional<std::vector<std::function<SegmentPlugin(Engine &)>>> segmenters;
  std::function<Text(const Text &)> fold;
  // C3 whole(): the value is cut by lines as rows (Engine::rows), not diffed.
  bool rows = false;
  // C3 whole(): the value is one "face" segment, a new one each change
  // (Engine::faces; roll).
  bool faces = false;
  // C7: a new figure counts through the values between (countup's time in ms
  // and steps; see Tween.hpp). The platform plays the steps, each a change.
  std::optional<std::pair<double, int>> countup;
  const KindSpec &kind(const Text &) const;
  // The glyphs every slot kind's ink must clear, joined (upstream slotInk).
  Text slotInk() const;
  // The most blur any of its tweens reaches, in px (renderers size their
  // blur ladders by it; 0 means the look never blurs).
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
  // C10: from the left or right instead (overrides fromAbove): the text
  // slides its own width plus 0.2em, clipped at its box's edges too.
  bool fromLeft = false, fromRight = false;
  // C5: how far text tips back as it goes behind its line, degrees (0: flat,
  // no lens), through perspective(10em) about the edge nearest its place.
  double tilt = 0;
};
// What arrives comes into place from behind its line, and what leaves goes out
// of it, each box masked by its own line (tilt 0, from below or above).
Preset maskPreset(MaskOptions = {});
// What changes in a figure flashes `up` as it rises and `down` as it falls,
// then fades back to the text's colour (ARGB colours).
Preset trendPreset(uint32_t up = 0xFF4ADE80, uint32_t down = 0xFFFF6B6B);
// A host app's counting label (a reference counting label): mode 0 rolls each
// changed digit straight to its new one (.roll), 1 rolls with the value,
// wrapping (.rollFollowingValueDirection), 2 swaps them (.shift), 3 swaps the
// whole value with no motion (.none: the app's rapid chart scrub).
Preset counterPreset(int mode = 0);
// Its timing: UIKit's spring(duration:, dampingRatio: 1) over `ms`.
Curve criticallyDamped(double ms);
// Figures count like a car's odometer: each place turns through every digit
// between. `trend` 0 turns with the value, 1 always up, 2 always down; `exitUp`
// is the way leaving places go (the way the latest figure went).
Preset odometerPreset(int trend = 0, bool exitUp = true);

struct Frame {
  Box box; // its layout position, carrying the FLIP move
  double opacity;
  Phase phase;
  // Scale about (originX, originY), in the same local coordinates as the box.
  double scale = 1, originX = 0, originY = 0;
  // Applied in the box's own coordinates, after the layout position: an offset,
  // a rotation (degrees, about the box's centre), a blur radius (px) and clips
  // inset from its top and bottom (shares of its height), moving with it.
  double dx = 0, dy = 0, rotate = 0, blur = 0, clipTop = 0, clipBottom = 0;
  // Also clipped to its line band (see KindSpec::slot), its edges faded.
  bool slot = false, feather = false;
  // How much of the change's tint colour it takes (Session::tint), 0–1.
  double tint = 0;
  // A turning wheel (KindSpec::wheel): it shows the digits from rollFrom, one
  // per line height, rollDir +1 counting up (the next digit below) or -1 down,
  // turned `roll` of them so far (0 to rollSteps). rollSteps 0: not turning.
  double roll = 0;
  int rollFrom = 0, rollDir = 1, rollSteps = 0;
  // How far inside the slot's box it clips, px (KindSpec::slotInset).
  double slotInset = 1;
  // counter's wheels (KindSpec::wheelSpacing), signed: the digits a cap
  // height apart plus ceil(capHeight × |rollSpacing|) of the box's own font,
  // seen through its digit's ink grown by a fading band (the gap less a pixel,
  // or 0.8 of a gap past 30). Negative: counting up, the next digit sits above.
  // 0: one line per digit, next below, in the slot (odometer).
  double rollSpacing = 0;
  // typewriter's caret (Channel::Caret): 0 none; at 1 a bar 0.06em wide, the
  // box's height, just past its right edge, in the text's colour; between, the
  // bar that wide share and that alpha (the shadow interpolating from none).
  double caret = 0;
  // C5, a 3D turn (Channel::RotateX/RotateY, degrees, CSS's sign) seen through
  // `perspective` px (0: none) about (turnX, turnY) in the box's coordinates
  // (as originX) and turnZ px toward the viewer: a point p of the box goes to
  // turn + project(R·(p − turn) + (dx, dy, 0)), project dividing x, y by
  // 1 − z/perspective. With no turn and no perspective, nothing changes.
  double rotateX = 0, rotateY = 0, perspective = 0, turnX = 0, turnY = 0, turnZ = 0;
  // C10: 1 clips the box at its own edges, all four (Channel::ClipSides).
  double clipSides = 0;
  // C6: 0 draws the box's own text; k its k-th substitute (1-based;
  // Session::substitutes).
  int glyph = 0;
  // C5: 1 when the box's back isn't drawn (Lens::backfaceHidden): renderers
  // skip it while cos(rotateX)·cos(rotateY) < 0.
  int backfaceHidden = 0;
  // C5: a 2D linear transform (CSS matrix(ma, mb, mc, md, 0, 0): x' = ma·x +
  // mc·y, y' = mb·x + md·y) about (mOriginX, mOriginY), in the box's
  // coordinates (as turnX), applied first, inside everything above: a point p
  // of the box goes to mOrigin + M·(p − mOrigin), then the offset and the rest.
  // Skew, scaleX/scaleY and rotation in a transform list (smoke, squash).
  // Identity (1, 0, 0, 1): nothing changes.
  double ma = 1, mb = 0, mc = 0, md = 1, mOriginX = 0, mOriginY = 0;
  // C8 neon (Channel::Glow, GlowAlpha): a halo under the glyphs, two blurred
  // copies in Preset::glowColor at `glowAlpha` (times the box's opacity):
  // blur radii `glow` and 4 × `glow` px (CSS text-shadow blur radius, a
  // Gaussian of σ = radius / 2). 0: none.
  double glow = 0, glowAlpha = 0;
  // C8 glitch (Channel::Split): two glyph copies under the glyphs, in
  // Preset::splitColors, `split` px right and left, clipped with the box.
  // 0: none.
  double split = 0;
};
struct TransitionOptions {
  double durationMs = 400;
  Curve easing = *parseEasing("cubic-bezier(0.19, 1, 0.22, 1)");
  bool reducedMotion = false;
  // The look. A preset with its own spring replaces the duration and easing.
  std::shared_ptr<const Preset> preset;
  // Text metrics for preset lengths. lineClear > 0 is the clear a slot slides.
  // At 0 it is upstream's own rule, per change: one line's height plus the slot
  // padding, where a line is lineHeight, or with lineHeight 0 ("normal") the
  // new value's height over its line count (upstream's offsetHeight read; a
  // change that interrupts a running resize reads the held size there, which
  // this does not follow).
  double fontSize = 16, lineClear = 0, lineHeight = 0;
  // How far a slot's box reaches above and below its line (upstream's
  // padding-block). Upstream measures a box by its top edge, so a box that
  // turns into a slot, or out of one, starts its move slotTop off.
  double slotTop = 0, slotBottom = 0;
  // The paragraph runs right to left (upstream's root takes dir="auto"), so
  // its boxes hang from the right edge: every box rides the root's width as
  // it animates to the new value's, and the new value is measured while the
  // root still has the old width.
  bool rtl = false;
  // The advance of a "0", px, and of a "0" in the fraction's style
  // (counter's place slides).
  double digitWidth = 0, fractionDigitWidth = 0; // unused: Box::zeroAdvance
  // Goldens only: an interrupted box hands on its resting pose, not the one on
  // screen (the recorder's happy-dom reads rest mid-animation): its effects'
  // carried channels, and a leaving box's place (its layout rect).
  bool restPose = false;
  // C6 scramble: the frame grid its glyph writes land on (upstream's
  // requestAnimationFrame): frames at frameOrigin + k·frameMs.
  double frameMs = 1000. / 60, frameOrigin = 0;
  // A chained effect (`finished.then`) starts on the first frame at or past
  // the end of the one before, as a browser settles `finished` in its frame
  // update (the oracle's scripted clock); off: exactly at the end (goldens).
  bool chainFrames = false;
  // Device units per CSS px: lengths are in the platform's units (Android
  // px, iOS points) and a plugin option given in CSS px is scaled by this.
  double cssPx = 1;
  // Upstream starts a leaving slot (or a box a transform list scales) from its
  // offsets, whole CSS px: up to half a px off where the text drew it at rest.
  // Off: it leaves from its layout rect, where the resting text drew it.
  bool wholePixelExits = true;
};
// A morph's duration and curve, as the transition times its moves: the
// preset's own spring if it has one, else the options' (0 with reduced motion).
// Upstream's container resize shares them (transitionContainerSize).
std::pair<double, Curve> morphEase(const TransitionOptions &);
// The planner. Caller supplies measured target boxes in one local coordinate
// system, in text order, including a box for each line break (a segment whose
// text is "\n"; its geometry is ignored and it is never drawn).
//
// As upstream does, a new box starts offset by its nearest persisting
// neighbour's move (backward first), and a leaving box travels with its own
// (forward first). `exitTargets` overrides an exit's destination,
// `enterOrigins` an arrival's start.
// With a preset that groups, a run of at least `kGroupMin` adjacent boxes
// replaced whole moves as one shape (classic "groups"): it scales to/from 0.8
// about the run's centre and fades, instead of moving box by box.
class Transition {
public:
  // One effect started on a box, resolved.
  // C5: a resolved transform function (px, factors, degrees); Matrix holds
  // a whole 2D matrix (a, b, c, d, e, f), as animateFrom's on-screen pose.
  struct Fn {
    enum Kind { Translate, Scale, Rotate, SkewX, Matrix } kind = Translate;
    std::array<double, 6> v{};
  };
  // A 2D affine transform, CSS matrix(a, b, c, d, e, f).
  struct Affine {
    double a = 1, b = 0, c = 0, d = 1, e = 0, f = 0;
  };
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
    // C5: each key's transform list, resolved (Effect::transforms), aligned.
    std::vector<std::optional<std::vector<Fn>>> keyLists;
    uint32_t channels = 0; // every channel some key sets
    // The CSS properties it animates (bits; see Motion.cpp propsOf): upstream's
    // animateFrom cancels only the animations a new one overlaps.
    uint32_t props = 0;
    double end() const { return start + delay + duration; }
    // The channel's value over `underlying` at `now`; unchanged when the
    // effect has no say there (outside its fill, or not its channel).
    double apply(Channel, double underlying, double now) const;
    // C5: some key has a transform list; then the transform is applyList's,
    // about the origin originAt gives (shares of the box).
    bool lists = false;
    // Each key's transform-origin (shares), aligned with keys; none: unset.
    std::vector<std::optional<std::pair<double, double>>> keyOrigins;
    // Iteration progress (effect easing applied) at `now`; none: no say.
    std::optional<double> progress(double now) const;
    // The transform-origin at `now`, discretely, over the box's own centre.
    std::pair<double, double> originAt(double now) const;
    // Its transform over the underlying one at `now`; nullopt when it has no
    // say there.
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
    // C1: running effects, in composite order; with any, a scale is about the
    // box's own centre. `waits`: the channels (bits), and x/y (bits
    // kChannels, kChannels + 1), a leaving box also waits out.
    std::vector<Running> effects = {};
    bool centred = false;
    // Its translation is outside its scale (Effect::transformScale).
    bool unscaled = false;
    uint32_t waits = 0;
    // C5: the underlying 2D linear transform (a detached exit's inline
    // transform, readDetached's "rest of the transform"), about its centre.
    std::array<double, 4> base{1, 0, 0, 1};
    // C5: its lens, resolved (Lens; perspective 0: none).
    double perspective = 0, turnX = .5, turnY = .5, turnZ = 0;
    // A box restarted mid-turn eases its origin from the old lens's to the
    // new one's with its turn (upstream's animateFrom carries the
    // transform-origin on screen into the first keyframe).
    Axis turnXEase = Axis(.5), turnYEase = Axis(.5);
    bool backfaceHidden = false;
    // C6: the texts it shows instead (Frame::glyph k is subs[k − 1]), glyph0
    // from the change, then each (time, k) of `sched` in order (0: its own).
    std::vector<Text> subs = {};
    int glyph0 = 0;
    std::vector<std::pair<double, int>> sched = {};
  };
  // Whether anything but lingering exits still moves at `now`.
  bool moving(double now) const;
  // A leaving box whose motion is over (removed).
  bool gone(const Track &, double now) const;
  // The channel's value with the track's effects over its axis.
  double value(const Track &, Channel, double now) const;
  // C5: its whole transform (translation included) when an effect with a
  // transform list drives it, and the origin (shares) it is about.
  bool listed(const Track &) const;
  Affine transformOf(const Track &, double now, double &originX, double &originY) const;
  std::vector<EffectRecord> started;
  size_t reborn = 0;
  // C1 root target: effects on the whole view (stamp's shake), additive.
  std::vector<Running> rootEffects;
  // An emptied value holds the view's size for the morph's duration
  // (upstream holdContainerSize): the morph runs until then.
  double holdUntil = -std::numeric_limits<double>::infinity();
  std::map<Text, Track> tracks;
  std::vector<Text> order;
  // The last layout's IDs in text order, line breaks included.
  std::vector<Text> layout;
  std::set<Text> breaks;
  // The root's width, animating as upstream's container does, and the width
  // the tracks' x are laid out for. A right-to-left paragraph draws every box
  // offset by the difference.
  Axis width;
  double widthTarget = 0;
  bool rtl = false;

public:
  static constexpr size_t kGroupMin = 6;
  void reset(const std::vector<Box> &, const TransitionOptions & = {});
  // A word the matcher split into letters: each letter's ID maps to its word's
  // ID and to where the letter sat inside the old word (old layout
  // coordinates). The letters carry on from the word's current pose; the word
  // itself goes without an exit.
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
  // The whole view's offset at `nowMs` from root effects (stamp's shake), px:
  // renderers move the view, not its boxes.
  std::pair<double, double> rootOffset(double nowMs) const;
  // C6: each box's substitute text this change (Frame::glyph 1 draws it),
  // by ID; set at change time, never per frame.
  const std::map<Text, std::vector<Text>> &substitutes() const { return substituted; }
  // C6 scramble's draws: mulberry32 (as the goldens and the oracle seed
  // upstream's Math.random), one draw per non-space unit written.
  void seed(uint32_t s) {
    rng = s;
    pendingDraws.clear();
  }

private:
  std::map<Text, std::vector<Text>> substituted;
  uint32_t rng = 1;
  // Draws scheduled for frames still to come: (frame time, state before),
  // so an interruption rewinds the ones upstream never made.
  std::vector<std::pair<double, uint32_t>> pendingDraws;

public:
};
// Web Animations' computed keyframe offsets (missing ones spaced evenly).
std::vector<double> computedOffsets(const std::vector<std::optional<double>> &);
} // namespace torph
