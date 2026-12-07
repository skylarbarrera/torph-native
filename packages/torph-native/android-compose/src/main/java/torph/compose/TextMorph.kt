package torph.compose

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import torph.core.TorphMarkStyle
import torph.core.TextMorphOptions
import torph.core.TorphNumberSymbols
import torph.core.TorphPlugin
import torph.core.TorphTextStyle
import torph.core.TextMorphView

/**
 * Compose's torph: text that morphs to each new value. It sizes itself as `Text` does and eases
 * that size from value to value, so the layout around it follows.
 *
 * ```kotlin
 * TextMorph(
 *   balance,
 *   style = TorphTextStyle(fontSize = 36f),
 *   plugins = listOf(TorphPlugin.counter(), TorphPlugin.figure),
 *   markStyles = mapOf("figure.fraction" to TorphMarkStyle(fontSize = 24f)),
 * )
 * ```
 */
@Composable
fun TextMorph(
  text: String,
  modifier: Modifier = Modifier,
  style: TorphTextStyle = TorphTextStyle(),
  options: TextMorphOptions = TextMorphOptions(),
  /** The plugin list; when set it replaces [options]' preset. */
  plugins: List<TorphPlugin>? = null,
  cursorIndex: Int? = null,
  onAnimationStart: (() -> Unit)? = null,
  onAnimationComplete: (() -> Unit)? = null,
  onAnimationCancel: (() -> Unit)? = null,
  // ---- Native additions: not in torph (see README "Native additions") ----
  /** Styles for the ranges the plugins' markers name, over [style]. */
  markStyles: Map<String, TorphMarkStyle> = emptyMap(),
  /** The separators markers read figures by; null: [options]' locale's. */
  numberSymbols: TorphNumberSymbols? = null,
  /** Eases the view's size from value to value. */
  animatesSize: Boolean = true,
) {
  AndroidView(
    factory = { TextMorphView(it) },
    modifier = modifier,
    update = { view ->
      view.style = style
      view.options = options
      plugins?.let { view.plugins = it }
      view.markStyles = markStyles
      view.numberSymbols = numberSymbols
      view.animatesSize = animatesSize
      view.onAnimationStart = onAnimationStart
      view.onAnimationComplete = onAnimationComplete
      view.onAnimationCancel = onAnimationCancel
      if (view.text != text || view.cursorIndex != cursorIndex) view.setText(text, cursorIndex)
    },
  )
}
