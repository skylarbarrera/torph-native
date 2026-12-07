#import "TorphMorpher.h"
#import "TorphTextLayout.h"

#import <CoreFoundation/CoreFoundation.h>

#include "Session.hpp"
#include "Tween.hpp"

#include <map>
#include <memory>
#include <set>

namespace {
torph::Text toText(NSString *s)
{
  torph::Text out(s.length, u'\0');
  [s getCharacters:reinterpret_cast<unichar *>(out.data()) range:NSMakeRange(0, s.length)];
  return out;
}
NSString *toString(const torph::Text &t)
{
  return [NSString stringWithCharacters:reinterpret_cast<const unichar *>(t.data()) length:t.size()];
}

// The contiguous ICU pieces Intl.Segmenter yields: word boundaries (words, spaces and
// punctuation alike) or grapheme clusters.
std::vector<torph::Text> pieces(const torph::Text &text, bool byWord, NSLocale *locale)
{
  NSString *s = toString(text);
  __block std::vector<torph::Text> out; // blocks capture C++ objects by const copy otherwise
  if (!byWord) {
    [s enumerateSubstringsInRange:NSMakeRange(0, s.length)
                          options:NSStringEnumerationByComposedCharacterSequences
                       usingBlock:^(NSString *sub, NSRange, NSRange, BOOL *) {
                         out.push_back(toText(sub));
                       }];
    return out;
  }
  CFStringTokenizerRef tokenizer =
      CFStringTokenizerCreate(kCFAllocatorDefault, (__bridge CFStringRef)s, CFRangeMake(0, s.length),
                              kCFStringTokenizerUnitWordBoundary, (__bridge CFLocaleRef)locale);
  CFIndex at = 0;
  while (CFStringTokenizerAdvanceToNextToken(tokenizer) != kCFStringTokenizerTokenNone) {
    CFRange r = CFStringTokenizerGetCurrentTokenRange(tokenizer);
    if (r.location > at) {
      out.push_back(text.substr(at, r.location - at));
    }
    out.push_back(text.substr(r.location, r.length));
    at = r.location + r.length;
  }
  if (at < (CFIndex)text.size()) {
    out.push_back(text.substr(at));
  }
  CFRelease(tokenizer);
  return out;
}
// Upstream ligature.ts SHAPED: scripts shaped by their neighbours stay joined.
bool shaped(const torph::Text &text, bool last)
{
  static NSRegularExpression *re = [NSRegularExpression
      regularExpressionWithPattern:@"[\\p{Script=Arabic}\\p{Script=Syriac}\\p{Script=Nko}\\p{Script=Mongolian}\\p{Script=Adlam}\\p{Script=Mandaic}\\p{Script=Hanifi_Rohingya}\\p{Script=Devanagari}\\p{Script=Bengali}\\p{Script=Gurmukhi}\\p{Script=Gujarati}\\p{Script=Oriya}\\p{Script=Tamil}\\p{Script=Telugu}\\p{Script=Kannada}\\p{Script=Malayalam}\\p{Script=Sinhala}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Myanmar}\\p{Script=Khmer}\\p{Script=Tibetan}]"
                           options:0
                             error:nil];
  if (text.empty() || text == u"\n") {
    return false;
  }
  NSString *s = toString(text);
  NSRange edge = last ? [s rangeOfComposedCharacterSequenceAtIndex:s.length - 1]
                      : [s rangeOfComposedCharacterSequenceAtIndex:0];
  return [re firstMatchInString:s options:0 range:edge] != nil;
}
} // namespace

@implementation TorphMorphSegment
- (instancetype)initWithIdentifier:(NSString *)identifier
                             kind:(NSString *)kind
                            range:(NSRange)range
                           glyphs:(NSRange)glyphs
                             rect:(CGRect)rect
                             line:(CGRect)line
                           layout:(TorphTextLayout *)layout
{
  if (self = [super init]) {
    _identifier = identifier;
    _kind = kind;
    _characterRange = range;
    _glyphRange = glyphs;
    _rect = rect;
    _lineRect = line;
    _lineBreak = NO;
    _layout = layout;
  }
  return self;
}

