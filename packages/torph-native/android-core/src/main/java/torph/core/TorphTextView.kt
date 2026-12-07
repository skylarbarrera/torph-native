package torph.core

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Rect
import android.graphics.Typeface
import android.os.Handler
import android.os.Looper
import android.text.Layout
import android.text.Spannable
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.TextPaint
import android.text.style.AbsoluteSizeSpan
import android.text.style.AlignmentSpan
import android.text.style.CharacterStyle
import android.text.style.ForegroundColorSpan
import android.text.style.LineHeightSpan
import android.text.style.MetricAffectingSpan
import android.text.style.TypefaceSpan
import android.util.TypedValue
import android.view.Choreographer
import android.view.Gravity
import android.view.PixelCopy
import android.view.View
import android.view.Window
import android.widget.FrameLayout
import androidx.appcompat.widget.AppCompatTextView
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt

/**
 * How text looks. Sizes are in sp (scaled with the user's font size when [allowFontScaling]),
 * as React Native's <Text> takes them; null is unset (an explicit 0 letter spacing differs).
 */
data class TorphTextStyle(
  /** A font family name; null for the system font. [typeface] wins when both are set. */
  val fontFamily: String? = null,
  /** A typeface the app already loaded (res/font, assets). */
  val typeface: Typeface? = null,
  val fontSize: Float = 14f,
  /** 100–900; null: the typeface's own. */
  val fontWeight: Int? = null,
  val lineHeight: Float? = null,
  val letterSpacing: Float? = null,
  val color: Int = Color.BLACK,
  val allowFontScaling: Boolean = true,
  /** Where lines sit in the view's width; null: the start (React Native's unset textAlign). */
  val textAlign: TorphTextAlign? = null,
  /** React Native's fontVariant names ('tabular-nums', 'small-caps', …); null or empty: the font's own. */
  val fontVariant: List<String>? = null,
)

/**
 * [TorphTextStyle.fontVariant] as Paint.fontFeatureSettings, as React Native writes it
 * (TextAttributeProps.setFontVariant); null when nothing is set.
 */
fun torphFontFeatures(variant: List<String>?): String? {
  if (variant.isNullOrEmpty()) return null
  val ordinals = listOf("one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
    "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty")
  val features = variant.mapNotNull { v ->
    when (v) {
      "small-caps" -> "'smcp'"
      "oldstyle-nums" -> "'onum'"
      "lining-nums" -> "'lnum'"
      "tabular-nums" -> "'tnum'"
      "proportional-nums" -> "'pnum'"
      else -> v.removePrefix("stylistic-").takeIf { v.startsWith("stylistic-") }?.let { ordinals.indexOf(it) }
        ?.takeIf { it >= 0 }?.let { "'ss%02d'".format(it + 1) }
    }
  }
  return if (features.isEmpty()) null else features.joinToString(", ")
}

enum class TorphTextAlign { LEFT, CENTER, RIGHT }

/** What a marker's named range sets over the view's style (sizes in sp); null leaves a field as it is. */
data class TorphMarkStyle(
  val fontFamily: String? = null,
  val fontSize: Float? = null,
  /** 100–900. */
  val fontWeight: Int? = null,
  val color: Int? = null,
  val letterSpacing: Float? = null,
)

/** A locale's number separators, which markers read figures by. */
data class TorphNumberSymbols(val decimal: String, val group: String) {
  companion object {
    /** The separators a locale formats numbers with. */
    fun of(locale: java.util.Locale): TorphNumberSymbols {
      val s = java.text.DecimalFormatSymbols.getInstance(locale)
      return TorphNumberSymbols(s.decimalSeparator.toString(), s.groupingSeparator.toString())
    }
  }
}

/**
 * A torph plugin: one member of the plugin list the engine composes. Looks and trend compose as
 * upstream torph's plugins do (a look's text override wins unless an earlier plugin handles that
 * phase, so [classic, wave()] moves text by wave; a later trend adds its flash); markers
 * ([figure]) and decorations ([fill]) sit beside them. Add your own as extension functions on the
 * companion, or name any engine member with the constructor.
 */
