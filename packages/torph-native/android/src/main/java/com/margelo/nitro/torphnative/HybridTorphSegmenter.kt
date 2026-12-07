package com.margelo.nitro.torphnative

import com.facebook.proguard.annotations.DoNotStrip
import torph.core.TorphSegmenter

/** JavaScript's `new TorphSegmenter()`: the engine's own segmentation (torph.core.TorphSegmenter). */
@DoNotStrip
class HybridTorphSegmenter : HybridTorphSegmenterSpec() {
  companion object : HybridTorphSegmenterSpec.Companion {
    override fun constructor() = HybridTorphSegmenter()
  }

  private val segmenter = TorphSegmenter()

  override fun segmentText(value: String, locale: String) = segmenter.segmentText(value, locale)

  override fun diffSegments(previous: String, value: String, locale: String) =
    segmenter.diffSegments(previous, value, locale)

  override fun segmentNumber(value: String, previous: String, cursorIndex: Double, decimal: String) =
    segmenter.segmentNumber(value, previous, if (cursorIndex.isNaN()) null else cursorIndex.toInt(), decimal)
}
