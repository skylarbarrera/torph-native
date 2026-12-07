package torph.core

/** The engine's eased container size for a self-sizing view (Container.hpp), in px. Main thread. */
internal class TorphContainerSize {
  private var ptr = TorphEngine.nativeSizeCreate()

  fun close() {
    if (ptr != 0L) TorphEngine.nativeSizeDestroy(ptr)
    ptr = 0
  }

  // Frees native memory even if the view is never explicitly closed.
  @Suppress("deprecation")
  protected fun finalize() = close()

  fun begin(width: Double, height: Double, valueKey: String, durationMs: Double, ease: String, preset: String, startMs: Double, animate: Boolean) {
    if (ptr != 0L) TorphEngine.nativeSizeBegin(ptr, width, height, valueKey, durationMs, ease, preset, startMs, animate)
  }

  /** [width, height] at `nowMs`, NaN before the first value. */
  fun sample(nowMs: Double): DoubleArray = if (ptr == 0L) doubleArrayOf(Double.NaN, Double.NaN) else TorphEngine.nativeSizeSample(ptr, nowMs)
  fun active(nowMs: Double) = ptr != 0L && TorphEngine.nativeSizeActive(ptr, nowMs)
}

/** A run of the text and what the marks set on it (null: the base style's). */
internal class TorphMarkRun(
  val start: Int,
  val end: Int,
  val fontFamily: String?,
  val fontSize: Float?,
  val fontWeight: Int?,
  val letterSpacing: Float?,
  val color: Int?,
)

/** The engine's marks for one value (Marks.hpp): its runs, its keys and counter's nudged points. */
internal class TorphMarks(val runs: List<TorphMarkRun>, val metricKey: String, val paintKey: String, val pointNudges: IntArray)

/**
 * The C++ engine's Session (matching and motion) for one text view. Main thread only.
 * Calls after close() are no-ops, since posted work can arrive after a view is dropped.
 */
internal class TorphEngine(decimal: String, group: String, locale: String) {
  private var ptr = nativeCreate(decimal, group, locale)
  val closed: Boolean get() = ptr == 0L

  fun close() {
    if (ptr != 0L) nativeDestroy(ptr)
    ptr = 0
  }

  fun setPreset(name: String) = !closed && nativeSetPreset(ptr, name)
  /** A new locale applies from the next change. */
  fun setLocale(decimal: String, group: String, locale: String) {
    if (!closed) nativeSetLocale(ptr, decimal, group, locale)
  }
  /** lineClearPx 0: upstream's rule (a line plus the slot padding). */
  fun configure(durationMs: Double, reducedMotion: Boolean, fontSizePx: Double, lineClearPx: Double, slotTopPx: Double, slotBottomPx: Double, rtl: Boolean) {
    if (!closed) nativeConfigure(ptr, durationMs, reducedMotion, fontSizePx, lineClearPx, slotTopPx, slotBottomPx, rtl)
  }
  /** A spring's own duration, NaN for a curve, or -1 if the engine can't read it. */
  fun setEase(ease: String): Double = if (closed) -1.0 else nativeSetEase(ptr, ease)
  val maxBlur: Double get() = if (closed) 0.0 else nativeMaxBlur(ptr)
  /** Glyphs the look's slot padding is measured on. */
  val slotInk: String get() = if (closed) "" else nativeSlotInk(ptr)
  /** counter: fade what follows the figure's prefix while they overlap (not under a fill). */
  val prefixFade: Boolean get() = !closed && nativePrefixFade(ptr)
  /** The fill decoration's colours, ARGB; empty for none. */
  val fill: IntArray get() = if (closed) IntArray(0) else nativeFill(ptr)
  /** The colour the last change flashes (trend), ARGB; 0 for none. */
  val tint: Int get() = if (closed) 0 else nativeTint(ptr)
  /** neon's glow colour (ARGB; 0 = text colour), then glitch's split pair (right, left) if any. */
  val shadowColors: IntArray get() = if (closed) IntArray(1) else nativeShadowColors(ptr)

  /** The new value's segments, in text order: (id, text). */
  fun setText(text: String, nowMs: Double = Double.NaN, cursor: Int = -1, rowKeys: Array<String>? = null): List<Pair<String, String>> {
    if (closed) return emptyList()
    val flat = nativeSetText(ptr, text, nowMs, cursor, rowKeys)
    return (flat.indices step 2).map { flat[it] to flat[it + 1] }
  }

  /** The whole view's offset at [nowMs] from root effects (stamp's shake), px: [dx, dy]. */
  fun rootOffset(nowMs: Double): DoubleArray = if (closed) DoubleArray(2) else nativeRootOffset(ptr, nowMs)

