#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

/// What a marker range sets over the view's style; NaN and nil leave a field as it is.
@interface TorphMarkStyleSpec : NSObject
- (instancetype)initWithName:(NSString *)name
                  fontFamily:(nullable NSString *)fontFamily
                    fontSize:(double)fontSize
                  fontWeight:(double)fontWeight
               letterSpacing:(double)letterSpacing
                       color:(nullable UIColor *)color;
@property (nonatomic, readonly, copy) NSString *name;
@end

/// A run of the text and the fields the marks set on it (NaN and nil: the base style's).
@interface TorphMarkRun : NSObject
@property (nonatomic, readonly) NSRange range;
@property (nonatomic, readonly, copy, nullable) NSString *fontFamily;
@property (nonatomic, readonly) double fontSize, fontWeight, letterSpacing;
@property (nonatomic, readonly, nullable) UIColor *color;
@end

/// The engine's markers and run resolver (Marks.hpp) for one value: the same ranges and styles
/// every surface and the layout pass compute.
@interface TorphMarks : NSObject
/// `preset`: the plugin list. `baseFontSize` etc.: the view's own style, for the point nudge.
- (instancetype)initWithText:(NSString *)text
                      preset:(NSString *)preset
                     decimal:(NSString *)decimal
                       group:(NSString *)group
                      styles:(NSArray<TorphMarkStyleSpec *> *)styles
                baseFontSize:(double)baseFontSize
                  baseFamily:(nullable NSString *)baseFamily
                  baseWeight:(double)baseWeight;
/// End to end, no gaps.
@property (nonatomic, readonly) NSArray<TorphMarkRun *> *runs;
/// What shapes the text, and what only paints it.
@property (nonatomic, readonly, copy) NSString *metricKey, *paintKey;
/// The counting label's nudged points (UTF-16 indices), when the look asks for them.
@property (nonatomic, readonly) NSArray<NSNumber *> *pointNudges;
@end

NS_ASSUME_NONNULL_END
