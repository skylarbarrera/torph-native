#import "TorphReactText.h"

#import <React/RCTUtils.h>
#import <react/renderer/attributedstring/AttributedString.h>
#import <react/renderer/attributedstring/TextAttributes.h>
#import <react/renderer/attributedstring/conversions.h>
#import <react/renderer/graphics/Color.h>
#import <react/renderer/textlayoutmanager/RCTAttributedTextUtils.h>

#include <cmath>

using namespace facebook::react;

@implementation TorphReactText

+ (NSAttributedString *)attributedStringWithText:(NSString *)text
                                      fontFamily:(nullable NSString *)fontFamily
                                        fontSize:(CGFloat)fontSize
                                      fontWeight:(CGFloat)fontWeight
                                      lineHeight:(CGFloat)lineHeight
                                   letterSpacing:(CGFloat)letterSpacing
                                           color:(UIColor *)color
                                allowFontScaling:(BOOL)allowFontScaling
{
  return [self attributedStringWithText:text
                             fontFamily:fontFamily
                               fontSize:fontSize
                             fontWeight:fontWeight
                             lineHeight:lineHeight
                          letterSpacing:letterSpacing
                                  color:color
                       allowFontScaling:allowFontScaling
                            fontVariant:nil];
}

+ (NSAttributedString *)attributedStringWithText:(NSString *)text
                                      fontFamily:(nullable NSString *)fontFamily
                                        fontSize:(CGFloat)fontSize
                                      fontWeight:(CGFloat)fontWeight
                                      lineHeight:(CGFloat)lineHeight
                                   letterSpacing:(CGFloat)letterSpacing
                                           color:(UIColor *)color
                                allowFontScaling:(BOOL)allowFontScaling
                                     fontVariant:(nullable NSString *)fontVariant
{
  // The same attributes ParagraphShadowNode starts from, then the props <Text style> would set.
  auto attributes = TextAttributes::defaultTextAttributes();
  attributes.fontSizeMultiplier = RCTFontSizeMultiplier();
  if (fontFamily.length > 0) {
    attributes.fontFamily = std::string(fontFamily.UTF8String);
  }
  attributes.fontSize = fontSize;
  // NaN means the prop was never set: RN leaves the attribute empty, and an explicit 0 differs
  // (NSKern 0 turns the font's own kerning off).
  if (fontWeight > 0) {
    attributes.fontWeight = static_cast<FontWeight>(fontWeight);
  }
  attributes.lineHeight = lineHeight;
  attributes.letterSpacing = letterSpacing;
  attributes.allowFontScaling = allowFontScaling;
  // fontVariant as <Text style> parses a string of names (RN's own parser); unset leaves it empty.
  if (fontVariant.length > 0) {
    auto variant = FontVariant::Default;
    parseUnprocessedFontVariantString(std::string(fontVariant.UTF8String), variant);
    attributes.fontVariant = variant;
  }
  CGFloat r = 0, g = 0, b = 0, a = 1;
  [color getRed:&r green:&g blue:&b alpha:&a];
  attributes.foregroundColor = colorFromComponents({(float)r, (float)g, (float)b, (float)a});

  AttributedString attributedString;
  AttributedString::Fragment fragment;
  fragment.string = std::string(text.UTF8String);
  fragment.textAttributes = attributes;
  attributedString.appendFragment(std::move(fragment));

  NSMutableAttributedString *out =
      [RCTNSAttributedStringFromAttributedString(attributedString) mutableCopy];
  RCTApplyBaselineOffset(out);
  return out;
}

@end