  /** What the last layout drew (runs, ligatures): each box's ID and its first and last segment index. */
  fun groups(): List<Triple<String, Int, Int>> {
    if (closed) return emptyList()
    val ids = nativeGroupIds(ptr)
    val ranges = nativeGroupRanges(ptr)
    return ids.indices.map { Triple(ids[it], ranges[it * 2], ranges[it * 2 + 1]) }
  }

  /** Words the last setText split: (wordId, letterId, letterText). */
  fun splits(): List<Triple<String, String, String>> {
    if (closed) return emptyList()
    val flat = nativeSplits(ptr)
    return (flat.indices step 3).map { Triple(flat[it], flat[it + 1], flat[it + 2]) }
  }

  fun layout(geometry: FloatArray, nowMs: Double, letterIds: Array<String>, letterBoxes: FloatArray, joinsNext: BooleanArray) {
    if (!closed) nativeLayout(ptr, geometry, nowMs, letterIds, letterBoxes, joinsNext)
  }

  /** Each box's substitute texts for this change, by ID (Frame glyph k draws the k-th). */
  fun substitutes(): Map<String, List<String>> {
    if (closed) return emptyMap()
    val flat = nativeSubstitutes(ptr)
    if (flat.isEmpty()) return emptyMap()
    val out = HashMap<String, List<String>>()
    var i = 0
    while (i < flat.size) {
      val n = flat[i + 1].toInt()
      out[flat[i]] = flat.copyOfRange(i + 2, i + 2 + n).toList()
      i += 2 + n
    }
    return out
  }

  /** Device px per CSS px, for plugin options given in CSS px. */
  fun setCssPx(px: Double) {
    if (!closed) nativeSetCssPx(ptr, px)
  }

  /** Whether leaving slot boxes start from whole CSS px as upstream (default) or from where they were drawn. */
  fun setWholePixelExits(on: Boolean) {
    if (!closed) nativeSetWholePixelExits(ptr, on)
  }

  /** Testing: starts the script clock at [origin] ms (seeds scramble's frame grid and RNG). */
  fun scriptClock(origin: Double) {
    if (!closed) nativeScriptClock(ptr, origin)
  }

  /** Side picked by mask's `from` function for the next change (null: the look's own). */
  fun setSide(side: String?) {
    if (!closed) nativeSetSide(ptr, side ?: "")
  }

  /** TorphFrame.STRIDE floats per frame, then their IDs. */
  fun sample(nowMs: Double): Pair<FloatArray, Array<String>> =
    if (closed) FloatArray(0) to emptyArray() else nativeSample(ptr, nowMs) to nativeFrameIds(ptr)
  fun active(nowMs: Double) = !closed && nativeActive(ptr, nowMs)

