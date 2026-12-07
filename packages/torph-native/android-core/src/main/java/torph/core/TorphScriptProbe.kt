package torph.core

import android.graphics.Bitmap
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.Choreographer
import android.view.PixelCopy
import android.view.View
import android.view.Window
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.lang.ref.WeakReference

/**
 * Testing: what a scripted view shows, box by box (tools/motion-compare/oracle.ts).
 *
 * A renderer registers itself when a script holds its clock (`seek(-1 - t)`). [capture] answers
 * JSON: the view's bounds in the window, the composited frame around it, and per box (a moving
 * piece, or the whole text at rest) its identity, text, phase, opacity, frame and a frame drawn
 * with every other box hidden. Lengths in dp; images are base64 PNGs at the screen's density.
 */
object TorphScriptProbe {
  private val renderers = ArrayList<WeakReference<TorphEngineRenderer>>()

  internal fun register(renderer: TorphEngineRenderer) {
    renderers.removeAll { it.get() == null || it.get() === renderer }
    renderers += WeakReference(renderer)
  }

  private fun isDescendant(v: View, of: View): Boolean {
    var p: View? = v
    while (p != null) {
      if (p === of) return true
      p = p.parent as? View
    }
    return false
  }

  /** Two frames on: the views' visibility drawn. */
  private fun afterFrames(n: Int, then: () -> Unit) {
    if (n == 0) return then()
    Choreographer.getInstance().postFrameCallback { afterFrames(n - 1, then) }
  }

  private class Request(val view: View, val window: Window, val paddingPx: Int, val done: (String?) -> Unit)
  private val pending = ArrayList<Request>()

  /**
   * The scripted renderer drawing in [view], [paddingPx] around it; null if there is none. Main
   * thread. Requests made in the same frame (a batch of scripted views on screen, oracle.ts
   * `--batch`) are served together: one copy of the window per round, each view's rect cropped
   * from it, and box i of every view isolated in the same round. One request alone is served as
   * before: the same frames and copies.
   */
  fun capture(view: View, window: Window, paddingPx: Int, done: (String?) -> Unit) {
    pending += Request(view, window, paddingPx, done)
    if (pending.size > 1) return
    afterFrames(2) {
      val batch = ArrayList(pending)
      pending.clear()
      serve(batch)
    }
  }

  private class Job(
    val request: Request, val renderer: TorphEngineRenderer, val rect: Rect, val drawn: List<View>,
    val boxes: List<Pair<JSONObject, View>>, val result: JSONObject, val list: JSONArray,
  )

  private fun crop(source: Bitmap, union: Rect, rect: Rect): String {
    val part = Bitmap.createBitmap(source, rect.left - union.left, rect.top - union.top, rect.width(), rect.height())
    val out = ByteArrayOutputStream()
    part.compress(Bitmap.CompressFormat.PNG, 100, out)
    return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
  }

  private fun copyRaw(window: Window, rect: Rect, done: (Bitmap?) -> Unit) {
    val bitmap = Bitmap.createBitmap(rect.width(), rect.height(), Bitmap.Config.ARGB_8888)
    PixelCopy.request(window, rect, bitmap, { result ->
      done(if (result == PixelCopy.SUCCESS) bitmap else null)
    }, Handler(Looper.getMainLooper()))
  }

