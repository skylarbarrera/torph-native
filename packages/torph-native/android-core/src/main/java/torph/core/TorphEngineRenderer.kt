package torph.core

import android.text.TextDirectionHeuristics

import android.graphics.Color

import android.graphics.PorterDuffXfermode

import android.graphics.PorterDuff

import android.graphics.Paint

import android.graphics.LinearGradient
import android.graphics.BlurMaskFilter
import android.graphics.MaskFilter

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.RenderEffect
import android.graphics.Shader
import android.graphics.text.TextRunShaper
import android.os.Build
import android.provider.Settings
import android.text.Layout
import android.text.Spannable
import android.text.TextPaint
import android.text.style.CharacterStyle
import android.view.Choreographer
import android.view.View
import android.widget.FrameLayout
import java.text.BreakIterator
import java.text.DecimalFormatSymbols
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt

/** A wheel window's vertical fade: clear at `top` and `bottom` (px), opaque `edge` (share) in. */
internal class Fade(val top: Float, val bottom: Float, val edge: Float)

/** One measured text: the full-width TextView whose Layout every piece draws from. */
internal class TorphSource(val spanned: Spannable, val view: TorphParagraph, val width: Int, val height: Int) {
  val layout: Layout get() = view.layout
  /** The paint TextLine would draw [start, end) with: the view's, then each character style. */
  fun paint(start: Int, end: Int): TextPaint {
    val p = TextPaint(view.paint)
    for (span in spanned.getSpans(start, end, CharacterStyle::class.java)) span.updateDrawState(p)
    return p
  }

  /** counter's point nudge at `index`, px; 0 for none. */
  fun nudge(index: Int): Float =
    if (index < 0 || index >= spanned.length) 0f else spanned.getSpans(index, index + 1, TorphPointNudgeSpan::class.java).firstOrNull()?.dx ?: 0f

  /** The glyph ink of `text` drawn in the style of the character at `start`, where it sits (view px). */
  fun ink(start: Int, text: String): RectF {
    val line = layout.getLineForOffset(start)
    val p = paint(start, start + 1)
    val path = android.graphics.Path()
    p.getTextPath(text, 0, text.length, 0f, 0f, path)
    val r = RectF()
    path.computeBounds(r, true)
    r.offset(layout.getPrimaryHorizontal(start) + nudge(start) + view.compoundPaddingLeft, layout.getLineBaseline(line).toFloat() + view.extendedPaddingTop)
    return r
  }

  /** The lines' box where alignment puts them, view px. */
  fun lineBox(): RectF {
    if (layout.lineCount == 0) return RectF(0f, 0f, width.toFloat(), height.toFloat())
    var left = Float.MAX_VALUE
    var right = -Float.MAX_VALUE
    for (i in 0 until layout.lineCount) {
      left = minOf(left, layout.getLineLeft(i))
      right = maxOf(right, layout.getLineRight(i))
    }
    return RectF(left + view.compoundPaddingLeft, 0f, right + view.compoundPaddingLeft, height.toFloat())
  }

  /** [start, end) cut where a character style starts or ends: each piece draws in one style. */
  fun styleRuns(start: Int, end: Int): List<Pair<Int, Int>> {
    val out = ArrayList<Pair<Int, Int>>()
    var s = start
    while (s < end) {
      val e = spanned.nextSpanTransition(s, end, CharacterStyle::class.java).coerceIn(s + 1, end)
      out += s to e
      s = e
    }
    return out
  }

  /** [start, end)'s advance, each style run in its own paint, shaped in its line's context. */
  private fun advance(start: Int, end: Int, lineStart: Int, lineEnd: Int, rtl: Boolean): Float =
    styleRuns(start, end).sumOf { (s, e) -> paint(s, e).getRunAdvance(spanned, s, e, lineStart, lineEnd, rtl, e).toDouble() }.toFloat()

  /** The run's typographic box: its advance and its line's height. */
  fun box(start: Int, end: Int): RectF {
    if (end <= start || spanned[start] == '\n') return RectF()
    val line = layout.getLineForOffset(start)
    val lineStart = layout.getLineStart(line)
    var lineEnd = layout.getLineEnd(line)
    if (lineEnd > lineStart && spanned[lineEnd - 1] == '\n') lineEnd--
    val e = minOf(end, lineEnd)
    val rtl = layout.isRtlCharAt(start)
    val advance = advance(start, e, lineStart, lineEnd, rtl)
    val lead = layout.getPrimaryHorizontal(start) + nudge(start)
    val x = if (rtl) lead - advance else lead
    val top = layout.getLineTop(line).toFloat() + view.extendedPaddingTop
    return RectF(x + view.compoundPaddingLeft, top, x + view.compoundPaddingLeft + advance, layout.getLineBottom(line).toFloat() + view.extendedPaddingTop)
  }

  fun line(start: Int): RectF {
    val line = layout.getLineForOffset(start)
    return RectF(0f, layout.getLineTop(line).toFloat(), width.toFloat(), layout.getLineBottom(line).toFloat())
  }

  /** Draws `text` in the style of the character at `start`, where that character sits, `dy` lower. */
  fun drawText(canvas: Canvas, start: Int, text: String, dy: Float, color: Int? = null, fade: Fade? = null) {
    val line = layout.getLineForOffset(start)
    val p = paint(start, start + 1)
    if (color != null) p.color = color
    val x = layout.getPrimaryHorizontal(start) + nudge(start)
    if (fade != null) {
      // The wheel window's fade as an alpha ramp in the glyph paint, avoiding a masked layer.
      val clear = p.color and 0x00FFFFFF
      p.shader = LinearGradient(0f, fade.top - view.extendedPaddingTop, 0f, fade.bottom - view.extendedPaddingTop,
        intArrayOf(clear, p.color, p.color, clear), floatArrayOf(0f, fade.edge, 1f - fade.edge, 1f), Shader.TileMode.CLAMP)
    }
    canvas.save()
    canvas.translate(view.compoundPaddingLeft.toFloat(), view.extendedPaddingTop.toFloat())
    canvas.drawText(text, x, layout.getLineBaseline(line).toFloat() + dy, p)
    canvas.restore()
  }

  /** Draws [start, end) where the whole line's shaping puts it (matches <Text>), in `color` if given. */
  fun draw(canvas: Canvas, start: Int, end: Int, color: Int? = null, tint: Int = 0, amount: Float = 0f, blur: MaskFilter? = null, alpha: Float = 1f) {
    val line = layout.getLineForOffset(start)
    val lineStart = layout.getLineStart(line)
    var lineEnd = layout.getLineEnd(line)
    if (lineEnd > lineStart && spanned[lineEnd - 1] == '\n') lineEnd--
    val e = minOf(end, lineEnd)
    if (e <= start) return
    val rtl = layout.isRtlCharAt(start)
    canvas.save()
    canvas.translate(view.compoundPaddingLeft.toFloat(), view.extendedPaddingTop.toFloat())
    // Each style run in its own paint, so a style on some characters doesn't affect the rest.
    for ((s, re) in styleRuns(start, e)) {
      val p = paint(s, re)
      if (color != null) p.color = color
      if (amount > 0f) p.color = mixColor(p.color, tint, amount)
      // A shadow copy (neon's glow), its alpha scaled by the run's.
      if (blur != null) p.maskFilter = blur
      if (alpha < 1f) p.alpha = (p.alpha * alpha).roundToInt()
      val lead = layout.getPrimaryHorizontal(s) + nudge(s)
      val x = if (rtl) lead - p.getRunAdvance(spanned, s, re, lineStart, lineEnd, true, re) else lead
      val baseline = layout.getLineBaseline(line).toFloat()
      val swapped = if (rtl) null else inContext(s, re, lineStart, lineEnd, p)
      if (swapped == null) canvas.drawTextRun(spanned, s, re, lineStart, lineEnd, x, baseline, rtl, p)
      else {
        canvas.save()
        canvas.clipRect(x, -height.toFloat(), x + swapped.to - swapped.from, 2f * height)
        canvas.drawTextRun(spanned, swapped.start, swapped.end, lineStart, lineEnd, x - swapped.from, baseline, false, p)
        canvas.restore()
      }
    }
    canvas.restore()
  }

  /** Pieces whose glyphs change in their style run's context, by [start, end). */
  private val contextual = HashMap<Long, ContextRun?>()

