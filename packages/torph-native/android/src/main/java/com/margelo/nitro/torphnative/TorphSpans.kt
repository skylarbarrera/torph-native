package com.margelo.nitro.torphnative

import android.content.Context
import android.content.res.AssetManager
import android.graphics.Paint
import android.text.Spannable
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.TextPaint
import android.text.style.AbsoluteSizeSpan
import android.text.style.ForegroundColorSpan
import android.text.style.LineHeightSpan
import android.text.style.MetricAffectingSpan
import com.facebook.react.common.ReactConstants
import com.facebook.react.uimanager.PixelUtil
import com.facebook.react.views.text.ReactTypefaceUtils
import torph.core.TorphLetterSpacingSpan
import torph.core.TorphLineHeightSpan
import torph.core.TorphTextStyle
import torph.core.TorphTextStyler
import torph.core.torphFontFeatures
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max

// React Native's `internal` text spans (views/text/internal/span), byte-for-byte in behaviour: RN
// keeps them internal, and exact parity needs the same span set and priorities. The letter spacing
// and line height spans are plain Android and live in the core (torph.core).

internal class TorphStyleSpan(
  private val style: Int,
  private val weight: Int,
  private val family: String?,
  private val assets: AssetManager,
  /** CustomStyleSpan's fontFeatureSettings (fontVariant); null: none. */
  private val features: String? = null,
) : MetricAffectingSpan() {
  override fun updateDrawState(ds: TextPaint) = apply(ds)
  override fun updateMeasureState(paint: TextPaint) = apply(paint)
  private fun apply(paint: Paint) {
    paint.typeface = ReactTypefaceUtils.applyStyles(paint.typeface, style, weight, family, assets)
    paint.fontFeatureSettings = features
    paint.isSubpixelText = true
    paint.isLinearText = true
  }
}

/**
 * React Native's own text styling (TextAttributeProps + TextLayoutManager.buildSpannableFromFragments
 * for one fragment): drawn by the core it is pixel-identical to <Text>.
 */
internal object TorphReactStyler : TorphTextStyler {
  override fun build(context: Context, text: String, style: TorphTextStyle): Spannable = build(
    text,
    ReactTextAttrs(
      fontFamily = style.fontFamily,
      fontSize = style.fontSize.toDouble(),
      fontWeight = style.fontWeight?.toDouble() ?: Double.NaN,
      lineHeight = style.lineHeight?.toDouble() ?: Double.NaN,
      letterSpacing = style.letterSpacing?.toDouble() ?: Double.NaN,
      color = style.color,
      allowFontScaling = style.allowFontScaling,
      fontFeatureSettings = torphFontFeatures(style.fontVariant),
    ),
    context.assets,
  )

  private data class ReactTextAttrs(
    val fontFamily: String?,
    val fontSize: Double,
    val fontWeight: Double,
    val lineHeight: Double,
    val letterSpacing: Double,
    val color: Int,
    val allowFontScaling: Boolean,
    val fontFeatureSettings: String?,
  )

  private fun build(text: String, s: ReactTextAttrs, assets: AssetManager): SpannableStringBuilder {
    val sb = SpannableStringBuilder(text)
    val start = 0
    val end = sb.length
    val fontSizePx =
      if (s.allowFontScaling) ceil(PixelUtil.toPixelFromSP(s.fontSize.toFloat(), Float.NaN).toDouble()).toInt()
      else ceil(PixelUtil.toPixelFromDIP(s.fontSize.toFloat()).toDouble()).toInt()
    val ops = mutableListOf<Any>()
    ops.add(ForegroundColorSpan(s.color))
    if (!s.letterSpacing.isNaN()) {
      val px = if (s.allowFontScaling) PixelUtil.toPixelFromSP(s.letterSpacing.toFloat()) else PixelUtil.toPixelFromDIP(s.letterSpacing.toFloat())
      ops.add(TorphLetterSpacingSpan(px / fontSizePx))
    }
    ops.add(AbsoluteSizeSpan(fontSizePx))
    val weight = if (s.fontWeight.isNaN()) ReactConstants.UNSET else s.fontWeight.toInt()
    // As RN 0.88: fontVariant rides on CustomStyleSpan, so alone (no family or weight) it is dropped.
    if (weight != ReactConstants.UNSET || s.fontFamily != null) {
      ops.add(TorphStyleSpan(ReactConstants.UNSET, weight, s.fontFamily, assets, s.fontFeatureSettings))
    }
    if (!s.lineHeight.isNaN()) {
      val px = if (s.allowFontScaling) PixelUtil.toPixelFromSP(s.lineHeight.toFloat()) else PixelUtil.toPixelFromDIP(s.lineHeight.toFloat())
      ops.add(TorphLineHeightSpan(px))
    }
    // SetSpanOperation: executed bottom-up, the last-added op gets the highest priority.
    val maxPriority = Spanned.SPAN_PRIORITY shr Spanned.SPAN_PRIORITY_SHIFT
    for (priorityIndex in ops.indices) {
      val op = ops[ops.size - priorityIndex - 1]
      var flags = if (start == 0) Spannable.SPAN_INCLUSIVE_INCLUSIVE else Spannable.SPAN_EXCLUSIVE_INCLUSIVE
      val priority = max(maxPriority - priorityIndex, 0)
      flags = (flags and Spannable.SPAN_PRIORITY.inv()) or ((priority shl Spannable.SPAN_PRIORITY_SHIFT) and Spannable.SPAN_PRIORITY)
      sb.setSpan(op, start, end, flags)
    }
    return sb
  }
}