- (instancetype)initWithSegment:(const torph::Segment &)segment
                          range:(NSRange)range
                         glyphs:(NSRange)glyphs
                           rect:(CGRect)rect
                           line:(CGRect)line
                         layout:(TorphTextLayout *)layout
{
  if (self = [super init]) {
    _identifier = toString(segment.id);
    _kind = toString(segment.kind);
    _characterRange = range;
    _glyphRange = glyphs;
    _rect = rect;
    _lineRect = line;
    _lineBreak = segment.text == u"\n";
    _layout = layout;
  }
  return self;
}
@end

@implementation TorphMorphFrame
- (instancetype)initWithFrame:(const torph::Frame &)f
{
  if (self = [super init]) {
    _identifier = toString(f.box.segment.id);
    _box = CGRectMake(f.box.x, f.box.y, f.box.width, f.box.height);
    _opacity = f.opacity;
    _scale = f.scale;
    _originX = f.originX;
    _originY = f.originY;
    _dx = f.dx;
    _dy = f.dy;
    _rotate = f.rotate;
    _blur = f.blur;
    _clipTop = f.clipTop;
    _clipBottom = f.clipBottom;
    _slot = f.slot;
    _feather = f.feather;
    _tint = f.tint;
    _roll = f.roll;
    _rollFrom = f.rollFrom;
    _rollDir = f.rollDir;
    _rollSteps = f.rollSteps;
    _slotInset = f.slotInset;
    _rollSpacing = f.rollSpacing;
    _caret = f.caret;
    _rotateX = f.rotateX;
    _rotateY = f.rotateY;
    _perspective = f.perspective;
    _turnX = f.turnX;
    _turnY = f.turnY;
    _turnZ = f.turnZ;
    _clipSides = f.clipSides;
    _glyph = f.glyph;
    _backfaceHidden = f.backfaceHidden;
    _ma = f.ma;
    _mb = f.mb;
    _mc = f.mc;
    _md = f.md;
    _mOriginX = f.mOriginX;
    _mOriginY = f.mOriginY;
    _glow = f.glow;
    _glowAlpha = f.glowAlpha;
    _split = f.split;
    _phase = static_cast<NSInteger>(f.phase);
  }
  return self;
}

+ (NSArray<TorphMorphFrame *> *)debugFrames
{
  return [self debugFramesNegative:NO];
}

+ (NSArray<TorphMorphFrame *> *)debugFramesNegative:(BOOL)negative
{
  NSMutableArray<TorphMorphFrame *> *out = [NSMutableArray array];
  for (int k = 0; k < 2; k++) {
    // The negative control writes every field of each frame from the other one (and swaps turnX
    // and turnY): every field read back must then fail.
    int v = negative ? 1 - k : k;
    double d = v * 100.;
    torph::Frame f{};
    f.box.segment.id = torph::Text(k ? u"bridge-1" : u"bridge-0");
    f.box.x = 1.25 + d;
    f.box.y = 2.25 + d;
    f.box.width = 3.25 + d;
    f.box.height = 4.25 + d;
    f.opacity = .5 + d;
    f.scale = 6.25 + d;
    f.originX = 7.25 + d;
    f.originY = 8.25 + d;
    f.dx = 9.25 + d;
    f.dy = 10.25 + d;
    f.rotate = 11.25 + d;
    f.blur = 12.25 + d;
    f.clipTop = .125 + d;
    f.clipBottom = .375 + d;
    f.tint = .625 + d;
    f.roll = 18.25 + d;
    f.rollFrom = 19 + v * 100;
    f.rollDir = v ? 1 : -1;
    f.rollSteps = 21 + v * 100;
    f.slotInset = 22.25 + d;
    f.rollSpacing = -23.25 + d;
    f.caret = .875 + d;
    f.rotateX = 25.25 + d;
    f.rotateY = 26.25 + d;
    f.perspective = 27.25 + d;
    f.turnX = 28.25 + d;
    f.turnY = 29.25 + d;
    f.turnZ = -30.25 + d;
    f.clipSides = .0625 + d;
    f.glyph = 31 + v * 100;
    f.backfaceHidden = 33 + v * 100;
    f.ma = 34.25 + d;
    f.mb = 35.25 + d;
    f.mc = -36.25 + d;
    f.md = 37.25 + d;
    f.mOriginX = 38.25 + d;
    f.mOriginY = 39.25 + d;
    f.glow = 40.25 + d;
    f.glowAlpha = .1875 + d;
    f.split = -42.25 + d;
    if (negative)
      std::swap(f.turnX, f.turnY); // the negative control: a writer that mixes two fields up
    f.slot = v == 0;
    f.feather = v == 1;
    f.phase = v ? torph::Phase::Enter : torph::Phase::Exit;
    [out addObject:[[TorphMorphFrame alloc] initWithFrame:f]];
  }
  return out;
}
@end

