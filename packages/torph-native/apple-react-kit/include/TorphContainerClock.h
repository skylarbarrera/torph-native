#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

/// The renderer's side of the container clock (cpp/TorphContainer.hpp), reachable from Swift.
/// The calls live in the Fabric target, which builds after the Swift module: it installs them
/// at load. Views are found by their React tag (the nearest tagged ancestor of the host).
@interface TorphContainerClock : NSObject
+ (void)installTick:(void (^)(NSInteger tag, double startMs, double nowMs))tick
             active:(BOOL (^)(NSInteger tag, double nowMs))active
             target:(CGSize (^)(NSInteger tag))target
             forget:(void (^)(NSInteger tag))forget;
/// The change began at `startMs` and it is `nowMs`: lays out at once (main thread).
+ (void)tickView:(UIView *)view startMs:(double)startMs nowMs:(double)nowMs;
/// Whether the container still eases (or holds a new value) at `nowMs`.
+ (BOOL)activeForView:(UIView *)view nowMs:(double)nowMs;
/// The size the new value lays out at, or {NaN, NaN} if unknown.
+ (CGSize)targetForView:(UIView *)view;
+ (void)forgetView:(UIView *)view;
/// Native code set the text: it stands in for the `text` prop while that prop is still `base`
/// (cpp/TorphContainer.hpp setText). Lays out at once (main thread).
+ (void)installSetText:(void (^)(NSInteger tag, NSString *base, NSString *text))setText;
+ (void)setTextForView:(UIView *)view base:(NSString *)base text:(NSString *)text NS_SWIFT_NAME(setText(_:base:text:));
@end

NS_ASSUME_NONNULL_END
