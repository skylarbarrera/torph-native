#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

/// One drawable unit: graphemes that share a glyph (ligatures) are merged.
@interface TorphTextSegment : NSObject
@property (nonatomic, readonly) NSRange characterRange;
@property (nonatomic, readonly, copy) NSString *string;
@property (nonatomic, readonly) NSRange glyphRange;
/// Union of the glyphs' bounding rects in view coordinates (ink may still overhang; callers pad).
@property (nonatomic, readonly) CGRect rect;
@end

/// Lays styled text out on the TextKit 1 stack React Native's <Text> uses (RCTTextLayoutManager):
/// no line fragment padding, no font leading, unlimited lines, clipped. Styling is the caller's
/// (a TorphTextStyler), so this has no React Native dependency.
@interface TorphTextLayout : NSObject
- (instancetype)initWithAttributedString:(NSAttributedString *)string size:(CGSize)size;
/// The size the text takes in `size` (TextKit's used rect), unrounded.
@property (nonatomic, readonly) CGSize usedSize;
/// Whether the width broke a line somewhere the text has no newline.
@property (nonatomic, readonly) BOOL softWrapped;
/// The lines' box where alignment puts it (TextKit's used rect), in view coordinates.
@property (nonatomic, readonly) CGRect usedRect;
@property (nonatomic, readonly) NSArray<TorphTextSegment *> *segments;
/// Draws the given glyphs into the current UIKit context with the content origin at `origin`.
- (void)drawGlyphRange:(NSRange)glyphRange atPoint:(CGPoint)origin;
- (void)drawAllAtPoint:(CGPoint)origin;
/// Glyphs for a UTF-16 character range (empty for a line break's elided glyph).
- (NSRange)glyphRangeForCharacterRange:(NSRange)characterRange;
/// The typographic box of a character range: its advance and its line's height.
- (CGRect)rectForCharacterRange:(NSRange)characterRange;
/// The line fragment holding a character range.
- (CGRect)lineRectForCharacterRange:(NSRange)characterRange;
/// Where the character at `index` sits: its glyph's x and its line's baseline, in view coordinates.
- (CGPoint)baselinePointForCharacterAtIndex:(NSUInteger)index;
/// The styled characters in `range`, as laid out.
- (NSAttributedString *)attributedSubstringWithRange:(NSRange)range;
/// The font RN resolved for the character at `index` (nil past the end).
- (nullable UIFont *)fontAtIndex:(NSUInteger)index;
@end

NS_ASSUME_NONNULL_END
