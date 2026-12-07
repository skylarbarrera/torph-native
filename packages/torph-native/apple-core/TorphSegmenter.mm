#import "TorphSegmenter.h"

#import <CoreFoundation/CoreFoundation.h>

#include "Engine.hpp"

#include <memory>

namespace {
torph::Text toText(NSString *s)
{
  torph::Text out(s.length, u'\0');
  [s getCharacters:reinterpret_cast<unichar *>(out.data()) range:NSMakeRange(0, s.length)];
  return out;
}
NSString *toString(const torph::Text &t)
{
  return [NSString stringWithCharacters:reinterpret_cast<const unichar *>(t.data()) length:t.size()];
}

// As TorphMorpher's: the contiguous ICU pieces Intl.Segmenter yields, word boundaries (words,
// spaces and punctuation alike) or grapheme clusters.
std::vector<torph::Text> pieces(const torph::Text &text, bool byWord, NSLocale *locale)
{
  NSString *s = toString(text);
  __block std::vector<torph::Text> out;
  if (!byWord) {
    [s enumerateSubstringsInRange:NSMakeRange(0, s.length)
                          options:NSStringEnumerationByComposedCharacterSequences
                       usingBlock:^(NSString *sub, NSRange, NSRange, BOOL *) {
                         out.push_back(toText(sub));
                       }];
    return out;
  }
  CFStringTokenizerRef tokenizer =
      CFStringTokenizerCreate(kCFAllocatorDefault, (__bridge CFStringRef)s, CFRangeMake(0, s.length),
                              kCFStringTokenizerUnitWordBoundary, (__bridge CFLocaleRef)locale);
  CFIndex at = 0;
  while (CFStringTokenizerAdvanceToNextToken(tokenizer) != kCFStringTokenizerTokenNone) {
    CFRange r = CFStringTokenizerGetCurrentTokenRange(tokenizer);
    if (r.location > at)
      out.push_back(text.substr(at, r.location - at));
    out.push_back(text.substr(r.location, r.length));
    at = r.location + r.length;
  }
  if (at < (CFIndex)text.size())
    out.push_back(text.substr(at));
  CFRelease(tokenizer);
  return out;
}

torph::Platform platformFor(NSString *identifier)
{
  NSLocale *locale = [NSLocale localeWithLocaleIdentifier:identifier.length ? identifier : @"en"];
  NSNumberFormatter *formatter = [NSNumberFormatter new];
  formatter.locale = locale;
  NSRegularExpression *currency = [NSRegularExpression regularExpressionWithPattern:@"\\p{Sc}" options:0 error:nil];
  return torph::Platform{
      [locale](const torph::Text &text, bool byWord) { return pieces(text, byWord, locale); },
      [currency](char16_t c) {
        NSString *s = [NSString stringWithCharacters:reinterpret_cast<const unichar *>(&c) length:1];
        return [currency firstMatchInString:s options:0 range:NSMakeRange(0, 1)] != nil;
      },
      toText(formatter.decimalSeparator ?: @"."), toText(formatter.groupingSeparator ?: @",")};
}

NSArray *toJSON(const torph::Segments &segments)
{
  NSMutableArray *out = [NSMutableArray arrayWithCapacity:segments.size()];
  for (const auto &s : segments) {
    NSMutableDictionary *d = [@{@"id" : toString(s.id), @"string" : toString(s.text)} mutableCopy];
    if (!s.kind.empty())
      d[@"kind"] = toString(s.kind);
    [out addObject:d];
  }
  return out;
}

NSString *encode(id object, NSError **error)
{
  NSData *data = [NSJSONSerialization dataWithJSONObject:object options:0 error:error];
  return data ? [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : nil;
}

BOOL decode(NSString *json, torph::Segments &out, NSError **error)
{
  if (!json.length)
    return YES;
  id list = [NSJSONSerialization JSONObjectWithData:[json dataUsingEncoding:NSUTF8StringEncoding] options:0 error:error];
  if (![list isKindOfClass:NSArray.class]) {
    if (error && !*error)
      *error = [NSError errorWithDomain:@"TorphSegmenter" code:1 userInfo:@{NSLocalizedDescriptionKey : @"segments must be a JSON array"}];
    return NO;
  }
  for (NSDictionary *s in list) {
    NSString *kind = s[@"kind"];
    out.push_back({toText(s[@"id"]), toText(s[@"string"]), [kind isKindOfClass:NSString.class] ? toText(kind) : torph::Text()});
  }
  return YES;
}

NSError *failure(const std::exception &e)
{
  return [NSError errorWithDomain:@"TorphSegmenter" code:2 userInfo:@{NSLocalizedDescriptionKey : @(e.what())}];
}
} // namespace

@implementation TorphSegmenter {
  std::unique_ptr<torph::Engine> _engine;
}

- (instancetype)init
{
  if (self = [super init])
    _engine = std::make_unique<torph::Engine>(torph::Platform{});
  return self;
}

- (NSString *)segmentText:(NSString *)value locale:(NSString *)locale error:(NSError **)error
{
  _engine->setPlatform(platformFor(locale));
  try {
    return encode(toJSON(_engine->segment(toText(value))), error);
  } catch (const std::exception &e) {
    if (error) *error = failure(e);
    return nil;
  }
}

- (NSString *)diffSegments:(NSString *)previous value:(NSString *)value locale:(NSString *)locale error:(NSError **)error
{
  torph::Segments old;
  if (!decode(previous, old, error))
    return nil;
  _engine->setPlatform(platformFor(locale));
  try {
    auto diff = _engine->diff(old, toText(value));
    NSMutableArray *splits = [NSMutableArray arrayWithCapacity:diff.splits.size()];
    for (const auto &[id, segments] : diff.splits)
      [splits addObject:@[ toString(id), toJSON(segments) ]];
    return encode(@{@"segments" : toJSON(diff.segments), @"splits" : splits}, error);
  } catch (const std::exception &e) {
    if (error) *error = failure(e);
    return nil;
  }
}

- (NSString *)segmentNumber:(NSString *)value previous:(NSString *)previous cursor:(NSInteger)cursor decimal:(NSString *)decimal error:(NSError **)error
{
  torph::Segments old;
  if (!decode(previous, old, error))
    return nil;
  try {
    auto segments = _engine->number(toText(value), old, cursor < 0 ? std::nullopt : std::optional<int>((int)cursor), toText(decimal));
    return encode(toJSON(segments), error);
  } catch (const std::exception &e) {
    if (error) *error = failure(e);
    return nil;
  }
}
@end