@implementation TorphMorpher {
  double _springDurationMs;
  std::unique_ptr<torph::Session> _session;
  /// The last change's segments by ID, each with the layout it was measured in.
  NSMutableDictionary<NSString *, TorphMorphSegment *> *_previous;
  NSDictionary<NSString *, TorphMorphSegment *> *_earlier;
}

- (NSDictionary<NSString *, NSArray<NSString *> *> *)substitutes
{
  const auto &subs = _session->substitutes();
  if (subs.empty())
    return @{};
  NSMutableDictionary<NSString *, NSArray<NSString *> *> *out = [NSMutableDictionary dictionaryWithCapacity:subs.size()];
  for (const auto &[id, texts] : subs) {
    NSMutableArray<NSString *> *list = [NSMutableArray arrayWithCapacity:texts.size()];
    for (const auto &t : texts)
      [list addObject:toString(t)];
    out[toString(id)] = list;
  }
  return out;
}

- (void)startScriptClockAt:(double)originMs
{
  _session->motion.frameOrigin = originMs;
  _session->motion.frameMs = 1000. / 60;
  _session->motion.chainFrames = true;
  _session->seed(1);
}

/// Segmentation and the decimal separator, for `locale`.
static torph::Platform platformFor(NSLocale *locale)
{
  NSNumberFormatter *formatter = [NSNumberFormatter new];
  formatter.locale = locale;
  NSString *decimal = formatter.decimalSeparator ?: @".";
  NSRegularExpression *currency = [NSRegularExpression regularExpressionWithPattern:@"\\p{Sc}" options:0 error:nil];
  return torph::Platform{
      [locale](const torph::Text &text, bool byWord) { return pieces(text, byWord, locale); },
      [currency](char16_t c) {
        NSString *s = [NSString stringWithCharacters:reinterpret_cast<const unichar *>(&c) length:1];
        return [currency firstMatchInString:s options:0 range:NSMakeRange(0, 1)] != nil;
      },
      toText(decimal), toText(formatter.groupingSeparator ?: @",")};
}

- (void)setLocale:(NSLocale *)locale
{
  _session->setPlatform(platformFor(locale));
}

- (instancetype)initWithLocale:(NSLocale *)locale
{
  if (self = [super init]) {
    _springDurationMs = NAN;
    _session = std::make_unique<torph::Session>(platformFor(locale));
    _previous = [NSMutableDictionary new];
    _leavingLetters = @[];
  }
  return self;
}

+ (NSArray<NSArray *> *)tweenFrom:(NSString *)from to:(NSString *)to preset:(NSString *)preset
{
  auto composed = torph::composeNamed(preset.UTF8String);
  if (!composed || !composed->look->countup)
    return @[];
  auto [time, steps] = *composed->look->countup;
  NSMutableArray<NSArray *> *out = [NSMutableArray array];
  for (auto &f : torph::countupFrames(toText(from), toText(to), time, steps))
    [out addObject:@[ toString(f.value), @(f.at) ]];
  return out;
}

