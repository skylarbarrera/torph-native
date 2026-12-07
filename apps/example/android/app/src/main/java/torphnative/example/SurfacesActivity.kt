package torphnative.example

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.text.SpannableString
import android.text.Spanned
import android.text.style.AbsoluteSizeSpan
import android.util.TypedValue
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.ComposeView
import androidx.core.content.res.ResourcesCompat
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import torph.compose.TorphText
import torph.core.TorphMarkStyle
import torph.core.TorphNumberSymbols
import torph.core.TorphPlugin
import torph.core.TorphTextStyle
import torph.core.TorphTextView
import java.io.File
import kotlin.math.ceil

/**
 * The plugin API checked on Android Views and Compose (tools/motion-compare/surfaces.ts):
 * `adb shell am start -n torphnative.example/.SurfacesActivity`; writes files/surfaces/results.json.
 */
class SurfacesActivity : ComponentActivity() {
  /** One surface under test, as a host app would use it. */
  private interface Host {
    val name: String
    val root: View
    /** The core view that draws (its size is what layout gives it). */
    val morph: TorphTextView?
    val starts: Int
    fun set(text: String, plugins: List<TorphPlugin>, marks: Map<String, TorphMarkStyle>, symbols: TorphNumberSymbols?)
  }

  private lateinit var face: Typeface
  private val style by lazy { TorphTextStyle(typeface = face, fontSize = 64f, color = Color.BLACK, allowFontScaling = false) }

