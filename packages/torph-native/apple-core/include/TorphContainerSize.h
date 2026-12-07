#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

/// The engine's container size (Container.hpp) for a self-sizing view: when the value changes,
/// the view eases from the size it has to the new text's, as upstream's root does. Main thread.
@interface TorphContainerSize : NSObject
/// The change to `target` (the new text's measured size) starts at `startMs`. `valueKey` names the
/// value: the same value at a new size (a new width constraint) snaps. Timing as the morph's.
- (void)beginWithTarget:(CGSize)target
               valueKey:(NSString *)valueKey
             durationMs:(double)durationMs
                   ease:(NSString *)ease
                 preset:(NSString *)preset
                startMs:(double)startMs
                animate:(BOOL)animate;
/// The eased size at `nowMs`; {NaN, NaN} before the first value.
- (CGSize)sampleAtMs:(double)nowMs;
- (BOOL)activeAtMs:(double)nowMs;
/// The size the current value lays out at; {NaN, NaN} before the first value.
@property (nonatomic, readonly) CGSize target;
@end

NS_ASSUME_NONNULL_END
