#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// The engine's own segmentation, as upstream exports it: segmentText, diffSegments and
/// segmentNumber, for the testbench's checks. One engine, so a fresh ID never repeats one already
/// handed out. Segments are JSON arrays of { id, string, kind? }; IDs hold NULs, which JSON escapes.
@interface TorphSegmenter : NSObject
/// `locale` '' = 'en'.
- (nullable NSString *)segmentText:(NSString *)value locale:(NSString *)locale error:(NSError **)error;
/// Returns { segments, splits: [[id, segments], …] }.
- (nullable NSString *)diffSegments:(NSString *)previous value:(NSString *)value locale:(NSString *)locale error:(NSError **)error;
/// `previous` '' = none; `cursor` < 0 = place matching.
- (nullable NSString *)segmentNumber:(NSString *)value previous:(NSString *)previous cursor:(NSInteger)cursor decimal:(NSString *)decimal error:(NSError **)error;
@end

NS_ASSUME_NONNULL_END