- (nullable TorphMorphSegment *)earlierSegmentWithIdentifier:(NSString *)identifier
{
  if (TorphMorphSegment *s = _earlier[identifier])
    return s;
  // A box the engine joined over the previous change's segments ("\0l" then the parts' IDs,
  // NUL-separated) that leaves before it was ever drawn as one: its parts' union, read greedily
  // against the IDs drawn last (a part's own ID may hold NULs).
  if (identifier.length < 2 || [identifier characterAtIndex:0] != 0 || [identifier characterAtIndex:1] != 'l')
    return nil;
  NSMutableArray<TorphMorphSegment *> *parts = [NSMutableArray array];
  NSUInteger at = 2;
  while (at < identifier.length) {
    NSString *best = nil;
    for (NSString *key in _earlier) {
      if (at + key.length > identifier.length || (best && key.length <= best.length))
        continue;
      if (![[identifier substringWithRange:NSMakeRange(at, key.length)] isEqualToString:key])
        continue;
      if (at + key.length < identifier.length && [identifier characterAtIndex:at + key.length] != 0)
        continue;
      best = key;
    }
    if (!best)
      return nil;
    [parts addObject:_earlier[best]];
    at += best.length + 1;
  }
  TorphMorphSegment *first = parts.firstObject;
  if (!first)
    return nil;
  NSRange range = first.characterRange;
  CGRect rect = first.rect;
  for (TorphMorphSegment *p in parts) {
    if (p.layout != first.layout)
      return nil;
    range = NSUnionRange(range, p.characterRange);
    rect = CGRectUnion(rect, p.rect);
  }
  return [[TorphMorphSegment alloc] initWithIdentifier:identifier
                                                  kind:first.kind
                                                 range:range
                                                glyphs:[first.layout glyphRangeForCharacterRange:range]
                                                  rect:rect
                                                  line:first.lineRect
                                                layout:first.layout];
}

- (CGPoint)rootOffsetAtMs:(double)nowMs
{
  auto [x, y] = _session->rootOffset(nowMs);
  return CGPointMake(x, y);
}

- (BOOL)setPresetNamed:(NSString *)name
{
  auto composed = torph::composeNamed(std::string(name.UTF8String));
  if (!composed) {
    return NO;
  }
  _session->setComposition(std::move(*composed));
  return YES;
}

- (BOOL)setEase:(NSString *)ease
{
  if (auto spring = torph::parseSpring(ease.length ? std::string(ease.UTF8String) : std::string())) {
    _session->motion.easing = spring->curve;
    _springDurationMs = spring->durationMs;
    return YES;
  }
  _springDurationMs = NAN;
  auto curve = torph::parseEasing(ease.length ? std::string(ease.UTF8String) : "cubic-bezier(0.19, 1, 0.22, 1)");
  if (!curve) {
    return NO;
  }
  _session->motion.easing = std::move(*curve);
  return YES;
}

