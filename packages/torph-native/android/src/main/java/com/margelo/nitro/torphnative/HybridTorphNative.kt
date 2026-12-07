package com.margelo.nitro.torphnative

import android.graphics.Bitmap
import android.graphics.Color
import android.util.Base64
import android.view.View
import com.facebook.proguard.annotations.DoNotStrip
import com.facebook.react.uimanager.ThemedReactContext
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import torph.core.TorphMorphOptions
import torph.core.TorphMarkStyle
import torph.core.TorphNumberSymbols
import torph.core.TorphTextAlign
import torph.core.TorphTextStyle
import torph.core.TorphTextView
import java.io.ByteArrayOutputStream

/** Nitro's object: plain stored props, handed to the core view (torph.core) once per commit. */
@DoNotStrip
class HybridTorphNative(val context: ThemedReactContext) : HybridTorphNativeSpec() {
  companion object : HybridTorphNativeSpec.Companion {}

  private val morph = TorphTextView(context).apply {
    styler = TorphReactStyler
    externalSizing = TorphReactSizing
  }
  override val view: View = morph

  override var text: String = ""
  override var fontFamily: String = ""
  override var fontSize: Double = 14.0
  override var fontWeight: Double = Double.NaN
  override var lineHeight: Double = Double.NaN
  override var letterSpacing: Double = Double.NaN
  override var color: String = "#000000"
  override var allowFontScaling: Boolean = true
  override var textAlign: String = ""
  override var fontVariant: String = ""
  override var markStyles: Array<MarkStyle> = emptyArray()
  override var numberSymbols: NumberSymbols = NumberSymbols(".", ",")
  override var preset: String = "classic"
  override var duration: Double = Double.NaN
  override var ease: String = ""
  override var locale: String = ""
  override var cursorIndex: Double = Double.NaN
  override var rowKeys: Array<String> = emptyArray()
  override var maskSide: String = ""
  override var disabled: Boolean = false
  override var respectReducedMotion: Boolean = true
  override var debug: Boolean = false
  override var onAnimationStart: Callback<() -> Unit> = Callback.Arity0 { }
  override var onAnimationComplete: Callback<() -> Unit> = Callback.Arity0 { }
  override var onAnimationCancel: Callback<() -> Unit> = Callback.Arity0 { }

  init {
    morph.onAnimationStart = { onAnimationStart.callAndForget() }
    morph.onAnimationComplete = { onAnimationComplete.callAndForget() }
    morph.onAnimationCancel = { onAnimationCancel.callAndForget() }
  }

  /** Unmounted: the shadow node's size entry and the engine go with it. */
  override fun onDropView() = morph.drop()

  override fun afterUpdate() {
    // NaN and '' are unset, as <Text> leaves an unset style prop empty.
    val style = TorphTextStyle(
      fontFamily = fontFamily.ifEmpty { null },
      fontSize = fontSize.toFloat(),
      fontWeight = if (fontWeight.isNaN()) null else fontWeight.toInt(),
      lineHeight = if (lineHeight.isNaN()) null else lineHeight.toFloat(),
      letterSpacing = if (letterSpacing.isNaN()) null else letterSpacing.toFloat(),
      color = Color.parseColor(color),
      allowFontScaling = allowFontScaling,
      textAlign = when (textAlign) {
        "left" -> TorphTextAlign.LEFT
        "center" -> TorphTextAlign.CENTER
        "right" -> TorphTextAlign.RIGHT
        else -> null
      },
      fontVariant = fontVariant.split(' ').filter { it.isNotEmpty() }.ifEmpty { null },
    )
    // The plugins' named ranges, as the core view takes them ('' and NaN unset).
    val marks = markStyles.associate { m ->
      m.name to TorphMarkStyle(
        fontFamily = m.fontFamily.ifEmpty { null },
        fontSize = if (m.fontSize.isNaN()) null else m.fontSize.toFloat(),
        fontWeight = if (m.fontWeight.isNaN()) null else m.fontWeight.toInt(),
        color = if (m.color.isEmpty()) null else Color.parseColor(m.color),
        letterSpacing = if (m.letterSpacing.isNaN()) null else m.letterSpacing.toFloat(),
      )
    }
    // JS read them from Intl: the shadow node measures with the same ones.
    val symbols = TorphNumberSymbols(numberSymbols.decimal, numberSymbols.group)
    val options = TorphMorphOptions(
      preset = preset,
      durationMs = if (duration.isNaN()) null else duration,
      ease = ease,
      locale = locale,
      disabled = disabled,
      respectReducedMotion = respectReducedMotion,
      debug = debug,
    )
    // The prop is what shows, unless native code set text since and the prop hasn't changed.
    nativeText?.let { if (it.base != text) nativeText = null }
    val shown = nativeText
    val cursor = if (shown != null) shown.cursor else if (cursorIndex.isNaN()) null else cursorIndex.toInt()
    // rows' keys for what shows: native code's with its text, else the prop's.
    morph.rowKeys = if (shown != null) shown.keys else rowKeys.takeIf { it.isNotEmpty() }?.toList()
    // mask's side likewise.
    morph.maskSide = if (shown != null) shown.side else maskSide.ifEmpty { null }
    morph.update(shown?.text ?: text, cursor, style, options, marks, symbols)
  }

