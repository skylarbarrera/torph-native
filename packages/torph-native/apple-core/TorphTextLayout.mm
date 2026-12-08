#import "TorphTextLayout.h"

#import <CoreText/CoreText.h>


@implementation TorphTextSegment
- (instancetype)initWithCharacterRange:(NSRange)characterRange
                                string:(NSString *)string
                            glyphRange:(NSRange)glyphRange
                                  rect:(CGRect)rect
{
  if (self = [super init]) {
    _characterRange = characterRange;
    _string = [string copy];
    _glyphRange = glyphRange;
    _rect = rect;
  }
  return self;
}
@end

@implementation TorphTextLayout {
  NSTextStorage *_textStorage;
  NSLayoutManager *_layoutManager;
  NSTextContainer *_textContainer;
}

- (instancetype)initWithAttributedString:(NSAttributedString *)nsString size:(CGSize)size
{
  if (!(self = [super init])) {
    return nil;
  }
  // RCTTextLayoutManager -_textStorageAndLayoutManagerWithAttributesString:, unlimited lines.
  _textContainer = [[NSTextContainer alloc] initWithSize:size];
  _textContainer.lineFragmentPadding = 0.0;
  _textContainer.lineBreakMode = NSLineBreakByClipping;
  _textContainer.maximumNumberOfLines = 0;
  _layoutManager = [NSLayoutManager new];
  _layoutManager.usesFontLeading = NO;
  [_layoutManager addTextContainer:_textContainer];
  _textStorage = [[NSTextStorage alloc] initWithAttributedString:nsString];
  [_textStorage addLayoutManager:_layoutManager];
  [_layoutManager ensureLayoutForTextContainer:_textContainer];
  _usedSize = [_layoutManager usedRectForTextContainer:_textContainer].size;
  _softWrapped = [self findSoftWrap];

  _segments = [self buildSegments];
  return self;
}

- (BOOL)findSoftWrap
{
  NSString *text = _textStorage.string;
  NSRange all = [_layoutManager glyphRangeForTextContainer:_textContainer];
  __block BOOL wrapped = NO;
  [_layoutManager enumerateLineFragmentsForGlyphRange:all
                                           usingBlock:^(CGRect, CGRect, NSTextContainer *, NSRange glyphs, BOOL *stop) {
    NSRange chars = [self->_layoutManager characterRangeForGlyphRange:glyphs actualGlyphRange:NULL];
    NSUInteger end = NSMaxRange(chars);
    if (end > 0 && end < text.length) {
      unichar last = [text characterAtIndex:end - 1];
      if (last != '\n' && last != 0x2028 && last != 0x2029 && last != '\r') {
        wrapped = YES;
        *stop = YES;
      }
    }
  }];
  return wrapped;
}

// torph's SHAPED rule (utils/ligature.ts): scripts shaped by their neighbours stay whole words.
static BOOL TorphIsShaped(NSString *grapheme)
{
  static NSRegularExpression *shaped;
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    shaped = [NSRegularExpression
        regularExpressionWithPattern:@"[\\p{Script=Arabic}\\p{Script=Syriac}\\p{Script=Nko}\\p{Script=Mongolian}\\p{Script=Adlam}\\p{Script=Mandaic}\\p{Script=Hanifi_Rohingya}\\p{Script=Devanagari}\\p{Script=Bengali}\\p{Script=Gurmukhi}\\p{Script=Gujarati}\\p{Script=Oriya}\\p{Script=Tamil}\\p{Script=Telugu}\\p{Script=Kannada}\\p{Script=Malayalam}\\p{Script=Sinhala}\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Myanmar}\\p{Script=Khmer}\\p{Script=Tibetan}]"
                             options:0
                               error:nil];
  });
  return [shaped firstMatchInString:grapheme options:0 range:NSMakeRange(0, grapheme.length)] != nil;
}

