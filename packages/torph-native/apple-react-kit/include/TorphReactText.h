#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

/// React Native's own text styling: the attributed string <Text> lays out for one fragment
/// (ParagraphShadowNode's defaults, then the style props), baseline offset applied. Drawn by the
/// core's TorphTextLayout it is pixel-identical to <Text>.
@interface TorphReactText : NSObject
+ (NSAttributedString *)attributedStringWithText:(NSString *)text
                                      fontFamily:(nullable NSString *)fontFamily
                                        fontSize:(CGFloat)fontSize
                                      fontWeight:(CGFloat)fontWeight
                                      lineHeight:(CGFloat)lineHeight
                                   letterSpacing:(CGFloat)letterSpacing
                                           color:(UIColor *)color
                                allowFontScaling:(BOOL)allowFontScaling;
/// As above, with RN's fontVariant names space-joined ('tabular-nums small-caps'); nil or '' unset.
+ (NSAttributedString *)attributedStringWithText:(NSString *)text
                                      fontFamily:(nullable NSString *)fontFamily
                                        fontSize:(CGFloat)fontSize
                                      fontWeight:(CGFloat)fontWeight
                                      lineHeight:(CGFloat)lineHeight
                                   letterSpacing:(CGFloat)letterSpacing
                                           color:(UIColor *)color
                                allowFontScaling:(BOOL)allowFontScaling
                                     fontVariant:(nullable NSString *)fontVariant;
@end

NS_ASSUME_NONNULL_END