  /** Text native code set (a shared value), standing in for the `text` prop until that prop changes. */
  private class NativeText(val base: String, val text: String, val cursor: Int?, val keys: List<String>?, val side: String? = null)
  private var nativeText: NativeText? = null

  override fun showText(text: String, cursorIndex: Double) = show(text, cursorIndex, null)

  /** As showText, with rows' keys a worklet computed on the UI runtime. */
  override fun showTextWithKeys(text: String, cursorIndex: Double, rowKeys: Array<String>) =
    show(text, cursorIndex, rowKeys.toList())

  /** As showTextWithKeys, with mask's side (its `from` worklet's result on the UI runtime). */
  override fun showTextWithSide(text: String, cursorIndex: Double, rowKeys: Array<String>, side: String) =
    show(text, cursorIndex, rowKeys.takeIf { it.isNotEmpty() }?.toList(), side)

  private fun show(text: String, cursorIndex: Double, keys: List<String>?, side: String? = null) {
    val set = NativeText(this.text, text, if (cursorIndex.isNaN()) null else cursorIndex.toInt(), keys, side)
    val apply = {
      nativeText = set
      // The shadow node measures it first (an immediate commit), then the view morphs to it.
      android.os.Trace.beginSection("torph.sizing")
      TorphReactSizing.setText(morph, set.base, set.text)
      android.os.Trace.endSection()
      android.os.Trace.beginSection("torph.setText")
      // rows' keys travel with the change.
      morph.rowKeys = set.keys
      morph.maskSide = set.side
      morph.setText(set.text, set.cursor)
      android.os.Trace.endSection()
    }
    // A worklet calls on the UI (main) thread: show it in this frame.
    if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) apply() else morph.post { apply() }
  }

  override fun seek(ms: Double) = morph.seek(ms)

  /** What the screen shows (blur and all, as RenderEffect never reaches a software canvas), two frames on. */
  override fun snapshot(padding: Double): Promise<String> {
    val promise = Promise<String>()
    val window = context.currentActivity?.window
    if (window == null) {
      promise.reject(IllegalStateException("not on screen"))
      return promise
    }
    if (padding < 0) {
      // Testing: snapshot(-1 - p) is a scripted view's capture, box by box, as JSON (TorphScriptProbe).
      val px = ((-1 - padding) * context.resources.displayMetrics.density).toInt()
      morph.post {
        torph.core.TorphScriptProbe.capture(morph, window, px) { json ->
          if (json == null) promise.reject(IllegalStateException("no scripted view")) else promise.resolve(json)
        }
      }
      return promise
    }
    morph.snapshot(window, (padding * context.resources.displayMetrics.density).toInt()) { bitmap ->
      if (bitmap == null) {
        promise.reject(IllegalStateException("not on screen"))
      } else {
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
        promise.resolve(Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP))
      }
    }
    return promise
  }
}
