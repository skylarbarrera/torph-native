#import "TorphContainerClock.h"
#import <objc/runtime.h>

static void (^tickBlock)(NSInteger, double, double);
static BOOL (^activeBlock)(NSInteger, double);
static CGSize (^targetBlock)(NSInteger);
static void (^forgetBlock)(NSInteger);
static void (^setTextBlock)(NSInteger, NSString *, NSString *);

static char lastTagKey;

/// The React tag of the component view holding `view` (the host is its content view). Each tag
/// found is kept on the view: React zeroes the component view's tag before unmount callbacks run.
static NSInteger tagOf(UIView *view)
{
  for (UIView *v = view; v != nil; v = v.superview) {
    if (v.tag > 0) {
      objc_setAssociatedObject(view, &lastTagKey, @(v.tag), OBJC_ASSOCIATION_RETAIN_NONATOMIC);
      return v.tag;
    }
  }
  return 0;
}

@implementation TorphContainerClock

+ (void)installTick:(void (^)(NSInteger, double, double))tick
             active:(BOOL (^)(NSInteger, double))active
             target:(CGSize (^)(NSInteger))target
             forget:(void (^)(NSInteger))forget
{
  tickBlock = [tick copy];
  activeBlock = [active copy];
  targetBlock = [target copy];
  forgetBlock = [forget copy];
}

+ (void)tickView:(UIView *)view startMs:(double)startMs nowMs:(double)nowMs
{
  NSInteger tag = tagOf(view);
  if (tag > 0 && tickBlock) {
    tickBlock(tag, startMs, nowMs);
  }
}

+ (BOOL)activeForView:(UIView *)view nowMs:(double)nowMs
{
  NSInteger tag = tagOf(view);
  return tag > 0 && activeBlock ? activeBlock(tag, nowMs) : NO;
}

+ (CGSize)targetForView:(UIView *)view
{
  NSInteger tag = tagOf(view);
  return tag > 0 && targetBlock ? targetBlock(tag) : CGSizeMake(NAN, NAN);
}

+ (void)forgetView:(UIView *)view
{
  NSNumber *last = objc_getAssociatedObject(view, &lastTagKey);
  NSInteger tag = last.integerValue;
  objc_setAssociatedObject(view, &lastTagKey, nil, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  if (tag > 0 && forgetBlock) {
    forgetBlock(tag);
  }
}

+ (void)installSetText:(void (^)(NSInteger, NSString *, NSString *))setText
{
  setTextBlock = [setText copy];
}

+ (void)setTextForView:(UIView *)view base:(NSString *)base text:(NSString *)text
{
  NSInteger tag = tagOf(view);
  if (tag > 0 && setTextBlock) {
    setTextBlock(tag, base, text);
  }
}

@end
