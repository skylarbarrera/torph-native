package com.margelo.nitro.torphnative

import torph.core.TorphExternalSizing
import torph.core.TorphTextView

/**
 * Yoga owns the size: the shadow node measures each value and eases it (cpp/TorphContainer), on
 * the morph's clock, found by the view's React tag. The shadow node works in dp; the view in px.
 */
internal object TorphReactSizing : TorphExternalSizing {
  override fun target(view: TorphTextView): IntArray? {
    if (view.id <= 0) return null
    val t = nativeTarget(view.id)
    if (t[0].isNaN()) return null
    val density = view.resources.displayMetrics.density
    return intArrayOf(Math.round(t[0] * density).toInt(), Math.round(t[1] * density).toInt())
  }

  override fun tick(view: TorphTextView, startMs: Double, nowMs: Double) {
    if (view.id > 0) nativeTick(view.id, startMs, nowMs)
  }

  override fun active(view: TorphTextView, nowMs: Double) = view.id > 0 && nativeActive(view.id, nowMs)

  override fun forget(view: TorphTextView) {
    if (view.id > 0) nativeForget(view.id)
  }

  /** Native code set the text: the shadow node measures it (an immediate commit), standing in for the prop `base`. */
  fun setText(view: TorphTextView, base: String, text: String) {
    if (view.id > 0) nativeSetText(view.id, base, text)
  }

  @JvmStatic private external fun nativeSetText(tag: Int, base: String, text: String)
  @JvmStatic private external fun nativeTick(tag: Int, startMs: Double, nowMs: Double)
  @JvmStatic private external fun nativeActive(tag: Int, nowMs: Double): Boolean
  /** The size the new value lays out at, in dp: [width, height], NaN when unknown. */
  @JvmStatic private external fun nativeTarget(tag: Int): DoubleArray
  @JvmStatic private external fun nativeForget(tag: Int)
}
