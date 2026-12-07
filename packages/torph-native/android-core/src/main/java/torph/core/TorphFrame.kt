package torph.core

import android.util.Log

/**
 * Where each torph::Frame field sits in the engine's flat float array (TorphCoreJni.cpp, `pack`):
 * STRIDE floats per frame. The renderer reads every field through these names.
 */
internal object TorphFrame {
  const val X = 0
  const val Y = 1
  const val W = 2
  const val H = 3
  const val OPACITY = 4
  const val SCALE = 5
  const val ORIGIN_X = 6
  const val ORIGIN_Y = 7
  const val DX = 8
  const val DY = 9
  const val ROTATE = 10
  const val BLUR = 11
  const val CLIP_TOP = 12
  const val CLIP_BOTTOM = 13
  const val SLOT = 14
  const val PHASE = 15
  const val FEATHER = 16
  const val TINT = 17
  const val ROLL = 18
  const val ROLL_FROM = 19
  const val ROLL_DIR = 20
  const val ROLL_STEPS = 21
  const val SLOT_INSET = 22
  const val ROLL_SPACING = 23
  /** typewriter's caret, 0–1 (Frame::caret). */
  const val CARET = 24
  /** C5's 3D turn: degrees, CSS's sign, through PERSPECTIVE px about (TURN_X, TURN_Y, TURN_Z) (Frame::rotateX…turnZ). */
  const val ROTATE_X = 25
  const val ROTATE_Y = 26
  const val PERSPECTIVE = 27
  const val TURN_X = 28
  const val TURN_Y = 29
  const val TURN_Z = 30
  /** C10: 1 clips the box at its own four edges (Frame::clipSides). */
  const val CLIP_SIDES = 31
  /** C6: 1 draws the box's substitute text (reveal's old character until its half-turn; Frame::glyph). */
  const val GLYPH = 32
  /** C5: 1 when the box's back isn't drawn (Frame::backfaceHidden). */
  const val BACKFACE_HIDDEN = 33
  /**
   * C5: a 2D linear transform, CSS matrix(MA, MB, MC, MD, 0, 0), about (M_ORIGIN_X, M_ORIGIN_Y) in the
   * box's coordinates, applied first, inside everything else (smoke's skew, squash's uneven scale and
   * lean; Frame::ma…mOriginY). Identity is (1, 0, 0, 1).
   */
  const val MA = 34
  const val MB = 35
  const val MC = 36
  const val MD = 37
  const val M_ORIGIN_X = 38
  const val M_ORIGIN_Y = 39
  /** C8 neon: the halo's inner blur radius, px (the outer one is 4×), and its alpha (Frame::glow, glowAlpha). */
  const val GLOW = 40
  const val GLOW_ALPHA = 41
  /** C8 glitch: two tinted glyph copies this far right and left, px (Frame::split). */
  const val SPLIT = 42
  const val STRIDE = 43