- (double)durationMs { return _session->motion.durationMs; }
- (void)setDurationMs:(double)v { _session->motion.durationMs = v; }
- (BOOL)reducedMotion { return _session->motion.reducedMotion; }
- (void)setReducedMotion:(BOOL)v { _session->motion.reducedMotion = v; }
- (double)fontSize { return _session->motion.fontSize; }
- (void)setFontSize:(double)v { _session->motion.fontSize = v; }
- (double)lineClear { return _session->motion.lineClear; }
- (NSString *)slotInk { return toString(_session->preset().slotInk()); }
- (nullable UIColor *)tintColor
{
  uint32_t c = _session->tint();
  if (c == 0) {
    return nil;
  }
  return [UIColor colorWithRed:((c >> 16) & 0xFF) / 255.0
                         green:((c >> 8) & 0xFF) / 255.0
                          blue:(c & 0xFF) / 255.0
                         alpha:((c >> 24) & 0xFF) / 255.0];
}
- (BOOL)prefixFade { return _session->composition().prefixFade(); }
- (NSArray<UIColor *> *)fillColors
{
  NSMutableArray *out = [NSMutableArray array];
  for (uint32_t c : _session->composition().fill)
    [out addObject:[UIColor colorWithRed:((c >> 16) & 0xFF) / 255.0
                                   green:((c >> 8) & 0xFF) / 255.0
                                    blue:(c & 0xFF) / 255.0
                                   alpha:((c >> 24) & 0xFF) / 255.0]];
  return out;
}
- (double)maxBlurPx { return _session->preset().maxBlur(_session->motion.fontSize); }
static UIColor *argbColor(uint32_t c)
{
  return [UIColor colorWithRed:((c >> 16) & 0xFF) / 255.0
                         green:((c >> 8) & 0xFF) / 255.0
                          blue:(c & 0xFF) / 255.0
                         alpha:((c >> 24) & 0xFF) / 255.0];
}
- (nullable UIColor *)glowColor
{
  uint32_t c = _session->preset().glowColor;
  return c ? argbColor(c) : nil;
}
- (NSArray<UIColor *> *)splitColors
{
  auto &s = _session->preset().splitColors;
  if (!s)
    return @[];
  return @[ argbColor(s->first), argbColor(s->second) ];
}
- (void)setLineClear:(double)v { _session->motion.lineClear = v; }
- (BOOL)wholePixelExits { return _session->motion.wholePixelExits; }
- (void)setWholePixelExits:(BOOL)v { _session->motion.wholePixelExits = v; }
- (double)slotTop { return _session->motion.slotTop; }
- (void)setSlotTop:(double)v { _session->motion.slotTop = v; }
- (double)slotBottom { return _session->motion.slotBottom; }
- (void)setSlotBottom:(double)v { _session->motion.slotBottom = v; }
- (double)fractionDigitWidth { return _session->motion.fractionDigitWidth; }
- (void)setFractionDigitWidth:(double)v { _session->motion.fractionDigitWidth = v; }
- (double)digitWidth { return _session->motion.digitWidth; }
- (void)setDigitWidth:(double)v { _session->motion.digitWidth = v; }
- (BOOL)rtl { return _session->motion.rtl; }
- (void)setRtl:(BOOL)v { _session->motion.rtl = v; }

- (NSArray<TorphMorphSegment *> *)setText:(NSString *)text layout:(TorphTextLayout *)layout nowMs:(double)nowMs
{
  return [self setText:text layout:layout nowMs:nowMs cursor:-1];
}

- (NSArray<TorphMorphSegment *> *)setText:(NSString *)text
                                   layout:(TorphTextLayout *)layout
                                    nowMs:(double)nowMs
                                   cursor:(NSInteger)cursor
{
  return [self setText:text layout:layout nowMs:nowMs cursor:cursor rowKeys:nil];
}