- (NSArray<TorphTextSegment *> *)buildSegments
{
  __block BOOL pendingShaped = NO;
  NSMutableArray<TorphTextSegment *> *out = [NSMutableArray new];
  NSString *string = _textStorage.string;
  __block NSRange pendingChars = NSMakeRange(NSNotFound, 0);
  __block NSRange pendingGlyphs = NSMakeRange(NSNotFound, 0);
  void (^flush)(void) = ^{
    if (pendingChars.location == NSNotFound) {
      return;
    }
    CGRect rect = [self->_layoutManager boundingRectForGlyphRange:pendingGlyphs inTextContainer:self->_textContainer];
    [out addObject:[[TorphTextSegment alloc] initWithCharacterRange:pendingChars
                                                               string:[string substringWithRange:pendingChars]
                                                           glyphRange:pendingGlyphs
                                                                 rect:rect]];
    pendingChars = NSMakeRange(NSNotFound, 0);
  };
  [string enumerateSubstringsInRange:NSMakeRange(0, string.length)
                             options:NSStringEnumerationByComposedCharacterSequences
                          usingBlock:^(NSString *substring, NSRange range, NSRange enclosing, BOOL *stop) {
                            NSRange glyphs = [self->_layoutManager glyphRangeForCharacterRange:range
                                                                          actualCharacterRange:NULL];
                            if (glyphs.length == 0) {
                              return; // e.g. a newline's control glyph is elided
                            }
                            BOOL shapedHere = TorphIsShaped(substring);
                            // A ligature (glyphs overlap the pending ones) or a shaped word continuing: draw together.
                            if (pendingChars.location != NSNotFound &&
                                (glyphs.location < NSMaxRange(pendingGlyphs) || (shapedHere && pendingShaped))) {
                              pendingChars = NSUnionRange(pendingChars, range);
                              pendingGlyphs = NSUnionRange(pendingGlyphs, glyphs);
                              return;
                            }
                            flush();
                            pendingChars = range;
                            pendingGlyphs = glyphs;
                            pendingShaped = shapedHere;
                          }];
  flush();
  return out;
}

- (void)drawGlyphRange:(NSRange)glyphRange atPoint:(CGPoint)origin
{
  [_layoutManager drawBackgroundForGlyphRange:glyphRange atPoint:origin];
  [_layoutManager drawGlyphsForGlyphRange:glyphRange atPoint:origin];
}

- (NSRange)glyphRangeForCharacterRange:(NSRange)characterRange
{
  return [_layoutManager glyphRangeForCharacterRange:characterRange actualCharacterRange:NULL];
}

- (CGRect)usedRect
{
  return [_layoutManager usedRectForTextContainer:_textContainer];
}

- (CGRect)rectForCharacterRange:(NSRange)characterRange
{
  NSRange glyphs = [self glyphRangeForCharacterRange:characterRange];
  if (glyphs.length == 0) {
    return CGRectZero;
  }
  return [_layoutManager boundingRectForGlyphRange:glyphs inTextContainer:_textContainer];
}

- (CGPoint)baselinePointForCharacterAtIndex:(NSUInteger)index
{
  NSRange glyphs = [self glyphRangeForCharacterRange:NSMakeRange(index, 1)];
  if (glyphs.length == 0) {
    return CGPointZero;
  }
  CGRect line = [_layoutManager lineFragmentRectForGlyphAtIndex:glyphs.location effectiveRange:NULL];
  CGPoint at = [_layoutManager locationForGlyphAtIndex:glyphs.location];
  return CGPointMake(line.origin.x + at.x, line.origin.y + at.y);
}

- (NSAttributedString *)attributedSubstringWithRange:(NSRange)range
{
  return [_textStorage attributedSubstringFromRange:range];
}

- (nullable UIFont *)fontAtIndex:(NSUInteger)index
{
  if (index >= _textStorage.length) {
    return nil;
  }
  return [_textStorage attribute:NSFontAttributeName atIndex:index effectiveRange:nil];
}

- (CGRect)lineRectForCharacterRange:(NSRange)characterRange
{
  NSRange glyphs = [self glyphRangeForCharacterRange:characterRange];
  if (glyphs.length == 0) {
    return CGRectZero;
  }
  return [_layoutManager lineFragmentRectForGlyphAtIndex:glyphs.location effectiveRange:NULL];
}

- (void)drawAllAtPoint:(CGPoint)origin
{
  NSRange all = [_layoutManager glyphRangeForTextContainer:_textContainer];
  [self drawGlyphRange:all atPoint:origin];
}

@end