data class TorphPlugin(
  /** The engine's member string: a name with its options as a query. */
  val member: String,
) {
  /** rows' key option: what identifies a line between values (a native closure, never serialised). */
  var rowKey: ((String) -> String)? = null
    private set
  internal fun rowKeyFrom(key: (String) -> String) { rowKey = key }
  /**
   * mask's `from` as a function: called with the value shown and the new one, it names the side
   * the new text comes in from ("below", "above", "left" or "right"); a native closure, never serialised.
   */
  var maskFrom: ((from: String, to: String) -> String)? = null
    private set
  internal fun maskFromOf(pick: (from: String, to: String) -> String) { maskFrom = pick }

  companion object {
    /**
     * Values are percent-encoded (so "&", "|", "=", "?", "%" and "," survive); a list is its
     * encoded items joined by ",". The engine decodes them.
     */
    private fun with(name: String, vararg options: Pair<String, Any?>): TorphPlugin {
      val query = options.filter { it.second != null }.joinToString("&") { (k, v) ->
        val value = if (v is List<*>) v.joinToString(",") { encode(it.toString()) } else encode(v.toString())
        "$k=$value"
      }
      return TorphPlugin(if (query.isEmpty()) name else "$name?$query")
    }
    /** encodeURIComponent's unreserved set kept, every other UTF-8 byte as %XX. */
    internal fun encode(value: String): String {
      val out = StringBuilder()
      for (b in value.toByteArray(Charsets.UTF_8)) {
        val c = b.toInt() and 0xFF
        if ((c in 'A'.code..'Z'.code) || (c in 'a'.code..'z'.code) || (c in '0'.code..'9'.code) || "-_.!~*'()".indexOf(c.toChar()) >= 0)
          out.append(c.toChar())
        else
          out.append('%').append(String.format("%02X", c))
      }
      return out.toString()
    }
    private fun hex(c: Int) = if (Color.alpha(c) == 255) String.format("%06X", c and 0xFFFFFF) else String.format("%08X", c)
    /** A CSS colour, "#rrggbb" or "#rrggbbaa" (upstream's options are CSS colours). */
    private fun css(c: Int) = if (Color.alpha(c) == 255) String.format("#%06X", c and 0xFFFFFF)
      else String.format("#%06X%02X", c and 0xFFFFFF, Color.alpha(c))

    val classic = TorphPlugin("classic")
    fun blur(amount: String? = null, rise: String? = null, stagger: Double? = null) =
      with("blur", "amount" to amount, "rise" to rise, "stagger" to stagger)
    fun slot(down: Boolean = false) = with("slot", "direction" to (if (down) "down" else null))
    fun wave(height: String? = null, stagger: Double? = null) = with("wave", "height" to height, "stagger" to stagger)
    /**
     * What arrives comes into place from behind its line, and what leaves goes out of it. [from]:
     * "below" (default), "above", "left", "right" or "auto"; [tilt]: how far text tips back, in
     * degrees (0 slides flat).
     */
    fun mask(stagger: Double? = null, cascade: String? = null, letters: Boolean? = null, from: String? = null,
             bounce: Boolean? = null, clear: Double? = null, tilt: Double? = null) =
      with("mask", "tilt" to tilt, "stagger" to stagger, "cascade" to cascade, "letters" to letters, "from" to from,
        "bounce" to bounce, "clear" to clear)
    /**
     * mask, with [from] picking the side per change: called with the value shown and the new one on
     * the view's thread, it returns "below", "above", "left" or "right".
     */
    fun mask(from: (from: String, to: String) -> String, stagger: Double? = null, cascade: String? = null,
             letters: Boolean? = null, bounce: Boolean? = null, clear: Double? = null, tilt: Double? = null) =
      mask(stagger, cascade, letters, "fn", bounce, clear, tilt).also { it.maskFromOf(from) }
    /** The whole value is one face of a turning barrel: [direction] "up" (default) or "down". */
    fun roll(direction: String? = null) = with("roll", "direction" to direction)
    /** Each place turns over in place to its new character: [stagger] between characters, a share (0.08). */
    fun reveal(stagger: Double? = null) = with("reveal", "stagger" to stagger)
    /** Each changing letter steps through look-alike glyphs: [families] (upstream's by default), [rate] ms each (45). */
    fun lookalike(families: List<String>? = null, rate: Double? = null) = with("lookalike", "families" to families, "rate" to rate)
    /** Arriving text scrambles into place, leaving text scrambles away: [glyphs], [rate] ms (40), [stagger] (0.08). */
    fun scramble(glyphs: String? = null, rate: Double? = null, stagger: Double? = null) =
      with("scramble", "glyphs" to glyphs, "rate" to rate, "stagger" to stagger)
    /** A departure board: each place flips round its drum [glyphs] to the new letter, at most [flips] (6). */
    fun flap(glyphs: String? = null, flips: Int? = null) = with("flap", "glyphs" to glyphs, "flips" to flips)
    fun trend(up: Int? = null, down: Int? = null) = with("trend", "up" to up?.let(::hex), "down" to down?.let(::hex))
    /** New text flickers on like a neon tube warming up, glowing as it does; leaving text buzzes off. [color]: the glow (the text's own). */
    fun neon(color: Int? = null) = with("neon", "color" to color?.let(::css))
    // glitch is cut (step 8): its device oracle didn't pass after one optimisation pass (see tools/motion-compare/README.md); the engine keeps glitchSpec, goldens-tested, with no public surface.
    fun odometer(trend: String? = null) = with("odometer", "trend" to trend)
    /**
     * Letter by letter, text inflates in past full size and settles; old text swells and pops away.
     * [overshoot]: how far past full size, a share of its size (0.2); [stagger]: between letters, a
     * share of the duration (0.1).
     */
    fun inflate(overshoot: Double? = null, stagger: Double? = null) =
      with("inflate", "overshoot" to overshoot, "stagger" to stagger)
    /** A letter that only changes case keeps its box, and pops to the new one in place. */
    val caseless = TorphPlugin("caseless")
    /**
     * New letters pop in outward from where the text changed. [spread]: most delay per letter out
     * from the change, a share of the duration (0.06).
     */
    fun ripple(spread: Double? = null) = with("ripple", "spread" to spread)
    /**
     * Identifiers and paths change at their joins (getUserName → getUserEmail keeps getUser); it
     * moves by the other plugins in the list (or the engine's own).
     */
    val tokens = TorphPlugin("tokens")
    /**
     * Each line is one box, known by its text, so a reordered list slides every row to its new
     * place; a kept row whose text changed blinks. (A key function isn't supported natively yet.)
     */
    val rows = TorphPlugin("rows")
    /**
     * rows with a [key]: what identifies a line between values (the whole line by default), called
     * with each line of every new value, on the view's thread.
     */
    fun rows(key: (String) -> String) = TorphPlugin("rows").also { it.rowKeyFrom(key) }
    /**
     * A figure counts through the values between, quick at first and slowing as it arrives: [time]
     * in ms (1000), [steps] values on the way (24). Each step is its own morph.
     */
    fun countup(time: Double? = null, steps: Int? = null) = with("countup", "time" to time, "steps" to steps)
    /** New text slams down like a rubber stamp, and the line shudders when it lands: [lift] (1.8). */
    fun stamp(lift: Double? = null) = with("stamp", "lift" to lift)
    /** Old text backspaces from the end, then the new text types in, caret and all: [keystroke] ms (45). */
    fun typewriter(keystroke: Double? = null) = with("typewriter", "keystroke" to keystroke)
    /**
     * Leaving text curls up and away like smoke, a letter at a time; new text condenses out of the
     * haze: [rise], how far leaving text rises in em (1.4).
     */
    fun smoke(rise: Double? = null) = with("smoke", "rise" to rise)
    /**
     * Like a cartoon: letters hop to new places, crouching, stretching and landing with a splat; new
     * ones drop in and bounce, old ones pop away: [stretch], the most a letter stretches as a share
     * of its size (0.5); [hop], how high it hops, a CSS length in em or px ("0.6em").
     */
    fun squash(stretch: Double? = null, hop: String? = null) = with("squash", "stretch" to stretch, "hop" to hop)
    /** A host app's counting label: "roll" (default), "direction" or "shift". */
    fun counter(mode: String? = null) = with("counter", "mode" to mode)
    /**
     * A changed word swaps whole, instead of morphing the letters it shares; it moves by the other
     * plugins in the list (or the engine's own fade).
     */
    val words = TorphPlugin("words")
    /** A marker: names each figure's parts, 'figure.prefix' … 'figure.suffix', for markStyles. */
    val figure = TorphPlugin("figure")
    /** A decoration: fills the text left to right with [colors] (one: solid), replacing its colour. */
    fun fill(colors: List<Int>) = with("fill", "colors" to colors.map { hex(it) })
  }
}

