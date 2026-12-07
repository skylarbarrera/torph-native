#import "TorphContainerSize.h"

#include "Container.hpp"
#include "Session.hpp"

#include <cmath>

@implementation TorphContainerSize {
  torph::ContainerSize _size;
}

- (void)beginWithTarget:(CGSize)target
               valueKey:(NSString *)valueKey
             durationMs:(double)durationMs
                   ease:(NSString *)ease
                 preset:(NSString *)preset
                startMs:(double)startMs
                animate:(BOOL)animate
{
  // The morph's own timing (TorphShadowNode reads it the same way for React Native).
  torph::TransitionOptions timing;
  if (!std::isnan(durationMs)) {
    timing.durationMs = durationMs;
  }
  if (ease.length > 0) {
    std::string e(ease.UTF8String);
    if (auto spring = torph::parseSpring(e)) {
      timing.easing = spring->curve;
      timing.durationMs = spring->durationMs;
    } else if (auto curve = torph::parseEasing(e)) {
      timing.easing = *curve;
    }
  }
  timing.preset = torph::presetNamed(std::string(preset.UTF8String));
  // The whole key: it separates its parts with NULs, where UTF8String would stop (then every value
  // of the same text looked the same, and a style change snapped instead of easing).
  NSData *key = [valueKey dataUsingEncoding:NSUTF8StringEncoding];
  _size.begin({target.width, target.height}, std::string(static_cast<const char *>(key.bytes), key.length), timing,
              startMs, animate);
}

- (CGSize)sampleAtMs:(double)nowMs
{
  auto s = _size.sample(nowMs);
  return CGSizeMake(s.width, s.height);
}

- (BOOL)activeAtMs:(double)nowMs
{
  return _size.active(nowMs);
}

- (CGSize)target
{
  auto s = _size.target();
  return CGSizeMake(s.width, s.height);
}

@end