  /**
   * A font's contextual alternates look past a piece: Inter raises `:` between digits and `(`, `)`,
   * `+` beside them. Shaped on its own, such a piece loses the swap and drops to the baseline, so it
   * draws its whole style run clipped to its own advance: the glyphs TextView draws at rest (as
   * iOS draws from the whole line's layout). Null, the usual case: it shapes the same alone. LTR only.
   */
  private fun inContext(start: Int, end: Int, lineStart: Int, lineEnd: Int, p: TextPaint): ContextRun? {
    val key = (start.toLong() shl 32) or end.toLong()
    if (contextual.containsKey(key)) return contextual[key]
    // The style run [start, end) belongs to, within its line: the unit TextView shapes.
    var runStart = lineStart
    var runEnd = spanned.nextSpanTransition(runStart, lineEnd, CharacterStyle::class.java)
    while (runEnd <= start && runEnd < lineEnd) {
      runStart = runEnd
      runEnd = spanned.nextSpanTransition(runStart, lineEnd, CharacterStyle::class.java)
    }
    var found: ContextRun? = null
    if ((runStart < start || runEnd > end) && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      // Without glyph IDs (TextRunShaper is API 31): compare the piece's ink in its run with its ink alone.
      val from = p.getRunAdvance(spanned, runStart, runEnd, lineStart, lineEnd, false, start)
      val to = p.getRunAdvance(spanned, runStart, runEnd, lineStart, lineEnd, false, end)
      if (reshapedInRun(p, spanned.substring(runStart, runEnd), spanned.substring(start, end), from))
        found = ContextRun(runStart, runEnd, from, to)
    } else if (runStart < start || runEnd > end) {
      val run = TextRunShaper.shapeTextRun(spanned, runStart, runEnd - runStart, lineStart, lineEnd - lineStart, 0f, 0f, false, p)
      val alone = TextRunShaper.shapeTextRun(spanned, start, end - start, lineStart, lineEnd - lineStart, 0f, 0f, false, p)
      // The piece's glyphs in the run: those whose origin falls within its advance there.
      val from = p.getRunAdvance(spanned, runStart, runEnd, lineStart, lineEnd, false, start)
      val to = p.getRunAdvance(spanned, runStart, runEnd, lineStart, lineEnd, false, end)
      val picked = (0 until run.glyphCount()).filter { run.getGlyphX(it) >= from - 0.01f && run.getGlyphX(it) < to - 0.01f }
      val same = picked.size == alone.glyphCount() && picked.indices.all { run.getGlyphId(picked[it]) == alone.getGlyphId(it) }
      if (!same) found = ContextRun(runStart, runEnd, from, to)
    }
    contextual[key] = found
    return found
  }
}

/**
 * Whether `piece` draws differently inside its style run `run` than shaped alone, from outlines (API <31,
 * no glyph IDs): within the piece's own ink columns, a contextual alternate moves the ink up or down (Inter's
 * `:` between digits) or changes its shape. A neighbour's overhang only reaches into the column's edges.
 */
private fun reshapedInRun(p: TextPaint, run: String, piece: String, at: Float): Boolean {
  val alone = pathOf(p, piece, at)
  val own = inkOf(alone, null)
  if (own.isEmpty) return false
  // The piece's columns, a quarter pixel in from each side, at 4x.
  val cols = Rect(own.left + 1, Int.MIN_VALUE / 2, own.right - 1, Int.MAX_VALUE / 2)
  if (cols.width() <= 0) return false
  val inRun = inkOf(pathOf(p, run, 0f), cols)
  val ownCols = inkOf(alone, cols)
  return kotlin.math.abs(inRun.top - ownCols.top) > 2 || kotlin.math.abs(inRun.bottom - ownCols.bottom) > 2
}

private fun pathOf(p: TextPaint, text: String, x: Float) = android.graphics.Path().also {
  p.getTextPath(text, 0, text.length, x, 0f, it)
  it.transform(android.graphics.Matrix().apply { setScale(4f, 4f) })
}

/** The bounds of `path`'s ink in whole pixels (4x), within `clip` columns if given. */
private fun inkOf(path: android.graphics.Path, clip: Rect?): Rect {
  val b = RectF()
  path.computeBounds(b, true)
  if (b.isEmpty) return Rect()
  val area = Rect(floor(b.left).toInt() - 1, floor(b.top).toInt() - 1, ceil(b.right).toInt() + 1, ceil(b.bottom).toInt() + 1)
  if (clip != null) {
    area.left = maxOf(area.left, clip.left)
    area.right = minOf(area.right, clip.right)
    if (area.left >= area.right) return Rect()
  }
  val region = android.graphics.Region()
  region.setPath(path, android.graphics.Region(area))
  return region.bounds
}

/** A piece drawn from its style run [start, end): it starts `from` px into the run and ends at `to`. */
internal class ContextRun(val start: Int, val end: Int, val from: Float, val to: Float)

/** Per channel in sRGB, premultiplied, as CSS interpolates a colour: `t` of the way from `a` to `b`. */
internal fun mixColor(a: Int, b: Int, t: Float): Int {
  val aa = Color.alpha(a) / 255f
  val ba = Color.alpha(b) / 255f
  val alpha = aa + (ba - aa) * t
  if (alpha <= 0f) return 0
  fun ch(x: Int, y: Int) = ((x * aa + (y * ba - x * aa) * t) / alpha).roundToInt().coerceIn(0, 255)
  return Color.argb((alpha * 255).roundToInt(), ch(Color.red(a), Color.red(b)), ch(Color.green(a), Color.green(b)), ch(Color.blue(a), Color.blue(b)))
}

/** What a morph is asked for: the look, its timing, and upstream's options. */
internal data class MorphOptions(
  val preset: String = "classic",
  val durationMs: Double = Double.NaN,
  val ease: String = "",
  /** Everything that shapes the text: the same text in a new style is a new value. */
  val key: String = "",
  /** For words and numbers; '' = "en". */
  val locale: String = "",
  /** The caret, for a single-number value; null = place matching. */
  val cursor: Int? = null,
  /** rows' keys for the text, line by line; null = each line its own key. */
  val rowKeys: List<String>? = null,
  /** Side picked by mask's `from` function; null = the look's own. */
  val side: String? = null,
  val disabled: Boolean = false,
  val respectReducedMotion: Boolean = true,
  val debug: Boolean = false,
)

/** One drawable unit: a segment, or segments the font draws as one glyph. */
internal class TorphUnit(val id: String, val start: Int, val end: Int, val rect: RectF, val source: TorphSource)

/** Testing: each grapheme of [start, end) and its typographic box in [source]'s px; line breaks left out. */
internal fun graphemeBoxes(source: TorphSource, start: Int, end: Int): List<Pair<String, RectF>> {
  val out = ArrayList<Pair<String, RectF>>()
  val text = source.spanned.toString()
  val it = BreakIterator.getCharacterInstance()
  it.setText(text)
  var a = if (it.isBoundary(start)) start else it.following(start)
  while (a in start until end) {
    val next = it.following(a)
    val b = if (next == BreakIterator.DONE) end else minOf(next, end)
    val g = text.substring(a, b)
    if (g != "\n") {
      val r = source.box(a, b)
      if (!r.isEmpty) out += g to r
    }
    a = b
  }
  return out
}

/** Drives the view's size on the morph's clock: the view itself, or a host layout (React Native). */
internal interface TorphSizeDriver {
  fun start(startMs: Double, animated: Boolean)
  fun tick(startMs: Double, nowMs: Double)
  fun active(nowMs: Double): Boolean
}

/** Draws the shared engine's frames: two views per unit while a morph runs, as on iOS. */
internal class TorphEngineRenderer(private val host: android.view.ViewGroup, private val context: Context) {
  var driver: TorphSizeDriver? = null
  // Freed on drop; recreated if Fabric shows the view again.
  private var session: TorphEngine? = null
  private val engine: TorphEngine
    get() = session ?: TorphEngine(decimalOf(locale), groupOf(locale), locale.ifEmpty { "en" }).also {
      session = it
      it.setCssPx(context.resources.displayMetrics.density.toDouble())
      // Don't snap leaving boxes to whole CSS px: it would jump up to half a px at the change from rest.
      it.setWholePixelExits(false)
      preset = ""
      previous = emptyMap()
      sources.clear()
    }
  private fun decimalOf(locale: String) =
    DecimalFormatSymbols.getInstance(java.util.Locale.forLanguageTag(locale.ifEmpty { "en" })).decimalSeparator.toString()
  private fun groupOf(locale: String) =
    DecimalFormatSymbols.getInstance(java.util.Locale.forLanguageTag(locale.ifEmpty { "en" })).groupingSeparator.toString()

  private var preset = ""
  private var ease = ""
  /** A spring's own duration, or NaN for a curve. */
  private var springDuration = Double.NaN
  /** A new locale starts a new session. */
  private var locale = ""

  // Upstream's callbacks: start, complete (all at rest, container included), cancel.
  var onStart: (() -> Unit)? = null
  var onComplete: (() -> Unit)? = null
  var onCancel: (() -> Unit)? = null
  private var morphing = false
  /** As upstream: after a change while disabled, the next change also appears without a morph. */
  private var skipNext = false
  private var debug = false
  private var previous = mapOf<String, TorphUnit>() // raw segments of the last change, by ID
  private val sources = HashMap<String, TorphUnit>()
  private val pieces = HashMap<String, Piece>()
  /** Reusable paragraphs; an unused one takes the next value. */
  private val paragraphs = ArrayList<TorphParagraph>()

