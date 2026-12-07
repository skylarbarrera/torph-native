#import <UIKit/UIKit.h>

@class TorphTextLayout;

NS_ASSUME_NONNULL_BEGIN

/// One segment of the shown text, as the engine matched it.
@interface TorphMorphSegment : NSObject
@property (nonatomic, readonly, copy) NSString *identifier;
@property (nonatomic, readonly, copy) NSString *kind;
@property (nonatomic, readonly) NSRange characterRange;
@property (nonatomic, readonly) NSRange glyphRange;
/// Its rest box and its line, in the layout's coordinates.
@property (nonatomic, readonly) CGRect rect;
@property (nonatomic, readonly) CGRect lineRect;
@property (nonatomic, readonly) BOOL lineBreak;
/// The layout it was measured in, which draws it.
@property (nonatomic, readonly, strong) TorphTextLayout *layout;
@end

/// One segment's pose at a moment (see torph::Frame).
@interface TorphMorphFrame : NSObject
@property (nonatomic, readonly, copy) NSString *identifier;
/// Layout position (carrying the FLIP move) and size.
@property (nonatomic, readonly) CGRect box;
@property (nonatomic, readonly) CGFloat opacity, scale, originX, originY, dx, dy, rotate, blur, clipTop, clipBottom;
@property (nonatomic, readonly) BOOL slot;
/// The slot's edges fade over the band while it moves (a look whose hooks return their motion).
@property (nonatomic, readonly) BOOL feather;
/// How much of the change's tint colour it takes (trend), 0–1.
@property (nonatomic, readonly) CGFloat tint;
/// odometer: a turning wheel shows the digits from rollFrom, one per line, rollDir +1 counting up
/// (the next below) or -1 down, `roll` of them turned (0 to rollSteps). rollSteps 0: not turning.
@property (nonatomic, readonly) CGFloat roll;
@property (nonatomic, readonly) NSInteger rollFrom, rollDir, rollSteps;
/// How far inside the slot's box it clips, in points.
@property (nonatomic, readonly) CGFloat slotInset;
/// odometer: the wheel's gap between digits as a share of the cap height (negative: the next digit
/// sits above); 0: one line per digit.
@property (nonatomic, readonly) CGFloat rollSpacing;
/// typewriter's caret, 0–1: a bar 0.06em wide past the box's right edge, the box's height, in the
/// text's colour at that alpha (and that share of its width).
@property (nonatomic, readonly) CGFloat caret;
/// 3D turn: degrees with CSS's sign, seen through `perspective` points (0: none) about
/// (turnX, turnY) in box coordinates and turnZ toward the viewer.
@property (nonatomic, readonly) CGFloat rotateX, rotateY, perspective, turnX, turnY, turnZ;
/// 1 clips the box at its own four edges.
@property (nonatomic, readonly) CGFloat clipSides;
/// 1 draws the box's substitute text (see substitutes), 0 its own.
@property (nonatomic, readonly) NSInteger glyph;
/// 1 hides the box's back: skipped while cos(rotateX)·cos(rotateY) < 0.
@property (nonatomic, readonly) NSInteger backfaceHidden;
/// A 2D linear transform, CSS matrix(ma, mb, mc, md, 0, 0), about (mOriginX, mOriginY), applied
/// inside everything else (smoke's skew, squash's scale and lean). Identity is (1, 0, 0, 1).
@property (nonatomic, readonly) CGFloat ma, mb, mc, md, mOriginX, mOriginY;
/// neon: two blurred glyph copies in glowColor at `glowAlpha`, radii `glow` and 4 × `glow` points
/// (CSS text-shadow: σ = radius / 2). 0: none.
@property (nonatomic, readonly) CGFloat glow, glowAlpha;
/// glitch: two glyph copies in splitColors, `split` points right and left, clipped with the box. 0: none.
@property (nonatomic, readonly) CGFloat split;
/// 0 enter, 1 persist, 2 exit.
@property (nonatomic, readonly) NSInteger phase;
/// Testing only: see DEVELOPMENT.md.
+ (NSArray<TorphMorphFrame *> *)debugFrames;
/// Testing only: as debugFrames, with turnX and turnY swapped.
+ (NSArray<TorphMorphFrame *> *)debugFramesNegative:(BOOL)negative;
@end