/**
 * The value styled run by run (the marks' fields over [style]), nudged points marked, lines
 * aligned by [TorphTextStyle.textAlign].
 */
internal fun TorphTextStyler.styled(context: Context, text: String, style: TorphTextStyle, marks: TorphMarks): Spannable {
  val out = SpannableStringBuilder()
  for (run in marks.runs) {
    val s = style.copy(
      fontFamily = run.fontFamily ?: style.fontFamily,
      fontSize = run.fontSize ?: style.fontSize,
      fontWeight = run.fontWeight ?: style.fontWeight,
      letterSpacing = run.letterSpacing ?: style.letterSpacing,
      color = run.color ?: style.color,
    )
    out.append(build(context, text.substring(run.start, run.end), s))
  }
  // counter's point nudge: the point drawn 5pt left, nothing after it moving.
  for (at in marks.pointNudges) {
    if (at <= 0 || at >= out.length) continue
    out.setSpan(TorphPointNudgeSpan(-5f * context.resources.displayMetrics.density), at, at + 1, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
  }
  style.textAlign?.let { align ->
    val a = when (align) {
      TorphTextAlign.LEFT -> Layout.Alignment.ALIGN_NORMAL
      TorphTextAlign.CENTER -> Layout.Alignment.ALIGN_CENTER
      TorphTextAlign.RIGHT -> Layout.Alignment.ALIGN_OPPOSITE
    }
    // A marker the paragraph reads into its gravity (as React Native aligns), not a layout span.
    out.setSpan(TorphAlignSpan(a), 0, out.length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
  }
  return out
}

/** The value's textAlign, read into the paragraph's gravity. */
class TorphAlignSpan(val alignment: Layout.Alignment)

/**
 * counter's point nudge: its character is drawn `dx` px off its place, layout and kerning
 * untouched (a marker the renderer and the paragraph read; it changes no metrics).
 */
class TorphPointNudgeSpan(val dx: Float)

/** torph's options (torph.dev/docs/options). */
data class TorphMorphOptions(
  /** 'classic' | 'blur' | 'slot' | 'slot-down' | 'wave', options as a query ('blur?amount=0.1em'). */
  val preset: String = "classic",
  /** Milliseconds per morph; null: 400, or a spring's own. */
  val durationMs: Double? = null,
  /** A CSS easing (keyword, cubic-bezier(), linear()) or 'spring(stiffness, damping, mass, precision)'. */
  val ease: String = "",
  /** For splitting words and reading numbers; '' = 'en'. */
  val locale: String = "",
  val disabled: Boolean = false,
  val respectReducedMotion: Boolean = true,
  /** Outline the boxes the engine moves. */
  val debug: Boolean = false,
)

/** Turns text and a style into the spans the view lays out and draws. */
interface TorphTextStyler {
  fun build(context: Context, text: String, style: TorphTextStyle): Spannable
}

/**
 * Android's own styling, laid out as React Native and the web lay text out: a set line height
 * centres the font's line in it (half-leading), with React Native's rounding.
 */
object TorphSystemStyler : TorphTextStyler {
  override fun build(context: Context, text: String, style: TorphTextStyle): Spannable {
    val metrics = context.resources.displayMetrics
    val unit = if (style.allowFontScaling) TypedValue.COMPLEX_UNIT_SP else TypedValue.COMPLEX_UNIT_DIP
    fun px(v: Float) = TypedValue.applyDimension(unit, v, metrics)
    val sizePx = ceil(px(style.fontSize)).toInt()
    val sb = SpannableStringBuilder(text)
    val spans = mutableListOf<Any>(ForegroundColorSpan(style.color))
    style.letterSpacing?.let { spans += TorphLetterSpacingSpan(px(it) / sizePx) }
    spans += AbsoluteSizeSpan(sizePx)
    val base = style.typeface ?: style.fontFamily?.let { Typeface.create(it, Typeface.NORMAL) }
    if (base != null || style.fontWeight != null) {
      val face = base ?: Typeface.DEFAULT
      spans += TypefaceSpan(style.fontWeight?.let { Typeface.create(face, it, false) } ?: face)
    }
    style.lineHeight?.let { spans += TorphLineHeightSpan(px(it)) }
    torphFontFeatures(style.fontVariant)?.let { spans += TorphFontFeatureSpan(it) }
    for (span in spans) sb.setSpan(span, 0, sb.length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
    return sb
  }
}

/** React Native's letter spacing: em of the font size. */
class TorphLetterSpacingSpan(private val spacing: Float) : MetricAffectingSpan() {
  override fun updateDrawState(paint: TextPaint) = apply(paint)
  override fun updateMeasureState(paint: TextPaint) = apply(paint)
  private fun apply(paint: TextPaint) {
    if (!spacing.isNaN()) paint.letterSpacing = spacing
  }
}

/** OpenType features (fontVariant), for measuring and drawing alike. */
class TorphFontFeatureSpan(private val features: String) : MetricAffectingSpan() {
  override fun updateDrawState(paint: TextPaint) = apply(paint)
  override fun updateMeasureState(paint: TextPaint) = apply(paint)
  private fun apply(paint: TextPaint) {
    paint.fontFeatureSettings = features
  }
}

/** React Native's line height: the font's line centred in the set height. */
class TorphLineHeightSpan(height: Float) : LineHeightSpan {
  private val lineHeight: Int = ceil(height.toDouble()).toInt()
  override fun chooseHeight(text: CharSequence, start: Int, end: Int, spanstartv: Int, v: Int, fm: Paint.FontMetricsInt) {
    val leading = lineHeight - ((-fm.ascent) + fm.descent)
    fm.ascent -= ceil(leading / 2.0f).toInt()
    fm.descent += floor(leading / 2.0f).toInt()
    if (start == 0) fm.top = fm.ascent
    if (end == text.length) fm.bottom = fm.descent
  }
}

/**
 * A layout system that sizes the view itself (React Native's Yoga): it measures each value apart
 * from drawing and eases the size on the morph's clock. Without one, the view sizes itself
 * (onMeasure) and eases its own size. Sizes in px.
 */
interface TorphExternalSizing {
  /** The size the current value lays out at, px: [width, height], or null until known. */
  fun target(view: TorphTextView): IntArray?
  fun tick(view: TorphTextView, startMs: Double, nowMs: Double)
  fun active(view: TorphTextView, nowMs: Double): Boolean
  fun forget(view: TorphTextView)
}

/** A paragraph configured as a freshly created ReactTextView after its first update (RN 0.86). */
@SuppressLint("ViewConstructor")
internal class TorphParagraph(context: Context, spanned: Spannable) : AppCompatTextView(context) {
  init {
    breakStrategy = Layout.BREAK_STRATEGY_HIGH_QUALITY
    justificationMode = Layout.JUSTIFICATION_MODE_NONE
    // Unlimited lines, so no ellipsis.
    ellipsize = null
    show(spanned)
  }

  /** A new value in this paragraph (a snap reuses the view rather than making another). */
  fun show(spanned: Spannable) {
    // A detached paragraph taking a new value: TextView reads its params to relayout (the
    // defaults a FrameLayout child gets, so attaching it later changes nothing).
    if (layoutParams == null) layoutParams = android.view.ViewGroup.LayoutParams(android.view.ViewGroup.LayoutParams.MATCH_PARENT, android.view.ViewGroup.LayoutParams.MATCH_PARENT)
    setText(spanned)
    // textAlign as React Native sets it, by gravity (TextLayoutManager.getTextGravity); an LTR
    // paragraph with none: LEFT, whatever the script.
    val align = spanned.getSpans(0, spanned.length, TorphAlignSpan::class.java).firstOrNull()?.alignment
    val horizontal = when (align) {
      Layout.Alignment.ALIGN_CENTER -> Gravity.CENTER_HORIZONTAL
      Layout.Alignment.ALIGN_OPPOSITE -> Gravity.RIGHT
      else -> Gravity.LEFT
    }
    gravity = horizontal or (gravity and Gravity.VERTICAL_GRAVITY_MASK)
  }

  // The owner measures and places this view itself: a new value marks it for that, without a
  // layout pass up the whole window.
  override fun requestLayout() = forceLayout()

  // A nudged point: the runs either side drawn as TextView would draw them (whole-line shaping),
  // the point between them its nudge off its place.
  override fun onDraw(canvas: android.graphics.Canvas) {
    val spanned = text as? Spannable ?: return super.onDraw(canvas)
    val nudge = spanned.getSpans(0, spanned.length, TorphPointNudgeSpan::class.java).firstOrNull()
    if (nudge == null || layout == null) return super.onDraw(canvas)
    val at = spanned.getSpanStart(nudge)
    val source = TorphSource(spanned, this, width, height)
    for ((s, e) in listOf(0 to at, at to at + 1, at + 1 to spanned.length)) if (e > s) source.draw(canvas, s, e)
  }
}

/**
 * Text that morphs to each new value (torph), drawn with Android's own text stack. Use it from
 * Android views directly, wrap it for Compose, or through the React Native component.
 */
open class TorphTextView(context: Context) : FrameLayout(context) {
  /** The value shown. Set it with [setText]. */
  var text: String = ""
    private set
  /** The caret for a single-number value (upstream cursorIndex): caret matching instead of place matching. */
  var cursor: Int? = null
    private set
  var style = TorphTextStyle()
    set(value) {
      if (value != field) {
        field = value
        requestRender()
      }
    }
  var options = TorphMorphOptions()
    set(value) {
      if (value != field) {
        field = value
        requestRender()
      }
    }
  var styler: TorphTextStyler = TorphSystemStyler
    set(value) {
      field = value
      shown = null
      requestRender()
    }
  /** The plugin list, as the engine composes it (sets [options]' preset). */
  var plugins: List<TorphPlugin>
    get() = options.preset.split('|').map { m ->
      TorphPlugin(m).also { p ->
        if (m == "rows") rowKey?.let { p.rowKeyFrom(it) }
        if (maskFn(m)) maskFrom?.let { p.maskFromOf(it) }
      }
    }
    set(value) {
      rowKey = value.firstNotNullOfOrNull { it.rowKey }
      maskFrom = value.firstNotNullOfOrNull { it.maskFrom }
      options = options.copy(preset = if (value.isEmpty()) "classic" else value.joinToString("|") { it.member })
    }
  /** rows' keys for [value]: the host's, else the closure's, else none (each line its own key). */
  private fun rowKeysFor(value: String): List<String>? {
    if (options.preset.split('|').none { it == "rows" }) return null
    rowKeys?.let { return it }
    val key = rowKey ?: return null
    return value.split('\n').map(key)
  }
  /** mask's `from` function (from [plugins]): the side for each change. */
  private var maskFrom: ((String, String) -> String)? = null
  private fun maskFn(member: String) = member.startsWith("mask?") && member.substringAfter('?').split('&').contains("from=fn")
  /**
   * mask's side for the next change, computed by the host (React Native: on the JS or UI runtime
   * with the author's function); null: [plugins]' closure, else the look's own.
   */
  var maskSide: String? = null
    set(value) {
      if (value != field) {
        field = value
        requestRender()
      }
    }
  /** The side for a change from [from] to [to]: the host's, else the closure's, else none. */
  private fun sideFor(from: String, to: String): String? {
    if (options.preset.split('|').none(::maskFn)) return null
    maskSide?.let { return it }
    return maskFrom?.invoke(from, to)
  }
  /** rows' key option (from [plugins]): called with each line of every new value. */
  private var rowKey: ((String) -> String)? = null
  /**
   * rows' keys for the current text, line by line, computed by the host (React Native: on the JS
   * or UI runtime with the author's function); null: [plugins]' closure, else each line itself.
   */
  var rowKeys: List<String>? = null
    set(value) {
      if (value != field) {
        field = value
        requestRender()
      }
    }
  /** Styles for the ranges the plugins' markers name ("figure.fraction"), over [style], field by field. */
  var markStyles: Map<String, TorphMarkStyle> = emptyMap()
    set(value) {
      if (value != field) {
        field = value
        requestRender()
      }
    }
  /** The separators markers read figures by; null: [options]' locale's. */
  var numberSymbols: TorphNumberSymbols? = null
    set(value) {
      if (value != field) {
        field = value
        requestRender()
      }
    }
  /** null: the view sizes itself. Set by a host layout that owns the size (React Native). */
  var externalSizing: TorphExternalSizing? = null
    set(value) {
      field = value
      shown = null
      requestRender()
    }
  /** Self-sizing only: eases the size from value to value (upstream's container resize). Off, it snaps. */
  var animatesSize = true
  /** Self-sizing only: the width the text wraps at, px. */
  var maxTextWidth: Int = Int.MAX_VALUE / 2
    set(value) {
      if (value != field) {
        field = value
        requestRender()
      }
    }
  var onAnimationStart: (() -> Unit)? = null
  /** Everything at rest, the size included. */
  var onAnimationComplete: (() -> Unit)? = null
  /** The next change cut a morph short. */
  var onAnimationCancel: (() -> Unit)? = null

  private class Shown(val key: String, val spanned: Spannable, val paint: TextPaint, val width: Int, val height: Int)
  private var shown: Shown? = null
  private var planned: TorphMorphOptions? = null
  private var scheduled = false
  private val container = TorphContainerSize()
  /** The self-sizing clock: the latest time the engine ticked the size at. */
  private var sizeNow = 0.0

  private val engine = TorphEngineRenderer(this, context).also { e ->
    e.onSettle = {
      morphingFrom = null
      shown?.let { showWhole(it) }
      invalidate()
    }
    // A tween's later steps are its own morphs: their start and cancel stay silent.
    e.onStart = { if (!stepping) onAnimationStart?.invoke() }
    e.onComplete = {
      val t = tween
      if (t == null || t.next >= t.steps.size) {
        tween = null
        onAnimationComplete?.invoke()
      }
    }
    e.onCancel = { if (!stepping) onAnimationCancel?.invoke() }
    e.driver = object : TorphSizeDriver {
      override fun start(startMs: Double, animated: Boolean) {
        val s = shown ?: return
        if (externalSizing != null) return
        container.begin(s.width.toDouble(), s.height.toDouble(), s.key, options.durationMs ?: Double.NaN, options.ease,
          options.preset, startMs, animated && animatesSize)
        sizeNow = startMs
        requestLayout()
      }

      override fun tick(startMs: Double, nowMs: Double) {
        tween?.let { t ->
          if (t.next < t.steps.size) {
            // The first step's morph started at startMs: the clock the rest are due on.
            if (t.anchor.isNaN()) t.anchor = startMs
            stepTween(nowMs)
          }
        }
        externalSizing?.let { return it.tick(this@TorphTextView, startMs, nowMs) }
        sizeNow = nowMs
        requestLayout()
      }

      override fun active(nowMs: Double): Boolean {
        // Ticking on while a tween has steps to come: they're due on this clock.
        tween?.let { if (it.next < it.steps.size) return true }
        return externalSizing?.active(this@TorphTextView, nowMs) ?: container.active(nowMs)
      }
    }
  }

  init {
    clipChildren = false
    clipToPadding = false
    // Upstream's torph-sr: the value is read from the view itself; its moving pieces stay silent.
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
  }

  /** Shows [text], morphing from what is shown (the first value appears without motion). Now. */
  fun setText(text: String, cursor: Int? = null) {
    this.text = text
    this.cursor = cursor
    fromHost = true
    render()
  }

  // Value tweens (C7, countup)

  /** A tween in flight: its destination, steps (value, ms from the first), the next one due, and when
   * the first landed on the renderer's clock. */
  private class Tween(val destination: String, val steps: List<Pair<String, Double>>, var next: Int, var anchor: Double)
  private var tween: Tween? = null
  /** The value the host last asked for, and whether the text now set is a new one from it. */
  private var requested: String? = null
  private var fromHost = false
  /** The value on screen (the last rendered), which mid-tween is a step. */
  private var displayed: String? = null
  /** Testing: what the last tween did as it started, in order ("a11y <text>", "timer <ms>"). */
  var tweenTrace: List<String> = emptyList()
    private set
  /** While a later step (not the host) changes the text: the renderer's start and cancel stay
   * silent, as upstream's passing() does; the tween completes or cancels once. */
  private var stepping = false

  /** A new value from the host: under countup it counts there from what is shown, step by step
   * (upstream morph() → play()); false: it morphs at once. */
  private fun beginTween(destination: String): Boolean {
    tween = null
    val from = displayed ?: return false
    if (from == destination || shown == null) return false
    val frames = TorphEngine.tween(from, destination, options.preset)
    if (frames.isEmpty()) return false
    // The reader hears where it's going first; only then is each step scheduled.
    contentDescription = destination
    tweenTrace = listOf("a11y $destination") + frames.map { "timer ${it.second}" }
    tween = Tween(destination, frames, 0, Double.NaN)
    return true
  }

  /** Steps due on the renderer's clock at [nowMs], the last of them shown (each its own morph). */
  private fun stepTween(nowMs: Double) {
    val t = tween ?: return
    if (t.next >= t.steps.size || t.anchor.isNaN()) return
    var due: String? = null
    while (t.next < t.steps.size && t.anchor + t.steps[t.next].second <= nowMs) {
      due = t.steps[t.next].first
      t.next++
    }
    val value = due ?: return
    // On the next turn, not inside the renderer's frame.
    post {
      if (tween !== t) return@post
      stepping = true
      text = value
      render()
      stepping = false
    }
  }

  /**
   * Sets everything at once and renders on the next frame turn, with whatever else changed
   * meanwhile (a host that sets props, then lays out).
   */
  fun update(text: String, cursor: Int?, style: TorphTextStyle, options: TorphMorphOptions,
             markStyles: Map<String, TorphMarkStyle> = emptyMap(), numberSymbols: TorphNumberSymbols? = null) {
    this.text = text
    fromHost = true
    this.cursor = cursor
    this.style = style
    this.options = options
    this.markStyles = markStyles
    this.numberSymbols = numberSymbols
    requestRender()
  }

  /** Testing: holds every morph [ms] after its change on a virtual clock; NaN resumes the live clock. */
  fun seek(ms: Double) {
    post { engine.seek(ms) }
  }

  /** Testing: what [window] shows around the view (blur and all), [paddingPx] on each side, two frames on. */
  fun snapshot(window: Window, paddingPx: Int, done: (Bitmap?) -> Unit) {
    post {
      val choreographer = Choreographer.getInstance()
      choreographer.postFrameCallback {
        choreographer.postFrameCallback {
          if (width == 0) return@postFrameCallback done(null)
          val at = IntArray(2)
          getLocationInWindow(at)
          val rect = Rect(at[0] - paddingPx, at[1] - paddingPx, at[0] + width + paddingPx, at[1] + height + paddingPx)
          val bitmap = Bitmap.createBitmap(rect.width(), rect.height(), Bitmap.Config.ARGB_8888)
          PixelCopy.request(window, rect, bitmap, { result -> done(if (result == PixelCopy.SUCCESS) bitmap else null) },
            Handler(Looper.getMainLooper()))
        }
      }
    }
  }

  /** The host is done with the view (React Native: unmounted). */
  fun drop() {
    externalSizing?.forget(this)
    engine.close()
  }

  override fun addView(child: View?, index: Int, params: android.view.ViewGroup.LayoutParams?) {
    child?.importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    super.addView(child, index, params)
  }

  // Every child is placed by hand (the whole text, or the engine's pieces at their own rects): a
  // FrameLayout pass would put them all back at (0, 0) at their wrapped size.
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    if (externalSizing != null) return super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    val size = container.sample(sizeNow)
    val w = if (size[0].isNaN()) 0 else size[0].roundToInt()
    val h = if (size[1].isNaN()) 0 else size[1].roundToInt()
    setMeasuredDimension(resolveSize(w, widthMeasureSpec), resolveSize(h, heightMeasureSpec))
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    // A host-sized view lays out at its new size; a self-sized one doesn't depend on its bounds.
    if (externalSizing != null && (w != oldw || h != oldh)) requestRender()
  }

  private fun requestRender() {
    if (scheduled) return
    scheduled = true
    post {
      scheduled = false
      render()
    }
  }

  /** The engine's marks for the value: its runs, and the keys for what shapes and what paints it. */
  private fun currentMarks(): TorphMarks {
    val symbols = numberSymbols ?: TorphNumberSymbols.of(java.util.Locale.forLanguageTag(options.locale.ifEmpty { "en" }))
    return TorphEngine.marks(text, options.preset, symbols.decimal, symbols.group, markStyles, style.fontSize,
      style.fontFamily, style.fontWeight)
  }

  private fun valueKey(marks: TorphMarks) = listOf(text, style.toString(), marks.metricKey, maxTextWidth).joinToString("\u0000")

  /** Whether the plugin list fills the text (its glyph colours don't show). */
  private val filled get() = options.preset.split('|').any { it == "fill" || it.startsWith("fill?") }

  // Under a fill the glyphs are only its mask: drawn black, as the label draws its masking content
  // (and Android's anti-aliasing varies with glyph colour), whatever colour the style or marks give.
  private fun styled(marks: TorphMarks): Spannable =
    if (!filled) styler.styled(context, text, style, marks)
    else styler.styled(context, text, style.copy(color = Color.BLACK),
      TorphMarks(marks.runs.map { TorphMarkRun(it.start, it.end, it.fontFamily, it.fontSize, it.fontWeight, it.letterSpacing, null) },
        marks.metricKey, marks.paintKey, marks.pointNudges))

  /** What paints the value: its colours, unless a fill replaces them. */
  private fun paintKey(marks: TorphMarks) = if (filled) "fill" else marks.paintKey

  /** What paints the value without shaping it: a change here repaints in place. */
  private var shownPaint = ""

  /** Same shape, new paint: the text at rest and the pieces still showing it redraw, with no morph. */
  private fun repaint(marks: TorphMarks) {
    val s = shown ?: return
    shownPaint = paintKey(marks)
    val spanned = styled(marks)
    val next = Shown(s.key, spanned, probe(spanned), s.width, s.height)
    shown = next
    val paragraph = TorphParagraph(context, spanned)
    paragraph.measure(MeasureSpec.makeMeasureSpec(s.width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(s.height, MeasureSpec.EXACTLY))
    paragraph.layout(0, 0, s.width, s.height)
    if (!engine.repaint(TorphSource(spanned, paragraph, s.width, s.height))) showWhole(next)
    invalidate()
  }

  private fun render() {
    if (fromHost) {
      fromHost = false
      if (text != requested) {
        requested = text
        if (beginTween(text)) {
          // The first step is due at once; the rest on the renderer's clock from it.
          tween!!.next = 1
          text = tween!!.steps[0].first
        }
      }
    }
    contentDescription = tween?.destination ?: text
    android.os.Trace.beginSection("torph.marks")
    val marks = currentMarks()
    val key = valueKey(marks)
    android.os.Trace.endSection()
    val previous = shown
    val same = previous?.key == key
    if (same && planned == options && paintKey(marks) != shownPaint) return repaint(marks)
    val next: Shown
    val external = externalSizing
    if (external != null) {
      // The host's measurement: mid-change the bounds are the eased size, not the new value's.
      android.os.Trace.beginSection("torph.target")
      val target = external.target(this)
      android.os.Trace.endSection()
      val w = target?.get(0) ?: width
      val h = target?.get(1) ?: height
      if (w <= 0 || h <= 0) return
      if (same && previous!!.width == w && previous.height == h) {
        // A host re-laying out mid-change: nothing that shapes the text changed.
        if (planned == options) return
        next = previous
      } else {
        android.os.Trace.beginSection("torph.styled+probe")
        val spanned = previous?.takeIf { same }?.spanned ?: styled(marks)
        android.os.Trace.beginSection("torph.probe")
        val probed = probe(spanned)
        android.os.Trace.endSection()
        next = Shown(key, spanned, probed, w, h)
        android.os.Trace.endSection()
      }
    } else if (same) {
      if (planned == options) return
      next = previous!!
    } else {
      val spanned = styled(marks)
      val paragraph = TorphParagraph(context, spanned)
      paragraph.measure(MeasureSpec.makeMeasureSpec(maxTextWidth, MeasureSpec.AT_MOST), MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED))
      next = Shown(key, spanned, probe(spanned), paragraph.measuredWidth, paragraph.measuredHeight)
    }
    android.os.Trace.beginSection("torph.options")
    val side = sideFor(displayed ?: "", text)
    shown = next
    displayed = text
    shownPaint = paintKey(marks)
    planned = options
    val morph = MorphOptions(
      preset = options.preset,
      durationMs = options.durationMs ?: Double.NaN,
      ease = options.ease,
      key = key,
      locale = options.locale,
      cursor = cursor,
      rowKeys = rowKeysFor(text),
      side = side,
      disabled = options.disabled,
      respectReducedMotion = options.respectReducedMotion,
      debug = options.debug,
    )
    android.os.Trace.endSection()
    // The previous value's lines, which the gradient spans while it leaves: only under a fill.
    android.os.Trace.beginSection("torph.lineBox")
    val wasBox = if (!same && filled) previous?.let { lineBoxOf(it) } else null
    android.os.Trace.endSection()
    android.os.Trace.beginSection("torph.engine.show")
    val morphing = engine.show(text, next.spanned, next.paint, morph, next.width, next.height)
    android.os.Trace.endSection()
    if (morphing) {
      // The previous value's box counts while some of it is still leaving (the label keeps a
      // string alive through its dying characters).
      if (wasBox != null && engine.leaves) morphingFrom = morphingFrom?.apply { union(wasBox) } ?: wasBox
      android.os.Trace.beginSection("torph.removeParagraph")
      for (i in childCount - 1 downTo 0) if (getChildAt(i) is TorphParagraph) removeViewAt(i)
      android.os.Trace.endSection()
    } else {
      morphingFrom = null
      android.os.Trace.beginSection("torph.showWhole")
      showWhole(next)
      android.os.Trace.endSection()
    }
    android.os.Trace.beginSection("torph.invalidate")
    invalidate()
    android.os.Trace.endSection()
  }

  // MARK: gradient

  /** The previous value's lines while some of it is still leaving: the gradient spans both. */
  private var morphingFrom: RectF? = null
  private var boxCache: Pair<Shown, RectF>? = null
  private val gradientPaint = Paint().apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC_IN) }

  private fun lineBoxOf(s: Shown): RectF {
    val p = TorphParagraph(context, s.spanned)
    p.measure(MeasureSpec.makeMeasureSpec(s.width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(s.height, MeasureSpec.EXACTLY))
    p.layout(0, 0, s.width, s.height)
    val layout = p.layout ?: return RectF(0f, 0f, s.width.toFloat(), s.height.toFloat())
    var left = Float.MAX_VALUE
    var right = -Float.MAX_VALUE
    for (i in 0 until layout.lineCount) {
      left = minOf(left, layout.getLineLeft(i))
      right = maxOf(right, layout.getLineRight(i))
    }
    if (layout.lineCount == 0) return RectF(0f, 0f, s.width.toFloat(), s.height.toFloat())
    return RectF(left + p.compoundPaddingLeft, 0f, right + p.compoundPaddingLeft, s.height.toFloat())
  }

  /**
   * The text (pieces and all) is drawn into a layer and the gradient fills it source-in, across the
   * lines' box (and the previous value's while some of it leaves) widened 5% each side:
   * reference counting label.boundingRectForContent.
   */
  override fun dispatchDraw(canvas: Canvas) {
    // Root effects (stamp's shake): the whole view's content offset, not each box.
    val shakeX = engine.rootX
    val shakeY = engine.rootY
    if (shakeX != 0f || shakeY != 0f) {
      canvas.save()
      canvas.translate(shakeX, shakeY)
      drawContent(canvas)
      canvas.restore()
    } else drawContent(canvas)
  }

  private fun drawContent(canvas: Canvas) {
    val fill = engine.fill
    val s = shown
    if (fill.isEmpty() || s == null) return super.dispatchDraw(canvas)
    val colors = if (fill.size == 1) intArrayOf(fill[0], fill[0]) else fill
    val w = width.toFloat()
    val h = height.toFloat()
    val save = canvas.saveLayer(-w, -h * 2, w * 2, h * 3, null)
    super.dispatchDraw(canvas)
    val box = RectF(boxCache?.takeIf { it.first === s }?.second ?: lineBoxOf(s).also { boxCache = s to it })
    morphingFrom?.let { box.union(it) }
    val grow = box.width() * 0.05f
    gradientPaint.shader = LinearGradient(box.left - grow, 0f, box.right + grow, 0f, colors, null, Shader.TileMode.CLAMP)
    canvas.drawRect(-w, -h * 2, w * 2, h * 3, gradientPaint)
    canvas.restoreToCount(save)
  }

  /** A paragraph's own paint (the text it shows never changes it): made once, not per value. */
  private val paragraphPaint: TextPaint by lazy { TextPaint(TorphParagraph(context, SpannableStringBuilder("")).paint) }

  /** The paint the text is drawn with: the paragraph's, then every character style. */
  private fun probe(spanned: Spannable): TextPaint {
    val paint = TextPaint(paragraphPaint)
    for (span in spanned.getSpans(0, spanned.length, CharacterStyle::class.java)) span.updateDrawState(paint)
    return paint
  }

  private fun showWhole(s: Shown) {
    val v = (if (childCount == 1) getChildAt(0) as? TorphParagraph else null)?.apply { show(s.spanned) }
      ?: TorphParagraph(context, s.spanned).also {
        removeAllViews()
        addView(it)
      }
    v.measure(MeasureSpec.makeMeasureSpec(s.width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(s.height, MeasureSpec.EXACTLY))
    v.layout(0, 0, s.width, s.height)
  }
}
