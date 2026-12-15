package com.margelo.nitro.torphnative

import androidx.annotation.Keep
import com.facebook.proguard.annotations.DoNotStrip
import torph.core.TorphSegmenter

/** Backs JS `new TorphSegmenter()` with torph.core.TorphSegmenter (created through nitro.json's autolinking). */
@DoNotStrip
@Keep
class HybridTorphSegmenter : HybridTorphSegmenterSpec() {
  private val segmenter = TorphSegmenter()

  override fun segmentText(value: String, locale: String) = segmenter.segmentText(value, locale)

  override fun diffSegments(previous: String, value: String, locale: String) =
    segmenter.diffSegments(previous, value, locale)

  override fun segmentNumber(value: String, previous: String, cursorIndex: Double, decimal: String) =
    segmenter.segmentNumber(value, previous, if (cursorIndex.isNaN()) null else cursorIndex.toInt(), decimal)
}
