#import "TorphMarks.h"

#include "Session.hpp"

#include <cmath>

namespace {
torph::Text toText(NSString *s)
{
  torph::Text t(s.length, u'\0');
  [s getCharacters:reinterpret_cast<unichar *>(t.data()) range:NSMakeRange(0, s.length)];
  return t;
}

uint32_t argb(UIColor *c)
{
  CGFloat r = 0, g = 0, b = 0, a = 0;
  [c getRed:&r green:&g blue:&b alpha:&a];
  auto byte = [](CGFloat v) { return static_cast<uint32_t>(std::lround(std::clamp<CGFloat>(v, 0, 1) * 255)); };
  return byte(a) << 24 | byte(r) << 16 | byte(g) << 8 | byte(b);
}
} // namespace

@implementation TorphMarkStyleSpec {
@public
  torph::StyleFields _fields;
}
- (instancetype)initWithName:(NSString *)name
                  fontFamily:(NSString *)fontFamily
                    fontSize:(double)fontSize
                  fontWeight:(double)fontWeight
               letterSpacing:(double)letterSpacing
                       color:(UIColor *)color
{
  if (self = [super init]) {
    _name = [name copy];
    if (fontFamily.length) _fields.fontFamily = std::string(fontFamily.UTF8String);
    if (!std::isnan(fontSize)) _fields.fontSize = fontSize;
    if (!std::isnan(fontWeight)) _fields.fontWeight = fontWeight;
    if (!std::isnan(letterSpacing)) _fields.letterSpacing = letterSpacing;
    if (color) _fields.color = argb(color);
  }
  return self;
}
@end

@implementation TorphMarkRun
- (instancetype)initWithRun:(const torph::StyledRun &)run
{
  if (self = [super init]) {
    _range = NSMakeRange(run.start, run.end - run.start);
    const auto &f = run.style;
    _fontFamily = f.fontFamily ? [NSString stringWithUTF8String:f.fontFamily->c_str()] : nil;
    _fontSize = f.fontSize.value_or(NAN);
    _fontWeight = f.fontWeight.value_or(NAN);
    _letterSpacing = f.letterSpacing.value_or(NAN);
    if (f.color) {
      uint32_t c = *f.color;
      _color = [UIColor colorWithRed:((c >> 16) & 0xFF) / 255.0
                               green:((c >> 8) & 0xFF) / 255.0
                                blue:(c & 0xFF) / 255.0
                               alpha:((c >> 24) & 0xFF) / 255.0];
    }
  }
  return self;
}
@end

@implementation TorphMarks
- (instancetype)initWithText:(NSString *)text
                      preset:(NSString *)preset
                     decimal:(NSString *)decimal
                       group:(NSString *)group
                      styles:(NSArray<TorphMarkStyleSpec *> *)styles
                baseFontSize:(double)baseFontSize
                  baseFamily:(NSString *)baseFamily
                  baseWeight:(double)baseWeight
{
  if (self = [super init]) {
    auto t = toText(text);
    auto composed = torph::composeNamed(std::string(preset.UTF8String));
    std::vector<torph::Mark> marks;
    if (composed) marks = torph::marksOf(composed->markers, t, torph::NumberSymbols{toText(decimal), toText(group)});
    std::vector<torph::MarkStyle> specs;
    for (TorphMarkStyleSpec *s in styles) specs.push_back({std::string(s.name.UTF8String), s->_fields});
    auto runs = torph::resolveRuns(t, marks, specs);
    NSMutableArray *out = [NSMutableArray arrayWithCapacity:runs.size()];
    for (const auto &r : runs) [out addObject:[[TorphMarkRun alloc] initWithRun:r]];
    _runs = out;
    _metricKey = [NSString stringWithUTF8String:torph::metricKey(runs).c_str()];
    _paintKey = [NSString stringWithUTF8String:torph::paintKey(runs).c_str()];
    NSMutableArray *nudges = [NSMutableArray array];
    if (composed && composed->look->pointNudge) {
      torph::StyleFields base;
      base.fontSize = baseFontSize;
      if (baseFamily.length) base.fontFamily = std::string(baseFamily.UTF8String);
      if (!std::isnan(baseWeight)) base.fontWeight = baseWeight;
      for (auto i : torph::pointNudges(t, marks, runs, base)) [nudges addObject:@(i)];
    }
    _pointNudges = nudges;
  }
  return self;
}
@end