  private fun serve(requests: List<Request>) {
    val jobs = ArrayList<Job>()
    for (r in requests) {
      val renderer = renderers.mapNotNull { it.get() }.lastOrNull { isDescendant(it.scriptHost, r.view) }
      if (renderer == null) {
        r.done(null)
        continue
      }
      val view = r.view
      val density = view.resources.displayMetrics.density
      val at = IntArray(2)
      view.getLocationInWindow(at)
      val rect = Rect(at[0] - r.paddingPx, at[1] - r.paddingPx, at[0] + view.width + r.paddingPx, at[1] + view.height + r.paddingPx)
      val host = renderer.scriptHost
      val drawn = (0 until host.childCount).map { host.getChildAt(it) }.filter { it.visibility == View.VISIBLE }
      val pieces = renderer.scriptPieces().sortedBy { it.first }
      // Per box: id, text, phase, opacity and its view; at rest, the whole text.
      // A box's glyphs (each character's typographic box where it is drawn now), from the same
      // origin as its frame: `in`'s px, its location in the window less the capture rect's corner.
      fun glyphs(list: List<Pair<String, android.graphics.RectF>>, inView: View): JSONArray {
        val loc = IntArray(2)
        inView.getLocationInWindow(loc)
        val out = JSONArray()
        for ((g, r) in list) {
          out.put(JSONObject().put("text", g)
            .put("x", (loc[0] + r.left - rect.left) / density.toDouble()).put("y", (loc[1] + r.top - rect.top) / density.toDouble())
            .put("w", r.width() / density.toDouble()).put("h", r.height() / density.toDouble()))
        }
        return out
      }
      val boxes: List<Pair<JSONObject, View>> = if (pieces.isEmpty()) drawn.map { v ->
        val box = JSONObject().put("id", "text").put("text", renderer.scriptText).put("phase", 1).put("opacity", 1.0)
        // TextView keeps a set Spannable as a SpannedString: the same spans, wrapped again.
        val spanned = (v as? TorphParagraph)?.text?.let { it as? android.text.Spannable ?: android.text.SpannableString(it) }
        if (v is TorphParagraph && spanned != null && v.layout != null)
          box.put("glyphs", glyphs(graphemeBoxes(TorphSource(spanned, v, v.width, v.height), 0, spanned.length), v))
        box to v
      } else pieces.map { (id, text, v) ->
        val phase = renderer.scriptPhases[id]
        val box = JSONObject().put("id", id).put("text", text).put("phase", phase?.first ?: -1)
          .put("opacity", (phase?.second ?: 1f).toDouble())
        renderer.scriptGlyphs(id)?.let { box.put("glyphs", glyphs(it, host)) }
        box to v
      }
      val result = JSONObject()
        .put("scale", density.toDouble())
        .put("root", JSONObject().put("x", at[0] / density.toDouble()).put("y", at[1] / density.toDouble())
          .put("w", view.width / density.toDouble()).put("h", view.height / density.toDouble()))
        .put("padding", r.paddingPx / density.toDouble())
      jobs += Job(r, renderer, rect, drawn, boxes, result, JSONArray())
    }
    if (jobs.isEmpty()) return
    val window = jobs[0].request.window
    val union = Rect(jobs[0].rect)
    for (j in jobs) union.union(j.rect)
    fun frameOf(j: Job, v: View): JSONObject {
      val density = v.resources.displayMetrics.density
      val loc = IntArray(2)
      v.getLocationInWindow(loc)
      return JSONObject().put("x", (loc[0] - j.rect.left) / density.toDouble()).put("y", (loc[1] - j.rect.top) / density.toDouble())
        .put("w", v.width * v.scaleX / density.toDouble()).put("h", v.height * v.scaleY / density.toDouble())
    }
    fun fail() {
      for (j in jobs) j.drawn.forEach { it.visibility = View.VISIBLE }
      jobs.forEach { it.request.done(null) }
    }
    copyRaw(window, union) { composite ->
      if (composite == null) return@copyRaw fail()
      for (j in jobs) j.result.put("png", crop(composite, union, j.rect))
      val rounds = jobs.maxOf { it.boxes.size }
      // Round i: box i of every view, every other drawing view hidden, for two frames.
      fun next(i: Int) {
        if (i == rounds) {
          for (j in jobs) {
            j.drawn.forEach { it.visibility = View.VISIBLE }
            j.result.put("boxes", j.list)
            j.request.done(j.result.toString())
          }
          return
        }
        for (j in jobs) {
          val keep = j.boxes.getOrNull(i)?.second
          j.drawn.forEach { it.visibility = if (it === keep) View.VISIBLE else View.INVISIBLE }
        }
        afterFrames(2) {
          copyRaw(window, union) { shot ->
            if (shot == null) return@copyRaw fail()
            for (j in jobs) {
              val (json, keep) = j.boxes.getOrNull(i) ?: continue
              j.list.put(json.put("frame", frameOf(j, keep)).put("png", crop(shot, union, j.rect)))
            }
            next(i + 1)
          }
        }
      }
      next(0)
    }
  }
}
