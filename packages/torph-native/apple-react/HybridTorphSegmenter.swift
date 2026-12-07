import NitroModules
internal import TorphCoreKit

/// JavaScript's `new TorphSegmenter()`: the engine's own segmentation (TorphCoreKit's TorphSegmenter).
final class HybridTorphSegmenter: HybridTorphSegmenterSpec {
  private let segmenter = TorphSegmenter()

  func segmentText(value: String, locale: String) throws -> String {
    try segmenter.segmentText(value, locale: locale)
  }

  func diffSegments(previous: String, value: String, locale: String) throws -> String {
    try segmenter.diffSegments(previous, value: value, locale: locale)
  }

  func segmentNumber(value: String, previous: String, cursorIndex: Double, decimal: String) throws -> String {
    try segmenter.segmentNumber(value, previous: previous, cursor: cursorIndex.isNaN ? -1 : Int(cursorIndex), decimal: decimal)
  }
}