  private fun paragraph(spanned: Spannable): TorphParagraph {
    val busy = java.util.Collections.newSetFromMap(java.util.IdentityHashMap<TorphParagraph, Boolean>())
    for (u in sources.values) busy += u.source.view
    for (u in previous.values) busy += u.source.view
    for (p in pieces.values) busy += p.view
    paragraphs.firstOrNull { it !in busy }?.let {
      it.show(spanned)
      return it
    }
    return TorphParagraph(context, spanned).also { if (paragraphs.size < 4) paragraphs += it }
  }
  private var ticking = false
  var onSettle: (() -> Unit)? = null

  /** Testing: NaN runs live; otherwise morphs are held this many ms after their change. */
  private var frozenAt = Double.NaN
  /** Testing: virtual-clock time of the last change while frozen. */
  private var changedAt = 0.0
  /** Testing, script mode: virtual-clock time at script time 0, or NaN. */
  private var scriptBase = Double.NaN
  /** Testing, script mode: current script time, ms. */
  private var scriptTime = 0.0
  /** Testing: virtual-clock time now (per-change for seek, one shared clock for script mode). */
  private val heldAt get() = if (scriptBase.isNaN()) changedAt + frozenAt else scriptBase + scriptTime
  /** Testing, script mode: each drawn piece's phase (0 enter, 1 persist, 2 exit) and opacity. */
  internal val scriptPhases = HashMap<String, Pair<Int, Float>>()
  /** Testing, script mode: the text last planned. */
  internal var scriptText = ""
    private set

  init {
    TorphFrame.selfTestOnce(context)
  }
  /** What the running morph was planned for, and when it started (the container's clock). */
  private var plannedKey: String? = null
  private var startedAt = Double.NaN

  /** Testing: freezes morphs `ms` after their change; NaN resumes the live clock. */
  fun seek(ms: Double) {
    // seek(-1 - t) enters script mode at t.
    if (ms < 0) return seekScript(-1 - ms)
    scriptBase = Double.NaN
    val wasFrozen = !frozenAt.isNaN()
    frozenAt = ms
    if (ms.isNaN()) {
      // Settle whatever was held on the virtual clock.
      if (wasFrozen && pieces.isNotEmpty()) {
        stop()
        onSettle?.invoke()
      }
      return
    }
    // Stop the live loop so it doesn't draw over the held frame.
    ticking = false
    Choreographer.getInstance().removeFrameCallback(tick)
    if (session != null) draw(changedAt + ms)
  }

  /** Testing: script mode, one virtual clock held at [t] ms that every change lands on. */
  fun seekScript(t: Double) {
    if (scriptBase.isNaN()) {
      scriptBase = maxOf(changedAt, System.nanoTime() / 1e6) + 1e7
      changedAt = scriptBase
      scriptPhases.clear()
      session?.scriptClock(scriptBase)
    }
    frozenAt = 0.0
    scriptTime = t
    TorphScriptProbe.register(this)
    ticking = false
    Choreographer.getInstance().removeFrameCallback(tick)
    if (session != null) draw(heldAt)
  }

  /** Testing, script mode: the host view and each piece's id, text and view. */
  internal val scriptHost get() = host
  internal fun scriptPieces(): List<Triple<String, String, View>> =
    pieces.map { (id, piece) -> Triple(id, piece.text, piece.outer as View) }
  /** Testing, script mode: each grapheme of piece [id] and its drawn box in host px; null for substitutes or wheels. */
  internal fun scriptGlyphs(id: String): List<Pair<String, RectF>>? = pieces[id]?.glyphBoxes()
  private var fontSize = 14f

  private val tick = object : Choreographer.FrameCallback {
    override fun doFrame(frameTimeNanos: Long) {
      if (!ticking) return
      draw(frameTimeNanos / 1e6)
      if (ticking) Choreographer.getInstance().postFrameCallback(this)
    }
  }

  fun close() {
    stop()
    session?.close()
    session = null
  }

  /** The whole view's offset from root effects (stamp's shake), px. */
  var rootX = 0f
    private set
  var rootY = 0f
    private set

  /** Values shown so far; the second is the first change. */
  private var valuesShown = 0

  /** Matches and plans a change, laid out at `width` × `height` px (the new value's own size); true while it animates. */
  fun show(text: String, spanned: Spannable, paint: TextPaint, options: MorphOptions, width: Int, height: Int): Boolean {
    val began = System.nanoTime()
    val key = options.key.ifEmpty { text }
    val first = key != plannedKey && ++valuesShown == 2
    val morphing = plan(text, spanned, paint, options, width, height)
    // Testing: the first change's setup time in µs, as a trace counter.
    if (first && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) android.os.Trace.setCounter("torph.setup:${options.preset}", (System.nanoTime() - began) / 1000)
    return morphing
  }