- (NSArray<TorphMorphSegment *> *)setText:(NSString *)text
                                   layout:(TorphTextLayout *)layout
                                    nowMs:(double)nowMs
                                   cursor:(NSInteger)cursor
                                  rowKeys:(nullable NSArray<NSString *> *)rowKeys
{
  std::vector<torph::Text> keys;
  for (NSString *key in rowKeys)
    keys.push_back(toText(key));
  _session->setSide(_side ? std::string(_side.UTF8String) : std::string());
  // With the time, the session knows a change from rest (plain text) and makes upstream's runs.
  const auto &segments = _session->setText(
      toText(text), nowMs, cursor < 0 ? std::nullopt : std::optional<int>(static_cast<int>(cursor)), keys);
  NSMutableArray<TorphMorphSegment *> *out = [NSMutableArray arrayWithCapacity:segments.size()];
  std::vector<torph::Box> geometry;
  NSUInteger at = 0;
  for (const auto &segment : segments) {
    NSRange range = NSMakeRange(at, segment.text.size());
    at += range.length;
    CGRect rect = [layout rectForCharacterRange:range];
    CGRect line = [layout lineRectForCharacterRange:range];
    // counter's place slides: the advance of a "0" in this segment's own style.
    UIFont *font = range.length ? [layout fontAtIndex:range.location] : nil;
    double zero = font ? [@"0" sizeWithAttributes:@{NSFontAttributeName : font}].width : 0;
    geometry.push_back({{}, rect.origin.x, rect.origin.y, rect.size.width, rect.size.height, zero});
    [out addObject:[[TorphMorphSegment alloc] initWithSegment:segment
                                                        range:range
                                                       glyphs:[layout glyphRangeForCharacterRange:range]
                                                         rect:rect
                                                         line:line
                                                       layout:layout]];
  }
  // Split words: where each letter sat inside its old word, in the old layout.
  std::map<torph::Text, torph::Box> letters;
  NSMutableArray<TorphMorphSegment *> *leaving = [NSMutableArray new];
  std::set<torph::Text> kept;
  for (const auto &segment : segments) {
    kept.insert(segment.id);
  }
  for (const auto &[word, parts] : _session->splits()) {
    TorphMorphSegment *was = _previous[toString(word)];
    if (!was) {
      continue;
    }
    NSUInteger offset = was.characterRange.location;
    for (const auto &letter : parts) {
      NSRange range = NSMakeRange(offset, letter.text.size());
      offset += range.length;
      CGRect rect = [was.layout rectForCharacterRange:range];
      letters[letter.id] = {{}, rect.origin.x, rect.origin.y, rect.size.width, rect.size.height};
      if (!kept.count(letter.id)) {
        [leaving addObject:[[TorphMorphSegment alloc] initWithSegment:letter
                                                                range:range
                                                               glyphs:[was.layout glyphRangeForCharacterRange:range]
                                                                 rect:rect
                                                                 line:[was.layout lineRectForCharacterRange:range]
                                                               layout:was.layout]];
      }
    }
  }
  // Neighbours drawn as one glyph (a ligature, or a joining script) move as one box.
  std::vector<bool> joins(segments.size(), false);
  bool any = false;
  for (size_t i = 0; i + 1 < segments.size(); ++i) {
    NSRange a = out[i].glyphRange, b = out[i + 1].glyphRange;
    bool ligature = a.length > 0 && b.length > 0 && b.location < NSMaxRange(a);
    joins[i] = ligature || (shaped(segments[i].text, true) && shaped(segments[i + 1].text, false));
    any = any || joins[i];
  }
  _session->layout(std::move(geometry), nowMs, letters, any ? joins : std::vector<bool>{});
  _leavingLetters = leaving;
  _earlier = [_previous copy];
  [_previous removeAllObjects];
  for (TorphMorphSegment *segment in out) {
    _previous[segment.identifier] = segment;
  }
  // What the renderer draws: the session's boxes (runs the change leaves alone, ligatures), IDed
  // as the engine IDs them.
  NSMutableArray<TorphMorphSegment *> *units = [NSMutableArray new];
  for (const auto &group : _session->groups()) {
    if (group.first == group.last) {
      [units addObject:out[group.first]];
      continue;
    }
    NSRange range = NSUnionRange(out[group.first].characterRange, out[group.last].characterRange);
    CGRect rect = out[group.first].rect;
    for (size_t k = group.first + 1; k <= group.last; ++k) {
      rect = CGRectUnion(rect, out[k].rect);
    }
    TorphMorphSegment *unit = [[TorphMorphSegment alloc] initWithIdentifier:toString(group.id)
                                                                       kind:out[group.first].kind
                                                                      range:range
                                                                     glyphs:[layout glyphRangeForCharacterRange:range]
                                                                       rect:rect
                                                                       line:out[group.first].lineRect
                                                                     layout:layout];
    [units addObject:unit];
    // A joined box (a ligature, a run) is drawn from here if it leaves with the next change.
    _previous[unit.identifier] = unit;
  }
  return units;
}

- (NSArray<TorphMorphFrame *> *)sampleAtMs:(double)nowMs
{
  auto frames = _session->sample(nowMs);
  NSMutableArray<TorphMorphFrame *> *out = [NSMutableArray arrayWithCapacity:frames.size()];
  for (const auto &f : frames) {
    [out addObject:[[TorphMorphFrame alloc] initWithFrame:f]];
  }
  return out;
}

- (BOOL)activeAtMs:(double)nowMs
{
  return _session->active(nowMs);
}
@end
