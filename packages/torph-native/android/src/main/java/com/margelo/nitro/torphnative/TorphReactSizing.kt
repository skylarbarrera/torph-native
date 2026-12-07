package com.margelo.nitro.torphnative

import torph.core.TorphExternalSizing
import torph.core.TextMorphView

/**
 * Yoga owns the size: the shadow node (cpp/TorphContainer) measures and eases it on the morph's
 * clock. The shadow node works in dp, the view in px.
 */
internal object TorphReactSizing : TorphExternalSizing {
  override fun target(view: TextMorphView): IntArray? {
    if (view.id <= 0) return null
    val t = nativeTarget(view.id)
    if (t[0].isNaN()) return null
    val density = view.resources.displayMetrics.density
    return intArrayOf(Math.round(t[0] * density).toInt(), Math.round(t[1] * density).toInt())
  }

  override fun tick(view: TextMorphView, startMs: Double, nowMs: Double) {
    if (view.id > 0) nativeTick(view.id, startMs, nowMs)
  }

  override fun active(view: TextMorphView, nowMs: Double) = view.id > 0 && nativeActive(view.id, nowMs)

  override fun forget(view: TextMorphView) {
    if (view.id > 0) nativeForget(view.id)
  }

  /** Text set from native code: the shadow node measures it in place of the `base` prop. */
  fun setText(view: TextMorphView, base: String, text: String) {
    if (view.id > 0) nativeSetText(view.id, base, text)
  }

  @JvmStatic private external fun nativeSetText(tag: Int, base: String, text: String)
  @JvmStatic private external fun nativeTick(tag: Int, startMs: Double, nowMs: Double)
  @JvmStatic private external fun nativeActive(tag: Int, nowMs: Double): Boolean
  /** The size the new value lays out at, in dp: [width, height], NaN when unknown. */
  @JvmStatic private external fun nativeTarget(tag: Int): DoubleArray
  @JvmStatic private external fun nativeForget(tag: Int)
}