  /**
   * The bridge round trip: the JNI side writes two Frames with every field set to a distinct value
   * (TorphCoreJni.cpp, nativeDebugFrames: frame 1 is frame 0 + 100, bools and phase swapped), and
   * this reads each back through the names above. Expected values are by field name, here.
   */
  private val expected: List<Pair<String, Pair<Int, Float>>> = listOf(
    "x" to (X to 1.25f), "y" to (Y to 2.25f), "width" to (W to 3.25f), "height" to (H to 4.25f),
    "opacity" to (OPACITY to 0.5f), "scale" to (SCALE to 6.25f), "originX" to (ORIGIN_X to 7.25f),
    "originY" to (ORIGIN_Y to 8.25f), "dx" to (DX to 9.25f), "dy" to (DY to 10.25f), "rotate" to (ROTATE to 11.25f),
    "blur" to (BLUR to 12.25f), "clipTop" to (CLIP_TOP to 0.125f), "clipBottom" to (CLIP_BOTTOM to 0.375f),
    "tint" to (TINT to 0.625f), "roll" to (ROLL to 18.25f), "rollFrom" to (ROLL_FROM to 19f),
    "rollDir" to (ROLL_DIR to -1f), "rollSteps" to (ROLL_STEPS to 21f), "slotInset" to (SLOT_INSET to 22.25f),
    "rollSpacing" to (ROLL_SPACING to -23.25f), "caret" to (CARET to 0.875f),
    "rotateX" to (ROTATE_X to 25.25f), "rotateY" to (ROTATE_Y to 26.25f), "perspective" to (PERSPECTIVE to 27.25f),
    "turnX" to (TURN_X to 28.25f), "turnY" to (TURN_Y to 29.25f), "turnZ" to (TURN_Z to -30.25f),
    "clipSides" to (CLIP_SIDES to 0.0625f), "glyph" to (GLYPH to 31f), "backfaceHidden" to (BACKFACE_HIDDEN to 33f),
    "ma" to (MA to 34.25f), "mb" to (MB to 35.25f), "mc" to (MC to -36.25f), "md" to (MD to 37.25f),
    "mOriginX" to (M_ORIGIN_X to 38.25f), "mOriginY" to (M_ORIGIN_Y to 39.25f),
    "glow" to (GLOW to 40.25f), "glowAlpha" to (GLOW_ALPHA to 0.1875f), "split" to (SPLIT to -42.25f),
  )

  /** "PASS …" or "FAIL …" with every misplaced field. */
  fun roundTrip(negative: Boolean = false): String {
    val f = TorphEngine.debugFrames(negative)
    val ids = TorphEngine.debugFrameIds()
    val bad = ArrayList<String>()
    if (f.size != 2 * STRIDE) bad += "size ${f.size} != ${2 * STRIDE}"
    if (ids.toList() != listOf("bridge-0", "bridge-1")) bad += "ids ${ids.toList()}"
    var checked = 0
    if (f.size == 2 * STRIDE) {
      for (frame in 0..1) {
        val o = frame * STRIDE
        for ((name, at) in expected) {
          val (index, v0) = at
          // Frame 1: +100, except rollDir (flipped).
          val want = if (frame == 0) v0 else if (name == "rollDir") 1f else v0 + 100f
          checked++
          if (f[o + index] != want) bad += "frame $frame $name: read ${f[o + index]}, wrote $want"
        }
        // Bools and phase: frame 0 slot, exit; frame 1 feather, enter.
        val slot = f[o + SLOT] > 0.5f
        val feather = f[o + FEATHER] > 0.5f
        val phase = f[o + PHASE].toInt()
        checked += 3
        if (slot != (frame == 0)) bad += "frame $frame slot: read $slot"
        if (feather != (frame == 1)) bad += "frame $frame feather: read $feather"
        if (phase != (if (frame == 0) 2 else 0)) bad += "frame $frame phase: read $phase"
      }
    }
    return if (bad.isEmpty()) "PASS $checked fields, 2 frames" else "FAIL ${bad.joinToString("; ")}"
  }

  private var ran = false

  /**
   * Debug builds, or any build when asked (`adb shell settings put global torph_bridge_test 1`, as
   * tools/motion-compare/bridge.ts does): once per process, the round trip's result to logcat (tag
   * TorphBridge).
   */
  fun selfTestOnce(context: android.content.Context) {
    if (ran) return
    ran = true
    val asked = android.provider.Settings.Global.getInt(context.contentResolver, "torph_bridge_test", 0) == 1
    if (!asked && context.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE == 0) return
    // The negative control (`adb shell settings put global torph_bridge_negative 1`): the writer
    // swaps turnX and turnY, and the round trip must FAIL naming them.
    val negative = android.provider.Settings.Global.getInt(context.contentResolver, "torph_bridge_negative", 0) == 1
    Log.i("TorphBridge", "jni-kotlin frame round trip${if (negative) " (negative control)" else ""}: ${roundTrip(negative)}")
  }
}