  /** Views: the view's own properties, sized by its own measure. */
  private inner class ViewsHost : Host {
    override val name = "views"
    private val view = TorphTextView(this@SurfacesActivity)
    override val root: View = FrameLayout(this@SurfacesActivity).apply {
      addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT))
    }
    override val morph get() = view
    override var starts = 0
    init {
      view.style = style
      view.onAnimationStart = { starts++ }
    }
    override fun set(text: String, plugins: List<TorphPlugin>, marks: Map<String, TorphMarkStyle>, symbols: TorphNumberSymbols?) {
      view.plugins = plugins
      view.markStyles = marks
      view.numberSymbols = symbols
      if (view.text != text) view.setText(text)
    }
  }

  /** Compose: TorphText with its parameters. */
  private inner class ComposeHost : Host {
    override val name = "compose"
    private var text by mutableStateOf("")
    private var plugins by mutableStateOf(listOf<TorphPlugin>())
    private var marks by mutableStateOf(mapOf<String, TorphMarkStyle>())
    private var symbols by mutableStateOf<TorphNumberSymbols?>(null)
    override var starts = 0
    override val root: View = ComposeView(this@SurfacesActivity).apply {
      setContent {
        Box {
          TorphText(text, style = style, plugins = plugins, markStyles = marks, numberSymbols = symbols, onAnimationStart = { starts++ })
        }
      }
    }
    override val morph: TorphTextView? get() = find(root)
    override fun set(text: String, plugins: List<TorphPlugin>, marks: Map<String, TorphMarkStyle>, symbols: TorphNumberSymbols?) {
      this.plugins = plugins
      this.marks = marks
      this.symbols = symbols
      this.text = text
    }
    private fun find(v: View): TorphTextView? {
      if (v is TorphTextView) return v
      if (v is ViewGroup) for (i in 0 until v.childCount) find(v.getChildAt(i))?.let { return it }
      return null
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    // The local-only face when present (apps/example/local/), else Inter.
    val local = resources.getIdentifier("ftregolaneue_bold", "font", packageName)
    face = ResourcesCompat.getFont(this, if (local != 0) local else R.font.inter_semibold)!!
    val stage = FrameLayout(this).apply { setBackgroundColor(Color.WHITE) }
    setContentView(stage)
    lifecycleScope.launch {
      val results = JSONObject()
      for (host in listOf<Host>(ViewsHost(), ComposeHost())) {
        stage.addView(host.root, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(200)).apply { topMargin = dp(120); leftMargin = dp(20) })
        results.put(host.name, steps(host))
        stage.removeView(host.root)
      }
      val dir = File(filesDir, "surfaces").apply { mkdirs() }
      File(dir, "results.json").writeText(results.toString(2))
      File(dir, "DONE").writeText("done")
    }
  }

  private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

  /** The size a plain TextView of the same runs takes, px: [start, end) at `cents` (dp). */
  private fun reference(cents: Float?, start: Int = 6, end: Int = 9): IntArray {
    fun px(v: Float) = ceil(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics)).toInt()
    val s = SpannableString("$1,204.42")
    if (cents != null) s.setSpan(AbsoluteSizeSpan(px(cents)), start, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    val tv = TextView(this).apply {
      typeface = face
      setTextSize(TypedValue.COMPLEX_UNIT_PX, px(64f).toFloat())
      includeFontPadding = true
      setPadding(0, 0, 0, 0)
      text = s
    }
    tv.measure(View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
    return intArrayOf(tv.measuredWidth, tv.measuredHeight)
  }

  private fun snapshot(host: Host): Bitmap? {
    val m = host.morph ?: return null
    if (m.width == 0) return null
    val b = Bitmap.createBitmap(m.width + 32, m.height + 32, Bitmap.Config.ARGB_8888)
    val c = Canvas(b)
    c.drawColor(Color.WHITE)
    c.translate(16f, 16f)
    m.draw(c)
    return b
  }

  private fun size(host: Host) = intArrayOf(host.morph?.width ?: 0, host.morph?.height ?: 0)

  private suspend fun steps(host: Host): JSONObject {
    val out = JSONObject()
    val look = listOf(TorphPlugin.counter(), TorphPlugin.figure)
    val fill = TorphPlugin.fill(listOf(Color.rgb(123, 97, 255), Color.rgb(58, 209, 255)))
    fun cents(size: Float, color: Int? = null) =
      mapOf("figure.point" to TorphMarkStyle(fontSize = size), "figure.fraction" to TorphMarkStyle(fontSize = size, color = color))

    // 1. Plugins and mark styles: the size a plain TextView of the same runs takes.
    host.set("$1,204.42", look, cents(44f), null)
    delay(900)
    val plain = size(host)
    val ref44 = reference(44f)
    out.put("plain", JSONObject().put("w", plain[0]).put("h", plain[1]).put("refW", ref44[0]).put("refH", ref44[1]))

    // 2. A colour only: same size, new pixels, no morph.
    var snap = snapshot(host)
    var starts = host.starts
    host.set("$1,204.42", look, cents(44f, Color.RED), null)
    delay(500)
    out.put("color", JSONObject().put("sameSize", size(host).contentEquals(plain))
      .put("repainted", snapshot(host)?.sameAs(snap) == false).put("morphs", host.starts - starts))

    // 3. A colour under an opaque fill: nothing changes.
    host.set("$1,204.42", look + fill, cents(44f), null)
    delay(700)
    snap = snapshot(host)
    starts = host.starts
    host.set("$1,204.42", look + fill, cents(44f, Color.BLUE), null)
    delay(500)
    out.put("fillColor", JSONObject().put("sameSize", size(host).contentEquals(plain))
      .put("samePixels", snapshot(host)?.sameAs(snap) == true).put("morphs", host.starts - starts))

    // 4. A size: the view eases through the widths between, to the new reference.
    host.set("$1,204.42", look, cents(44f), null)
    delay(700)
    val from = size(host)[0]
    host.set("$1,204.42", look, cents(30f), null)
    val widths = JSONArray()
    repeat(45) {
      delay(16)
      widths.put(size(host)[0])
    }
    delay(300)
    val to = size(host)[0]
    val between = (0 until widths.length()).any { widths.getInt(it) in (to + 1) until from }
    out.put("size", JSONObject().put("from", from).put("to", to).put("refTo", reference(30f)[0]).put("between", between).put("widths", widths))

    // 5. Toggles on one string: the marker off and on, then German separators.
    host.set("$1,204.42", listOf(TorphPlugin.counter()), cents(44f), null)
    delay(900)
    val unmarked = size(host)[0]
    host.set("$1,204.42", look, cents(44f), null)
    delay(900)
    val marked = size(host)[0]
    host.set("$1,204.42", look, cents(44f), TorphNumberSymbols(",", "."))
    delay(900)
    // German separators: "1,204" with the comma as its point, so only ",204" is the fraction.
    out.put("toggle", JSONObject().put("unmarked", unmarked).put("ref64", reference(null)[0]).put("marked", marked)
      .put("ref44", ref44[0]).put("german", size(host)[0]).put("refDe", reference(44f, 2, 6)[0]))
    return out
  }
}