  companion object {
    fun joinedId(ids: List<String>): String = nativeJoinedId(ids.toTypedArray())

    /** The plugin list's marks for `text`, styled by `styles` (name to fields over the base style). */
    fun marks(text: String, preset: String, decimal: String, group: String, styles: Map<String, TorphMarkStyle>,
              baseSize: Float, baseFamily: String?, baseWeight: Int?): TorphMarks {
      val names = styles.keys.sorted()
      val nums = DoubleArray(names.size * 3)
      val colors = IntArray(names.size)
      val has = BooleanArray(names.size)
      names.forEachIndexed { i, n ->
        val m = styles.getValue(n)
        nums[i * 3] = m.fontSize?.toDouble() ?: Double.NaN
        nums[i * 3 + 1] = m.fontWeight?.toDouble() ?: Double.NaN
        nums[i * 3 + 2] = m.letterSpacing?.toDouble() ?: Double.NaN
        colors[i] = m.color ?: 0
        has[i] = m.color != null
      }
      val out = nativeMarks(text, preset, decimal, group, names.toTypedArray(),
        names.map { styles.getValue(it).fontFamily ?: "" }.toTypedArray(), nums, colors, has, baseSize.toDouble(),
        baseFamily ?: "", baseWeight?.toDouble() ?: Double.NaN)
      val ints = out[0] as IntArray
      val dbl = out[1] as DoubleArray
      @Suppress("UNCHECKED_CAST") val fams = out[2] as Array<String?>
      val runs = (0 until ints.size / 4).map { i ->
        TorphMarkRun(ints[i * 4], ints[i * 4 + 1], fams[i],
          dbl[i * 3].takeIf { !it.isNaN() }?.toFloat(), dbl[i * 3 + 1].takeIf { !it.isNaN() }?.toInt(),
          dbl[i * 3 + 2].takeIf { !it.isNaN() }?.toFloat(), if (ints[i * 4 + 2] != 0) ints[i * 4 + 3] else null)
      }
      return TorphMarks(runs, out[3] as String, out[4] as String, out[5] as IntArray)
    }

    init {
      System.loadLibrary("torphcore")
    }

    @JvmStatic external fun nativeSizeCreate(): Long
    @JvmStatic external fun nativeSizeDestroy(ptr: Long)
    @JvmStatic external fun nativeSizeBegin(ptr: Long, width: Double, height: Double, valueKey: String, durationMs: Double, ease: String, preset: String, startMs: Double, animate: Boolean)
    @JvmStatic external fun nativeSizeSample(ptr: Long, nowMs: Double): DoubleArray
    @JvmStatic external fun nativeSizeActive(ptr: Long, nowMs: Double): Boolean

    @JvmStatic private external fun nativeCreate(decimal: String, group: String, locale: String): Long
    @JvmStatic private external fun nativeSetLocale(ptr: Long, decimal: String, group: String, locale: String)
    @JvmStatic private external fun nativeDestroy(ptr: Long)
    @JvmStatic private external fun nativeSetPreset(ptr: Long, name: String): Boolean
    @JvmStatic private external fun nativeConfigure(ptr: Long, durationMs: Double, reducedMotion: Boolean, fontSize: Double, lineClear: Double, slotTop: Double, slotBottom: Double, rtl: Boolean)
    @JvmStatic private external fun nativeMaxBlur(ptr: Long): Double
    @JvmStatic private external fun nativeSlotInk(ptr: Long): String
    @JvmStatic private external fun nativeTint(ptr: Long): Int
    @JvmStatic private external fun nativeShadowColors(ptr: Long): IntArray
    @JvmStatic private external fun nativePrefixFade(ptr: Long): Boolean
    @JvmStatic private external fun nativeFill(ptr: Long): IntArray
    @JvmStatic private external fun nativeMarks(text: String, preset: String, decimal: String, group: String,
      names: Array<String>, families: Array<String>, numbers: DoubleArray, colors: IntArray, hasColors: BooleanArray,
      baseSize: Double, baseFamily: String, baseWeight: Double): Array<Any>
    @JvmStatic private external fun nativeSetEase(ptr: Long, ease: String): Double
    @JvmStatic private external fun nativeSetText(ptr: Long, text: String, nowMs: Double, cursor: Int, rowKeys: Array<String>?): Array<String>
    @JvmStatic private external fun nativeTween(from: String, to: String, preset: String): Array<String>
    @JvmStatic private external fun nativeRootOffset(ptr: Long, nowMs: Double): DoubleArray

    /** countup: the values from `from` to `to`, each with its time in ms; empty when it doesn't tween. */
    @JvmStatic fun tween(from: String, to: String, preset: String): List<Pair<String, Double>> {
      val flat = nativeTween(from, to, preset)
      return (flat.indices step 2).map { flat[it] to flat[it + 1].toDouble() }
    }
    @JvmStatic private external fun nativeGroupIds(ptr: Long): Array<String>
    @JvmStatic private external fun nativeGroupRanges(ptr: Long): IntArray
    @JvmStatic private external fun nativeSplits(ptr: Long): Array<String>
    @JvmStatic private external fun nativeJoinedId(ids: Array<String>): String
    @JvmStatic private external fun nativeLayout(ptr: Long, geometry: FloatArray, nowMs: Double, letterIds: Array<String>, letterBoxes: FloatArray, joinsNext: BooleanArray)
    @JvmStatic private external fun nativeSample(ptr: Long, nowMs: Double): FloatArray
    @JvmStatic private external fun nativeFrameIds(ptr: Long): Array<String>
    @JvmStatic private external fun nativeActive(ptr: Long, nowMs: Double): Boolean

    /** Testing: two known frames through the same writer as `sample`, for TorphFrame.roundTrip. */
    fun debugFrames(negative: Boolean = false): FloatArray = nativeDebugFrames(negative)
    fun debugFrameIds(): Array<String> = nativeDebugFrameIds()
    @JvmStatic private external fun nativeDebugFrames(negative: Boolean): FloatArray
    @JvmStatic private external fun nativeSubstitutes(ptr: Long): Array<String>
    @JvmStatic private external fun nativeSetSide(ptr: Long, side: String)
    @JvmStatic private external fun nativeScriptClock(ptr: Long, origin: Double)
    @JvmStatic private external fun nativeSetCssPx(ptr: Long, px: Double)
    @JvmStatic private external fun nativeSetWholePixelExits(ptr: Long, on: Boolean)
    @JvmStatic private external fun nativeDebugFrameIds(): Array<String>
  }
}