/// The shared C++ engine (matching + motion) for one text view, with iOS segmentation and TextKit measuring.
/// Main thread only.
@interface TorphMorpher : NSObject
- (instancetype)initWithLocale:(NSLocale *)locale;
/// A new locale (words and numbers): what is shown stays, the next change reads with it.
- (void)setLocale:(NSLocale *)locale;
/// "classic", "blur", "slot", "slot-down" or "wave". NO for an unknown name.
- (BOOL)setPresetNamed:(NSString *)name;
/// The values `from` counts through to `to` under `preset` (countup), each `[value, atMs]`; empty if none.
+ (NSArray<NSArray *> *)tweenFrom:(NSString *)from to:(NSString *)to preset:(NSString *)preset;
/// The whole view's offset at `nowMs` from root effects (stamp's shake), points.
- (CGPoint)rootOffsetAtMs:(double)nowMs;
@property (nonatomic) double durationMs;
/// A CSS easing, or "spring(...)"; empty restores the default. NO for one the engine can't read.
- (BOOL)setEase:(NSString *)ease;
/// The last spring ease's own duration (upstream: a spring sets it), NaN for a curve.
@property (nonatomic, readonly) double springDurationMs;
@property (nonatomic) BOOL reducedMotion;
@property (nonatomic) double fontSize;
/// 0: upstream's own rule (a line plus the slot padding, per change).
@property (nonatomic) double lineClear;
/// Upstream's whole-pixel start for a leaving slot (on by default); off, it leaves from where the
/// resting text drew it.
@property (nonatomic) BOOL wholePixelExits;
/// How far a slot's box reaches past its line (upstream's padding-block), in points.
@property (nonatomic) double slotTop;
@property (nonatomic) double slotBottom;
/// The paragraph runs right to left (upstream's dir="auto"): boxes ride the root's width.
@property (nonatomic) BOOL rtl;
/// The advance of a "0", and of a "0" in the fraction's style, in points (counting label).
@property (nonatomic) double digitWidth;
@property (nonatomic) double fractionDigitWidth;
/// The colour the last change flashes (trend), or nil for none.
@property (nonatomic, readonly, nullable) UIColor *tintColor;
/// mask's `from` as a function: the side it picked for the next setText ("below", "above", "left",
/// "right"); nil: the look's own.
@property (nonatomic, copy, nullable) NSString *side;
/// Each box's substitutes this change (reveal, lookalike, scramble, flap), by identifier;
/// a frame's `glyph` k draws the k-th (1-based).
@property (nonatomic, readonly, copy) NSDictionary<NSString *, NSArray<NSString *> *> *substitutes;
/// Testing only: see DEVELOPMENT.md.
- (void)startScriptClockAt:(double)originMs;
/// The glyphs the look's slots must clear: the slot padding is measured on their ink.
@property (nonatomic, readonly, copy) NSString *slotInk;
/// Counting label: fade everything after the figure's prefix in from its middle while they overlap.
@property (nonatomic, readonly) BOOL prefixFade;
/// The fill decoration's colours (two or more: a gradient; one: solid); empty for none.
@property (nonatomic, readonly) NSArray<UIColor *> *fillColors;
/// The most blur the current look reaches, in px (0: it never blurs).
@property (nonatomic, readonly) double maxBlurPx;
/// neon's glow colour, or nil for the text's own.
@property (nonatomic, readonly, nullable) UIColor *glowColor;
/// glitch's two split colours (right copy, then left), or empty for none.
@property (nonatomic, readonly) NSArray<UIColor *> *splitColors;
/// Matches `text` (already laid out in `layout`) against what is shown, measures and plans the morph at `nowMs`.
/// The first call shows the text without motion.
- (NSArray<TorphMorphSegment *> *)setText:(NSString *)text layout:(TorphTextLayout *)layout nowMs:(double)nowMs;
/// As setText:layout:nowMs:, with the caret for a single-number value (upstream cursorIndex); -1 = none.
- (NSArray<TorphMorphSegment *> *)setText:(NSString *)text
                                   layout:(TorphTextLayout *)layout
                                    nowMs:(double)nowMs
                                   cursor:(NSInteger)cursor;
/// As setText:layout:nowMs:cursor:, with rows' keys for the text, line by line (nil: each line
/// is its own key).
- (NSArray<TorphMorphSegment *> *)setText:(NSString *)text
                                   layout:(TorphTextLayout *)layout
                                    nowMs:(double)nowMs
                                   cursor:(NSInteger)cursor
                                  rowKeys:(nullable NSArray<NSString *> *)rowKeys;
/// Letters of words the last setText split that leave: measured inside their old word, in the old layout.
@property (nonatomic, readonly, copy) NSArray<TorphMorphSegment *> *leavingLetters;
/// The change before the last one's own segments (before runs joined them), by ID: a run drawn
/// whole that the last change reopened draws its parts from these.
- (nullable TorphMorphSegment *)earlierSegmentWithIdentifier:(NSString *)identifier;
- (NSArray<TorphMorphFrame *> *)sampleAtMs:(double)nowMs;
- (BOOL)activeAtMs:(double)nowMs;
@end

NS_ASSUME_NONNULL_END