  private fun plan(text: String, spanned: Spannable, paint: TextPaint, options: MorphOptions, width: Int, height: Int): Boolean {
    val fontSizePx = paint.textSize
    val presetName = options.preset
    val durationMs = options.durationMs
    val ease = options.ease
    val key = options.key.ifEmpty { text }
    debug = options.debug
    if (options.locale != locale) {
      // As upstream: the next change reads with the new locale.
      locale = options.locale
      session?.setLocale(decimalOf(locale), groupOf(locale), locale.ifEmpty { "en" })
    }
    if (presetName != preset) {
      if (!engine.setPreset(presetName)) engine.setPreset("classic")
      preset = presetName
      // The look's shadow colours, read once per look.
      val shadows = engine.shadowColors
      glowColor = shadows.getOrElse(0) { 0 }
      splitColors = if (shadows.size >= 3) shadows[1] to shadows[2] else null
    }
    if (ease != this.ease) {
      springDuration = engine.setEase(ease)
      if (springDuration < 0) springDuration = engine.setEase("")
      this.ease = ease
    }
    fontSize = fontSizePx
    android.os.Trace.beginSection("r.paragraph")
    val view = paragraph(spanned)
    // Measure at the new value's own size; mid-change the view's bounds are the eased size.
    view.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY))
    view.layout(0, 0, width, height)
    android.os.Trace.endSection()
    val source = TorphSource(spanned, view, width, height)
    android.os.Trace.beginSection("r.configure0")
    val systemReduced = Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    // As upstream: disabled, or reduced motion while respected, swaps without a morph.
    val still = options.disabled || (options.respectReducedMotion && systemReduced)
    val reduced = still || (skipNext && key != plannedKey)
    reducedMotion = reduced
    slotClip = if (text.isEmpty()) SlotClip(0f, 0f) else slotClipOf(paint, source.line(0).height(), engine.slotInk.ifEmpty { SLOT_INK })
    // Upstream's root is dir="auto": direction follows the first strong character.
    val rtl = TextDirectionHeuristics.FIRSTSTRONG_LTR.isRtl(text, 0, text.length)
    android.os.Trace.endSection()
    engine.configure(if (!springDuration.isNaN()) springDuration else if (durationMs.isNaN()) 400.0 else durationMs, reduced, fontSizePx.toDouble(), 0.0, slotClip.top.toDouble(), slotClip.bottom.toDouble(), rtl)
    // counter's prefix: the characters before the first digit or space, if any.
    var end = 0
    while (end < text.length && !text[end].isDigit() && text[end] != ' ') end++
    prefixEnd = if (end > 0 && end < text.length) end else -1

    // Same value again (e.g. a resize re-render): replanning would restart the curve mid-flight.
    if (key == plannedKey && (pieces.isNotEmpty() || ticking)) {
      if (!frozenAt.isNaN()) draw(heldAt)
      return pieces.isNotEmpty()
    }
    val change = key != plannedKey
    plannedKey = key
    // Frozen: each change lands long after the last, so the old value is at rest.
    val live = System.nanoTime() / 1e6
    val now = when {
      frozenAt.isNaN() -> live
      // Script mode: the change lands at the script's current time.
      !scriptBase.isNaN() -> (scriptBase + scriptTime).also { changedAt = it }
      else -> (maxOf(changedAt, live) + 1e7).also { changedAt = it }
    }
    scriptText = text
    android.os.Trace.beginSection("r.engine.setText")
    engine.setSide(options.side)
    val segments = engine.setText(text, now, options.cursor ?: -1, options.rowKeys?.toTypedArray())
    android.os.Trace.endSection()
    android.os.Trace.beginSection("r.geometry")
    val raw = ArrayList<TorphUnit>(segments.size)
    val geometry = FloatArray(segments.size * 5)
    var at = 0
    // Width of a "0" per style run (characters between span transitions share one paint).
    var runEnd = -1
    var zero = 0f
    segments.forEachIndexed { i, (id, string) ->
      val unit = TorphUnit(id, at, at + string.length, source.box(at, at + string.length), source)
      raw += unit
      geometry[i * 5] = unit.rect.left; geometry[i * 5 + 1] = unit.rect.top
      geometry[i * 5 + 2] = unit.rect.width(); geometry[i * 5 + 3] = unit.rect.height()
      // counter's place slides use the advance of a "0" in this segment's style.
      geometry[i * 5 + 4] = if (string.isEmpty() || string == "\n") 0f else {
        if (at >= runEnd) {
          runEnd = spanned.nextSpanTransition(at, spanned.length, CharacterStyle::class.java)
          zero = source.paint(at, at + 1).measureText("0")
        }
        zero
      }
      at += string.length
    }
    android.os.Trace.endSection()
    // Split words: where each letter sat inside its old word, in the old layout.
    val kept = segments.map { it.first }.toHashSet()
    val letterIds = ArrayList<String>()
    val letterBoxes = ArrayList<Float>()
    val offsets = HashMap<String, Int>()
    for ((word, letter, letterText) in engine.splits()) {
      val was = previous[word] ?: continue
      val start = offsets[word] ?: was.start
      offsets[word] = start + letterText.length
      val box = was.source.box(start, start + letterText.length)
      letterIds += letter
      letterBoxes += listOf(box.left, box.top, box.width(), box.height())
      if (letter !in kept) sources[letter] = TorphUnit(letter, start, start + letterText.length, box, was.source)
    }
    // Neighbours drawn as one glyph (a ligature, or a joining script) move as one box.
    android.os.Trace.beginSection("r.joins")
    val joins = BooleanArray(segments.size)
    val probe = source.paint(0, spanned.length)
    val font = "${System.identityHashCode(probe.typeface)}|${probe.textSize}|${probe.letterSpacing}|${probe.textScaleX}|${probe.fontFeatureSettings}|${probe.fontVariationSettings}|${probe.flags}"
    for (i in 0 until segments.size - 1) {
      val a = segments[i].second
      val b = segments[i + 1].second
      joins[i] = (single(a) && single(b) && ligated(probe, font, a, b)) || (shapedEnd(a) && shapedStart(b))
    }
    android.os.Trace.endSection()
    android.os.Trace.beginSection("r.layout+sample")
    engine.layout(geometry, now, letterIds.toTypedArray(), letterBoxes.toFloatArray(), joins)
    // Substitutes are recorded once per change; leaving pieces take this change's list too.
    substitutes = engine.substitutes()
    for ((id, piece) in pieces) piece.inner.substitute(substitutes[id] ?: emptyList())
    val planned = engine.sample(now)
    leaves = !reduced && planned.first.let { f -> (0 until f.size / STRIDE).any { f[it * STRIDE + TorphFrame.PHASE] > 1.5f } }
    carryReborn(planned.first, planned.second)
    // A run drawn whole that this change reopens: its parts draw from where they sat in it.
    for (id in planned.second) if (!sources.containsKey(id)) (previous[id] ?: joinedOf(id))?.let { sources[id] = it }
    android.os.Trace.endSection()
    val drawnBefore = HashMap(raw.associateBy { it.id })
    // Untouched runs and ligatures are one box each.
    android.os.Trace.beginSection("r.groups")
    liveIds = HashSet()
    for ((id, i, j) in engine.groups()) {
      val unit = if (i == j) raw[i] else {
        val r = RectF(raw[i].rect)
        for (k in i + 1..j) r.union(raw[k].rect)
        // A joined box draws from here if it leaves with the next change.
        TorphUnit(id, raw[i].start, raw[j].end, r, source).also { drawnBefore[id] = it }
      }
      if (segments[i].second != "\n") {
        liveIds += unit.id
        sources[unit.id] = unit
        pieces.remove(unit.id)?.remove()
      }
    }
    android.os.Trace.endSection()
    previous = drawnBefore
    // The container eases from this moment too, even if no text moves.
    startedAt = now
    sizing = true
    driver?.start(now, !reduced)
    if (change) {
      skipNext = still
      // Callbacks fire only for a change that morphs (not the first value, not a still one).
      if (!reduced && hadValue) {
        if (morphing) onCancel?.invoke()
        morphing = true
        onStart?.invoke()
      } else if (morphing) {
        morphing = false
        onCancel?.invoke()
      }
      hadValue = true
    }
    if (!frozenAt.isNaN()) {
      // Frozen: draw one frame at the held time, no ticking.
      draw(heldAt)
      return pieces.isNotEmpty()
    }
    android.os.Trace.beginSection("r.draw")
    draw(now)
    android.os.Trace.endSection()
    if ((pieces.isNotEmpty() || sizing) && !ticking) {
      ticking = true
      Choreographer.getInstance().postFrameCallback(tick)
    }
    return pieces.isNotEmpty()
  }

  /** Whether a value was shown before (the first appears without a morph). */
  private var hadValue = false

  /**
   * A joined box ("\u0000l" + NUL-separated part IDs) that leaves before it was drawn as one: the
   * union of its parts, matched greedily since part IDs may contain NULs.
   */
  private fun joinedOf(id: String): TorphUnit? {
    if (!id.startsWith("\u0000l")) return null
    val parts = ArrayList<TorphUnit>()
    var at = 2
    while (at < id.length) {
      val part = previous.keys.filter { id.startsWith(it, at) && (at + it.length == id.length || id[at + it.length] == '\u0000') }
        .maxByOrNull { it.length } ?: return null
      parts += previous[part]!!
      at += part.length + 1
    }
    if (parts.isEmpty() || parts.any { it.source !== parts[0].source }) return null
    val r = RectF(parts[0].rect)
    for (p in parts) r.union(p.rect)
    return TorphUnit(id, parts.minOf { it.start }, parts.maxOf { it.end }, r, parts[0].source)
  }

  /** Whether the container is still easing. */
  private var sizing = false
  /** With motion off, the container lands at once too. */
  private var reducedMotion = false
  private fun container(nowMs: Double): Boolean {
    val driver = driver
    if (driver == null || startedAt.isNaN() || !sizing) {
      sizing = false
      return false
    }
    val now = if (reducedMotion) startedAt + 1e9 else nowMs
    driver.tick(startedAt, now)
    sizing = driver.active(now)
    return sizing
  }

  fun stop() {
    ticking = false
    Choreographer.getInstance().removeFrameCallback(tick)
    pieces.values.forEach { it.remove() }
    pieces.clear()
  }

  /** The last change's substitutes per box (reveal, lookalike, scramble, flap), by ID. */
  private var substitutes: Map<String, List<String>> = emptyMap()
  /** neon's glow colour (ARGB; 0 = each run's own) and glitch's split pair (right, left). */
  private var glowColor = 0
  private var splitColors: Pair<Int, Int>? = null

  private fun draw(nowMs: Double) {
    container(nowMs)
    val engine = session
    if (engine == null || (pieces.isEmpty() && !engine.active(nowMs))) {
      if (!sizing) halt()
      return
    }
    val (f, ids) = engine.sample(nowMs)
    val tint = engine.tint
    // Root effects move the whole view; the host offsets its children (TextMorphView.dispatchDraw).
    val shake = engine.rootOffset(nowMs)
    if (shake[0].toFloat() != rootX || shake[1].toFloat() != rootY) {
      rootX = shake[0].toFloat()
      rootY = shake[1].toFloat()
      host.invalidate()
    }
    val seen = HashSet<String>()
    for ((n, id) in ids.withIndex()) {
      val unit = sources[id] ?: continue
      seen += id
      val o = n * STRIDE
      val piece = pieces.getOrPut(id) {
        Piece(unit, f[o + TorphFrame.SLOT] > 0.5f, f[o + TorphFrame.FEATHER] > 0.5f, f[o + TorphFrame.SLOT_INSET]).also { p ->
          substitutes[id]?.let { p.inner.substitute(it) }
        }
      }
      piece.apply(f, o, tint)
      if (!scriptBase.isNaN()) scriptPhases[id] = f[o + TorphFrame.PHASE].toInt() to f[o + TorphFrame.OPACITY]
    }
    if (engine.prefixFade) applyPrefixFade(f, ids)
    val gone = pieces.keys.filter { it !in seen }
    for (id in gone) pieces.remove(id)?.remove()
    sources.keys.retainAll(seen)
    if (!engine.active(nowMs)) {
      // At rest; keep ticking only while the container eases.
      pieces.values.forEach { it.remove() }
      pieces.clear()
      if (!sizing) halt()
      onSettle?.invoke()
    }
  }

  /** A leaving box whose ID returns keeps leaving as `id\u0000xN` (the engine's rename), with its source and piece. */
  private fun carryReborn(f: FloatArray, ids: Array<String>) {
    for ((n, id) in ids.withIndex()) {
      if (f[n * STRIDE + TorphFrame.PHASE] < 1.5f || sources.containsKey(id)) continue
      val mark = id.lastIndexOf("\u0000x")
      if (mark < 0) continue
      val base = id.substring(0, mark)
      val source = sources[base] ?: continue
      sources[id] = source
      pieces.remove(base)?.let { pieces[id] = it }
    }
  }

  /** Where the current value's prefix ends; -1 for none. */
  private var prefixEnd = -1
  /** The fill decoration's colours, ARGB (empty: none). */
  val fill: IntArray get() = session?.fill ?: IntArray(0)
  /** The units the current value shows (not leaving ones). */
  private var liveIds = HashSet<String>()

  /** Same shape, new paint: current units draw from `source`, leaving ones keep theirs. False when nothing moves. */
  fun repaint(source: TorphSource): Boolean {
    for (id in liveIds) {
      val unit = sources[id] ?: continue
      val next = TorphUnit(unit.id, unit.start, unit.end, unit.rect, source)
      sources[id] = next
      pieces[id]?.repaint(next)
    }
    return pieces.isNotEmpty()
  }
  /** Whether the change last planned has anything leaving. */
  var leaves = false
    private set

  /**
   * counter: while the prefix's last character overlaps another, everything but the prefix is
   * masked from that character's middle over its right half. The prefix draws on top.
   */
  private fun applyPrefixFade(f: FloatArray, ids: Array<String>) {
    var last: Piece? = null
    var lastInk: RectF? = null
    val others = ArrayList<Pair<Piece, RectF?>>()
    for ((n, id) in ids.withIndex()) {
      val piece = pieces[id] ?: continue
      val ink = piece.currentInk()
      if (f[n * STRIDE + TorphFrame.PHASE] < 1.5f && prefixEnd >= 0 && piece.start < prefixEnd) {
        if (ink != null && (last == null || piece.start > last.start)) {
          last = piece
          lastInk = ink
        }
      } else others += piece to ink
    }
    val edge = lastInk?.takeIf { l -> others.any { it.second?.let { o -> RectF.intersects(o, l) } == true } }
      ?.let { it.left + it.width() / 2 }
    for ((piece, _) in others) piece.fade(edge, (lastInk?.width() ?: 0f) / 2)
    last?.fade(null, 0f)
    // Reordering triggers a whole-window layout, so only do it when needed.
    last?.outer?.let { if (host.indexOfChild(it) != host.childCount - 1) it.bringToFront() }
  }

  private fun halt() {
    if (rootX != 0f || rootY != 0f) {
      rootX = 0f
      rootY = 0f
      host.invalidate()
    }
    ticking = false
    Choreographer.getInstance().removeFrameCallback(tick)
    // All at rest, container included: upstream's complete.
    if (morphing) {
      morphing = false
      onComplete?.invoke()
    }
  }

  /** How far a slot's box reaches past its line, above and below, in px (whole points, as upstream). */
  private data class SlotClip(val top: Float, val bottom: Float)
  private var slotClip = SlotClip(0f, 0f)
  private val density get() = context.resources.displayMetrics.density

  /** Upstream's slotClip (utils/slot.ts, styles.ts): digit ink reach plus the 0.15em fade band, past half the line. */
  private fun slotClipOf(paint: TextPaint, line: Float, glyphs: String): SlotClip {
    val ink = Rect()
    paint.getTextBounds(glyphs, 0, glyphs.length, ink)
    val fm = paint.fontMetrics
    // The content area is centred in the line box: its centre sits (ascent - descent) / 2 above the baseline.
    val centre = (-fm.ascent - fm.descent) / 2f
    val inkTop = -ink.top - centre
    val inkBottom = ink.bottom + centre
    val fade = 0.15f * paint.textSize
    val past = { reach: Float -> ceil(maxOf(0f, fade + reach - line / 2f) / density) * density }
    return SlotClip(past(inkTop), past(inkBottom))
  }

  /** The box a digit slot clips to: its line grown by the slot padding (the mask's extent). */
  private fun band(line: RectF) = RectF(line.left, line.top - slotClip.top, line.right, line.bottom + slotClip.bottom)

  private fun single(s: String): Boolean {
    if (s.isBlank()) return false
    if (s.length == 1 && !Character.isSurrogate(s[0])) return true
    val it = BreakIterator.getCharacterInstance()
    it.setText(s)
    it.first()
    return it.next() == s.length
  }

  /** Whether the pair shapes into fewer glyphs together than apart. */
  private fun ligated(p: TextPaint, font: String, a: String, b: String): Boolean {
    // Cached per font and pair: scrubbing reshapes the same digit pairs repeatedly.
    val key = "$font|$a|$b"
    ligatures[key]?.let { return it }
    if (ligatures.size > 512) ligatures.clear()
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      // Without glyph counts: a ligature is one cluster, so b's first unit gets no advance of its own.
      val ab = a + b
      val advances = FloatArray(ab.length)
      p.getTextWidths(ab, advances)
      return (advances[a.length] == 0f && p.measureText(b) > 0f).also { ligatures[key] = it }
    }
    fun glyphs(t: String) = TextRunShaper.shapeTextRun(t, 0, t.length, 0, t.length, 0f, 0f, false, p).glyphCount()
    return (glyphs(a + b) < glyphs(a) + glyphs(b)).also { ligatures[key] = it }
  }
  private val ligatures = HashMap<String, Boolean>()

  private fun shapedEnd(s: String) = s.isNotEmpty() && s != "\n" && SHAPED.contains(Character.UnicodeScript.of(s.codePointBefore(s.length)).name)
  private fun shapedStart(s: String) = s.isNotEmpty() && s != "\n" && SHAPED.contains(Character.UnicodeScript.of(s.codePointAt(0)).name)

  @SuppressLint("ViewConstructor")
  private inner class Piece(private var unit: TorphUnit, slot: Boolean, feather: Boolean, slotInset: Float) {
    /** The same glyphs in new paint. */
    fun repaint(next: TorphUnit) {
      unit = next
      inner.unit = next
      inner.invalidate()
    }
    val start get() = unit.start
    /** Testing: what it draws. */
    val text get() = inner.shownSubstitute ?: unit.source.spanned.subSequence(unit.start, unit.end).toString()
    /** The paragraph it draws from. */
    val view get() = unit.source.view
    /** Its glyphs' ink at rest, view px. */
    private val restInk: RectF? by lazy {
      var box: RectF? = null
      for (i in unit.start until unit.end) {
        val r = unit.source.ink(i, unit.source.spanned[i].toString())
        if (r.isEmpty) continue
        box = box?.apply { union(r) } ?: r
      }
      box
    }
    /** Where its ink is now. */
    fun currentInk(): RectF? = restInk?.let { RectF(it).apply { offset(outer.translationX, outer.translationY) } }
    /** Drawn only right of `edge` (view px), opening over `width`; null: unmasked. */
    fun fade(edge: Float?, width: Float) {
      val local = edge?.let { it - (outerRect.left + outer.translationX) } ?: Float.NaN
      if (local != outer.edge || width != outer.edgeWidth) {
        outer.edge = local
        outer.edgeWidth = width
        outer.invalidate()
      }
    }
    val outer = SlotFrame(context)
    val inner = Glyphs(context, unit, padded())
    private val outerRect: Rect
    private val pad: Rect = padded()
    private var shownBlur = 0f
    /** The slot's own clip, and whether mask's sideways clip (the box's four edges) replaces it. */
    private var slotClip: Rect? = null
    private var sides = false

    init {
      outerRect = if (slot) {
        val b = band(unit.source.line(unit.start))
        Rect(pad.left, floor(b.top).toInt(), pad.right, ceil(b.bottom).toInt())
      } else Rect(pad)
      // Upstream clips a pixel inside the slot's box vertically (clip-path: inset(1px …)).
      outer.clipChildren = false
      outer.clipToPadding = false
      if (debug) {
        // Upstream's debug outline: the box the engine moves.
        outer.foreground = android.graphics.drawable.GradientDrawable().apply {
          setStroke(density.toInt().coerceAtLeast(1), Color.argb(160, 255, 59, 48))
        }
      }
      if (slot) {
        // Upstream's inset(1px …), or a wheel's inset(0 …).
        val inset = if (slotInset <= 0f) 0 else (slotInset * density).toInt().coerceAtLeast(1)
        slotClip = Rect(-outerRect.width(), inset, outerRect.width() * 2, outerRect.height() - inset)
        outer.clipBounds = slotClip
        // Upstream fades slot edges only for slots marked moving (mask's, not classic's digits).
        outer.feather = if (feather) 0.15f * fontSize else 0f
      }
      outer.addView(inner)
      host.addView(outer)
      outer.measure(View.MeasureSpec.makeMeasureSpec(outerRect.width(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(outerRect.height(), View.MeasureSpec.EXACTLY))
      outer.layout(outerRect.left, outerRect.top, outerRect.right, outerRect.bottom)
      inner.measure(View.MeasureSpec.makeMeasureSpec(pad.width(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(pad.height(), View.MeasureSpec.EXACTLY))
      inner.layout(pad.left - outerRect.left, pad.top - outerRect.top, pad.right - outerRect.left, pad.bottom - outerRect.top)
    }

    /** The unit's box grown by a font size each way: ink overhangs the typographic box. */
    private fun padded(): Rect {
      val r = unit.rect
      return Rect(floor(r.left - fontSize).toInt(), floor(r.top - fontSize).toInt(), ceil(r.right + fontSize).toInt(), ceil(r.bottom + fontSize).toInt())
    }

    fun remove() = host.removeView(outer)

    /** Testing: its graphemes' boxes as drawn now, host px (for scriptGlyphs). */
    fun glyphBoxes(): List<Pair<String, RectF>>? {
      if (inner.shownSubstitute != null || inner.rollSteps > 0) return null
      return graphemeBoxes(unit.source, unit.start, unit.end).map { (g, r) ->
        val pts = floatArrayOf(r.left - pad.left, r.top - pad.top, r.right - pad.left, r.top - pad.top,
          r.left - pad.left, r.bottom - pad.top, r.right - pad.left, r.bottom - pad.top)
        inner.mapDrawn(pts)
        for (i in pts.indices step 2) { pts[i] += inner.left; pts[i + 1] += inner.top }
        outer.matrix.mapPoints(pts)
        for (i in pts.indices step 2) { pts[i] += outer.left; pts[i + 1] += outer.top }
        val xs = pts.filterIndexed { i, _ -> i % 2 == 0 }
        val ys = pts.filterIndexed { i, _ -> i % 2 == 1 }
        g to RectF(xs.min(), ys.min(), xs.max(), ys.max())
      }
    }

    /** The 2D linear matrix, reused every frame; `linear` while it is applied. */
    private val linearMatrix = android.graphics.Matrix()
    private val linearValues = FloatArray(9)
    private var linear = false

    fun apply(f: FloatArray, o: Int, tintColor: Int) {
      // trend: the change's colour over the glyphs, fading back to the text's own.
      val tint = if (tintColor == 0) 0f else (f[o + TorphFrame.TINT] * 255).toInt() / 255f
      // Its substitute (e.g. reveal's old character) until the half-turn.
      val glyph = f[o + TorphFrame.GLYPH].toInt()
      if (glyph != inner.swapped) {
        inner.swapped = glyph
        inner.invalidate()
      }
      // typewriter's caret.
      val caret = f[o + TorphFrame.CARET]
      if (caret != inner.caret) {
        inner.caret = caret
        inner.invalidate()
      }
      if (tint != inner.tint || tintColor != inner.tintColor) {
        inner.tint = tint
        inner.tintColor = tintColor
        inner.invalidate()
      }
      // neon's glow and glitch's split, drawn under the glyphs (Glyphs.onDraw).
      val glow = f[o + TorphFrame.GLOW]
      val glowAlpha = f[o + TorphFrame.GLOW_ALPHA]
      val split = f[o + TorphFrame.SPLIT]
      if (glow != inner.glow || glowAlpha != inner.glowAlpha || split != inner.split) {
        inner.glow = glow
        inner.glowAlpha = glowAlpha
        inner.glowColor = glowColor
        inner.split = split
        inner.splitColors = splitColors
        inner.invalidate()
      }
      // odometer: a wheel turning through the digits between.
      val steps = f[o + TorphFrame.ROLL_STEPS].toInt()
      val roll = if (steps > 0) f[o + TorphFrame.ROLL] else 0f
      if (steps != inner.rollSteps || roll != inner.roll || f[o + TorphFrame.ROLL_SPACING] != inner.rollSpacing) {
        inner.rollSteps = steps
        inner.roll = roll
        inner.rollFrom = f[o + TorphFrame.ROLL_FROM].toInt()
        inner.rollDir = f[o + TorphFrame.ROLL_DIR].toInt()
        inner.rollSpacing = f[o + TorphFrame.ROLL_SPACING]
        inner.invalidate()
      }
      // The frame moves, then scales about its origin; a view scales before translating, so the
      // pivot is that origin minus the move.
      val moveX = f[o + TorphFrame.X] - unit.rect.left
      val moveY = f[o + TorphFrame.Y] - unit.rect.top
      outer.translationX = moveX
      outer.translationY = moveY
      outer.pivotX = f[o + TorphFrame.ORIGIN_X] - moveX - outerRect.left
      outer.pivotY = f[o + TorphFrame.ORIGIN_Y] - moveY - outerRect.top
      outer.scaleX = f[o + TorphFrame.SCALE]
      outer.scaleY = f[o + TorphFrame.SCALE]
      // Alpha on the glyphs, not the outer view: HWUI's alpha layer would clip glyphs slid past its bounds.
      // backface-visibility: hidden, turned past edge-on.
      val back = f[o + TorphFrame.BACKFACE_HIDDEN] > 0.5f &&
        kotlin.math.cos(Math.toRadians(f[o + TorphFrame.ROTATE_X].toDouble())) * kotlin.math.cos(Math.toRadians(f[o + TorphFrame.ROTATE_Y].toDouble())) < 0
      inner.alpha = if (back) 0f else f[o + TorphFrame.OPACITY]
      // mask's sideways clip: the box's own four edges.
      val clipSides = f[o + TorphFrame.CLIP_SIDES] > 0.5f
      if (clipSides != sides) {
        sides = clipSides
        outer.clipBounds = if (clipSides) Rect(floor(unit.rect.left - outerRect.left).toInt(), 0,
          ceil(unit.rect.right - outerRect.left).toInt(), outerRect.height()) else slotClip
      }
      // A 3D turn draws through a perspective matrix (Glyphs.turn); flat, the view's own transform.
      val rx = f[o + TorphFrame.ROTATE_X]
      val ry = f[o + TorphFrame.ROTATE_Y]
      if (rx != 0f || ry != 0f) {
        if (linear) {
          inner.linear(null)
          linear = false
        }
        inner.translationX = 0f
        inner.translationY = 0f
        inner.rotation = 0f
        inner.turn(rx, ry, f[o + TorphFrame.PERSPECTIVE],
          f[o + TorphFrame.TURN_X] - moveX - pad.left, f[o + TorphFrame.TURN_Y] - moveY - pad.top,
          f[o + TorphFrame.TURN_Z], f[o + TorphFrame.DX], f[o + TorphFrame.DY])
      } else {
        inner.flat()
        // The 2D linear part (smoke's skew, squash's stretch) as one render-node matrix; skipped at identity.
        val ma = f[o + TorphFrame.MA]
        val mb = f[o + TorphFrame.MB]
        val mc = f[o + TorphFrame.MC]
        val md = f[o + TorphFrame.MD]
        if (ma != 1f || mb != 0f || mc != 0f || md != 1f) {
          val dx = f[o + TorphFrame.DX]
          val dy = f[o + TorphFrame.DY]
          val ox = f[o + TorphFrame.M_ORIGIN_X] - moveX - pad.left
          val oy = f[o + TorphFrame.M_ORIGIN_Y] - moveY - pad.top
          inner.translationX = 0f
          inner.translationY = 0f
          inner.rotation = 0f
          // translate(dx, dy) · translate(o) · M · translate(−o), in the glyphs' own coordinates.
          linearValues[0] = ma; linearValues[1] = mc; linearValues[2] = dx + ox - ma * ox - mc * oy
          linearValues[3] = mb; linearValues[4] = md; linearValues[5] = dy + oy - mb * ox - md * oy
          linearValues[6] = 0f; linearValues[7] = 0f; linearValues[8] = 1f
          linearMatrix.setValues(linearValues)
          inner.linear(linearMatrix)
          linear = true
        } else {
          if (linear) {
            inner.linear(null)
            linear = false
          }
          inner.translationX = f[o + TorphFrame.DX]
          inner.translationY = f[o + TorphFrame.DY]
          inner.rotation = f[o + TorphFrame.ROTATE]
        }
      }
      val clipTop = f[o + TorphFrame.CLIP_TOP]
      val clipBottom = f[o + TorphFrame.CLIP_BOTTOM]
      inner.clipBounds = if (clipTop > 0f || clipBottom > 0f) {
        // Inset from the text box, in the glyphs' own (moving) coordinates.
        val top = unit.rect.top - pad.top + clipTop * unit.rect.height()
        val bottom = unit.rect.bottom - pad.top - clipBottom * unit.rect.height()
        Rect(0, top.toInt(), pad.width(), maxOf(top, bottom).toInt())
      } else null
      // New RenderEffect only per quarter-pixel change: one per frame per piece stalls frames.
      val blur = (f[o + TorphFrame.BLUR] * 4).toInt() / 4f
      if (blur != shownBlur) {
        shownBlur = blur
        // CSS blur(r) has σ = r; Android maps radius to σ = 0.57735·radius + 0.5, so invert that.
        val radius = if (blur > 0.5f) (blur - 0.5f) / 0.57735f else blur * 0.01f
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S)
          inner.setRenderEffect(if (blur > 0f) RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.DECAL) else null)
        else inner.maskBlur = blur // before RenderEffect: a mask filter on the glyphs' own paint
      }
    }
  }

  /** A piece's outer view; for a slot, its feathered edge: a vertical alpha ramp at top and bottom. */
  private class SlotFrame(context: Context) : FrameLayout(context) {
    var feather = 0f
      set(value) {
        field = value
        setWillNotDraw(value <= 0f)
        if (value > 0f) setLayerType(LAYER_TYPE_HARDWARE, null)
      }
    private val mask = Paint(Paint.ANTI_ALIAS_FLAG).apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_IN) }
    private var maskHeight = -1
    /** counter's prefix fade: clear left of `edge` (own px), opening over `edgeWidth`; NaN: none. */
    var edge = Float.NaN
    var edgeWidth = 0f
    private val edgeMask = Paint(Paint.ANTI_ALIAS_FLAG).apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_IN) }

    override fun dispatchDraw(canvas: Canvas) {
      if (!edge.isNaN()) {
        val w = width.toFloat()
        val h = height.toFloat()
        // Pad by the piece's size: all a turning wheel's window can reach.
        val save = canvas.saveLayer(-w, -h, w * 2, h * 2, null)
        if (feather > 0f && height > 0) featherDraw(canvas) else super.dispatchDraw(canvas)
        val ramp = maxOf(edgeWidth, 0.001f)
        edgeMask.shader = LinearGradient(edge, 0f, edge + ramp, 0f, 0, Color.BLACK, Shader.TileMode.CLAMP)
        canvas.drawRect(-w, -h, w * 2, h * 2, edgeMask)
        canvas.restoreToCount(save)
        return
      }
      if (feather <= 0f || height == 0) return super.dispatchDraw(canvas)
      featherDraw(canvas)
    }

    private fun featherDraw(canvas: Canvas) {
      val save = canvas.saveLayer(-width.toFloat(), 0f, width * 2f, height.toFloat(), null)
      super.dispatchDraw(canvas)
      if (maskHeight != height) {
        maskHeight = height
        val f = (feather / height).coerceAtMost(0.5f)
        mask.shader = LinearGradient(0f, 0f, 0f, height.toFloat(), intArrayOf(0, Color.BLACK, Color.BLACK, 0), floatArrayOf(0f, f, 1f - f, 1f), Shader.TileMode.CLAMP)
      }
      canvas.drawRect(-width.toFloat(), 0f, width * 2f, height.toFloat(), mask)
      canvas.restoreToCount(save)
    }
  }

  @SuppressLint("ViewConstructor")
  private class Glyphs(context: Context, var unit: TorphUnit, private val pad: Rect) : View(context) {
    /** typewriter's caret: upstream's `box-shadow: 0.06em 0 0 0 currentColor`, a bar past the box's right edge. */
    var caret = 0f
    private val caretPaint = Paint()
    var tint = 0f
    var tintColor = 0
    /** neon: upstream's `text-shadow: 0 0 r currentColor, 0 0 4r currentColor` (CSS shadow σ = r/2). */
    var glow = 0f
    var glowAlpha = 0f
    var glowColor = 0
    /** glitch: copies `split` px right in the first colour and left in the second, under the glyphs. */
    var split = 0f
    var splitColors: Pair<Int, Int>? = null
    /** Below API 31 (no RenderEffect): CSS blur(r) as a mask filter on the glyphs; 0, none. */
    var maskBlur = 0f
      set(value) {
        if (field == value) return
        field = value
        invalidate()
      }
    /** Below API 29 (no View.animationMatrix): the 2D linear matrix, applied when drawing. */
    private var drawnLinear: android.graphics.Matrix? = null

    /** The 2D linear part as the render node's matrix, or drawn through it before API 29. */
    fun linear(m: android.graphics.Matrix?) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) animationMatrix = m
      else {
        drawnLinear = m
        invalidate()
      }
    }
    var roll = 0f
    var rollFrom = 0
    var rollDir = 1
    var rollSteps = 0
    /** Frame.rollSpacing: 0, one line per digit; else the gap as a share of the cap height, signed. */
    var rollSpacing = 0f
    private val fadeMask = Paint(Paint.ANTI_ALIAS_FLAG).apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_IN) }
    private data class Wheel(val unit: TorphUnit, val from: Int, val dir: Int, val steps: Int, val spacing: Float)
    private class WheelMetrics(val step: Float, val fade: Float, val begin: RectF, val end: RectF)
    private var wheel: Pair<Wheel, WheelMetrics>? = null
    /** The substitute drawn instead of the unit's glyphs (1-based; 0: its own). */
    var swapped = 0
    /** A substitute's glyphs; below API 31 (no TextRunShaper), none: it draws as a text run at (x, y). */
    private class Shaped(val text: String, val glyphs: IntArray, val positions: FloatArray, val font: android.graphics.fonts.Font?,
      val x: Float = 0f, val y: Float = 0f)
    private var shapes: Array<Shaped> = emptyArray()
    private var swapPaint: Paint? = null
    /** Testing: the substitute while it is drawn. */
    val shownSubstitute: String? get() = shapes.getOrNull(swapped - 1)?.text

    /** Shapes each substitute once in the unit's first character's style, so frames skip text layout. */
    fun substitute(texts: List<String>) {
      val source = unit.source
      val p = source.paint(unit.start, unit.start + 1)
      val line = source.layout.getLineForOffset(unit.start)
      val x = source.layout.getPrimaryHorizontal(unit.start) + source.nudge(unit.start) + source.view.compoundPaddingLeft
      val y = source.layout.getLineBaseline(line).toFloat() + source.view.extendedPaddingTop
      shapes = Array(minOf(texts.size, MAX_SUBSTITUTES)) { k ->
        val text = texts[k]
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return@Array Shaped(text, IntArray(0), FloatArray(0), null, x, y)
        val shaped = TextRunShaper.shapeTextRun(text, 0, text.length, 0, text.length, x, y, false, p)
        val n = shaped.glyphCount()
        Shaped(text, IntArray(n) { shaped.getGlyphId(it) },
          FloatArray(n * 2) { if (it % 2 == 0) shaped.getGlyphX(it / 2) else shaped.getGlyphY(it / 2) },
          if (n > 0) shaped.getFont(0) else null)
      }
      swapPaint = p
    }

    /** The turn's projective matrix, reused to avoid per-frame allocation. */
    private val turnMatrix = android.graphics.Matrix()
    private val turnValues = FloatArray(9)
    private var turned = false

    /**
     * CSS `perspective(d) translate(dx, dy) rotateX(rx) rotateY(ry)` about (ox, oy, oz) as a plane
     * homography: p → o + project(R·(p − o) + (dx, dy, 0)), dividing by w = 1 − z/d.
     */
    fun turn(rx: Float, ry: Float, d: Float, ox: Float, oy: Float, oz: Float, dx: Float, dy: Float) {
      val a = Math.toRadians(rx.toDouble())
      val b = Math.toRadians(ry.toDouble())
      val ca = kotlin.math.cos(a); val sa = kotlin.math.sin(a)
      val cb = kotlin.math.cos(b); val sb = kotlin.math.sin(b)
      // R = Rx·Ry (columns: x, y, z).
      val r00 = cb; val r01 = 0.0; val r02 = sb
      val r10 = sa * sb; val r11 = ca; val r12 = -sa * cb
      val r20 = -ca * sb; val r21 = sa; val r22 = ca * cb
      val bx = -(r00 * ox + r01 * oy + r02 * oz) + dx
      val by = -(r10 * ox + r11 * oy + r12 * oz) + dy
      val bz = -(r20 * ox + r21 * oy + r22 * oz)
      val k = if (d > 0f) 1.0 / d else 0.0
      val w = 1 - bz * k
      turnValues[0] = (r00 - ox * r20 * k).toFloat(); turnValues[1] = (r01 - ox * r21 * k).toFloat(); turnValues[2] = (bx + ox * w).toFloat()
      turnValues[3] = (r10 - oy * r20 * k).toFloat(); turnValues[4] = (r11 - oy * r21 * k).toFloat(); turnValues[5] = (by + oy * w).toFloat()
      turnValues[6] = (-r20 * k).toFloat(); turnValues[7] = (-r21 * k).toFloat(); turnValues[8] = w.toFloat()
      turnMatrix.setValues(turnValues)
      turned = true
      invalidate()
    }

    /** Testing: maps points from this view's drawing to its frame, as drawn now. */
    fun mapDrawn(pts: FloatArray) {
      if (turned) turnMatrix.mapPoints(pts)
      drawnLinear?.mapPoints(pts)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) animationMatrix?.mapPoints(pts)
      matrix.mapPoints(pts)
    }

    fun flat() {
      if (!turned) return
      turned = false
      invalidate()
    }

    override fun onDraw(canvas: Canvas) {
      canvas.save()
      if (turned) canvas.concat(turnMatrix)
      drawnLinear?.let { canvas.concat(it) }
      canvas.translate(-pad.left.toFloat(), -pad.top.toFloat())
      if (caret > 0.001f) {
        // Outside the text's own clip: the shadow reaches past the root's edge, as on the web.
        val p = unit.source.paint(unit.start, minOf(unit.start + 1, unit.end))
        val r = unit.rect
        caretPaint.color = p.color
        caretPaint.alpha = (Color.alpha(p.color) * caret).toInt()
        canvas.drawRect(r.right, r.top, r.right + 0.06f * p.textSize * caret, r.bottom, caretPaint)
      }
      if (rollSteps > 0) {
        // A column of digits from rollFrom, `roll` of them turned.
        var step = unit.rect.height()
        var fade = 0f
        var window: RectF? = null
        if (rollSpacing != 0f) {
          // counter wheel: pitch is cap height plus ceil(0.66 cap), seen through the ink grown by the gap.
          // Glyph outlines are measured once per turn.
          val key = Wheel(unit, rollFrom, rollDir, rollSteps, rollSpacing)
          val m = wheel?.takeIf { it.first == key }?.second ?: run {
            val density = resources.displayMetrics.density
            val p = unit.source.paint(unit.start, unit.start + 1)
            val cap = capHeight(p) / density
            val gap = ceil(cap * kotlin.math.abs(rollSpacing))
            val to = ((rollFrom + rollDir * rollSteps) % 10 + 10) % 10
            WheelMetrics(
              (cap + gap) * density * (if (rollSpacing < 0) -1 else 1),
              (if (gap > 30) floor(gap * 0.8f) else gap - 1) * density,
              unit.source.ink(unit.start, rollFrom.toString()),
              unit.source.ink(unit.start, to.toString()),
            ).also { wheel = key to it }
          }
          step = m.step
          fade = m.fade
          val end = m.end
          var box = end
          if (rollSpacing > 0) {
            // The old digit's ink eases into the new one's as it turns.
            val begin = m.begin
            val t = roll / rollSteps
            box = RectF(begin.left + (end.left - begin.left) * t, begin.top + (end.top - begin.top) * t,
              begin.right + (end.right - begin.right) * t, begin.bottom + (end.bottom - begin.bottom) * t)
          }
          window = RectF(box.left - box.width() / 2, box.top - fade, box.right + box.width() / 2, box.bottom + fade)
        }
        // trend: the digits again in the tint, `tint` of the way.
        val tinted = if (tint > 0f && tintColor != 0)
          Color.argb((Color.alpha(tintColor) * tint).toInt(), Color.red(tintColor), Color.green(tintColor), Color.blue(tintColor))
        else null
        // Faded at the window's top and bottom; with a tint, both are masked together as one layer.
        val e = window?.let { (fade / maxOf(it.height(), 1f)).coerceAtMost(0.5f) } ?: 0f
        val layer = if (window != null && tinted != null) canvas.saveLayer(window, null) else null
        val fadeOf = window?.takeIf { layer == null }?.let {
          canvas.clipRect(it)
          Fade(it.top, it.bottom, e)
        }
        val first = kotlin.math.floor(roll).toInt()
        val lo = if (window != null) maxOf(0, first - 1) else first
        val hi = if (window != null) minOf(rollSteps, first + 2) else minOf(first + 1, rollSteps)
        for (k in lo..hi) {
          val digit = ((rollFrom + rollDir * k) % 10 + 10) % 10
          unit.source.drawText(canvas, unit.start, digit.toString(), rollDir * (k - roll) * step, fade = fadeOf)
          if (tinted != null) unit.source.drawText(canvas, unit.start, digit.toString(), rollDir * (k - roll) * step, tinted, fadeOf)
        }
        if (layer != null) {
          fadeMask.shader = LinearGradient(0f, window!!.top, 0f, window.bottom, intArrayOf(0, Color.BLACK, Color.BLACK, 0),
            floatArrayOf(0f, e, 1f - e, 1f), Shader.TileMode.CLAMP)
          canvas.drawRect(window, fadeMask)
          canvas.restoreToCount(layer)
        }
        canvas.restore()
        return
      }
      if (swapped > 0) {
        // Substitutes aren't clipped to the paragraph: on the web they overflow their box.
        shapes.getOrNull(swapped - 1)?.let { sh ->
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) sh.font?.let { canvas.drawGlyphs(sh.glyphs, 0, sh.positions, 0, sh.glyphs.size, it, swapPaint!!) }
          else canvas.drawTextRun(sh.text, 0, sh.text.length, 0, sh.text.length, sh.x, sh.y, false, swapPaint!!)
        }
        canvas.restore()
        return
      }
      // neon's halo, outside the text's clip (a shadow overflows its box on the web).
      if (glow > 0f && glowAlpha > 0f) {
        val color = if (glowColor != 0) glowColor else null
        // Outer (4r) first, as CSS paints a shadow list last to first.
        unit.source.draw(canvas, unit.start, unit.end, color, blur = blurOf(4f * glow), alpha = glowAlpha)
        unit.source.draw(canvas, unit.start, unit.end, color, blur = blurOf(glow), alpha = glowAlpha)
      }
      // RN's <Text> never draws ink outside its frame.
      canvas.clipRect(0, 0, unit.source.width, unit.source.height)
      // glitch's chromatic split, under the glyphs.
      val pair = splitColors
      if (split != 0f && pair != null) {
        canvas.save()
        canvas.translate(-split, 0f)
        unit.source.draw(canvas, unit.start, unit.end, pair.second)
        canvas.translate(2f * split, 0f)
        unit.source.draw(canvas, unit.start, unit.end, pair.first)
        canvas.restore()
      }
      // trend: blend each run's colour toward the tint, as CSS does; an overlaid copy would darken edges.
      // CSS blur(r) has σ = r; blurOf takes a shadow's r (σ = r/2).
      val blurred = if (maskBlur > 0f) blurOf(2f * maskBlur) else null
      if (tint > 0f && tintColor != 0) unit.source.draw(canvas, unit.start, unit.end, tint = tintColor, amount = tint, blur = blurred)
      else unit.source.draw(canvas, unit.start, unit.end, blur = blurred)
      canvas.restore()
    }
  }

  private companion object {
    /** Floats per frame from the engine (fields in TorphFrame). */
    const val STRIDE = TorphFrame.STRIDE

    /** A cached mask filter for CSS shadow blur `r` px (σ = r/2), per quarter pixel. */
    private val blurs = HashMap<Int, BlurMaskFilter>()
    fun blurOf(r: Float): BlurMaskFilter? {
      val key = (r * 4).roundToInt()
      if (key <= 0) return null
      // Bounded, since a fading glow passes through many radii.
      if (blurs.size > 64 && key !in blurs) blurs.clear()
      return blurs.getOrPut(key) {
        val sigma = key / 8f
        BlurMaskFilter(if (sigma > 0.5f) (sigma - 0.5f) / 0.57735f else sigma * 0.01f + 0.01f, BlurMaskFilter.Blur.NORMAL)
      }
    }

    /** The cap height, px: the top of an "H". */
    fun capHeight(p: TextPaint): Float {
      val path = android.graphics.Path()
      p.getTextPath("H", 0, 1, 0f, 0f, path)
      val r = RectF()
      path.computeBounds(r, true)
      return -r.top
    }

    /** Max substitutes shaped per box (cache bound). */
    const val MAX_SUBSTITUTES = 64

    /** What a slot holds unless its kind says otherwise (upstream DIGIT_INK). */
    const val SLOT_INK = "0123456789$€£¥%,."
    val SHAPED = setOf(
      "ARABIC", "SYRIAC", "NKO", "MONGOLIAN", "ADLAM", "MANDAIC", "HANIFI_ROHINGYA", "DEVANAGARI", "BENGALI",
      "GURMUKHI", "GUJARATI", "ORIYA", "TAMIL", "TELUGU", "KANNADA", "MALAYALAM", "SINHALA", "THAI", "LAO",
      "MYANMAR", "KHMER", "TIBETAN",
    )
  }
}
