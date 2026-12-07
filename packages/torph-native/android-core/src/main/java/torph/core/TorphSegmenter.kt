package torph.core

import org.json.JSONArray
import org.json.JSONObject
import java.text.DecimalFormatSymbols
import java.util.Locale

/**
 * The engine's own segmentation, as upstream exports it: segmentText, diffSegments and
 * segmentNumber, for the testbench's checks. One engine, so a fresh ID never repeats one already
 * handed out. Segments are JSON arrays of { id, string, kind? }; IDs hold NULs, which JSON escapes.
 */
class TorphSegmenter {
  private var ptr = nativeCreate()

  fun close() {
    if (ptr != 0L) nativeDestroy(ptr)
    ptr = 0
  }

  @Suppress("deprecation")
  protected fun finalize() = close()

  fun segmentText(value: String, locale: String): String =
    segmentsJson(call(0, value, emptyArray(), -1, locale, null)).toString()

  /** Returns { segments, splits: [[id, segments], …] }. */
  fun diffSegments(previous: String, value: String, locale: String): String {
    val flat = call(1, value, flatten(previous), -1, locale, null)
    var at = 0
    val segments = JSONArray()
    at = readSegments(flat, at, segments)
    val splits = JSONArray()
    repeat(flat[at++].toInt()) {
      val id = flat[at++]
      val list = JSONArray()
      at = readSegments(flat, at, list)
      splits.put(JSONArray().put(id).put(list))
    }
    return JSONObject().put("segments", segments).put("splits", splits).toString()
  }

  /** `cursor` null: place matching. */
  fun segmentNumber(value: String, previous: String, cursor: Int?, decimal: String): String =
    segmentsJson(call(2, value, flatten(previous), cursor ?: -1, "en", decimal)).toString()

  private fun call(op: Int, value: String, previous: Array<String>, cursor: Int, locale: String, decimal: String?): Array<String> {
    check(ptr != 0L) { "TorphSegmenter closed" }
    val tag = locale.ifEmpty { "en" }
    val symbols = DecimalFormatSymbols.getInstance(Locale.forLanguageTag(tag))
    return nativeCall(ptr, op, value, previous, cursor, decimal ?: symbols.decimalSeparator.toString(),
      symbols.groupingSeparator.toString(), tag)
  }

  private fun flatten(json: String): Array<String> {
    if (json.isEmpty()) return emptyArray()
    val list = JSONArray(json)
    return Array(list.length() * 3) { i ->
      val s = list.getJSONObject(i / 3)
      when (i % 3) {
        0 -> s.getString("id")
        1 -> s.getString("string")
        else -> s.optString("kind", "")
      }
    }
  }

  private fun segmentsJson(flat: Array<String>): JSONArray = JSONArray().also { readSegments(flat, 0, it) }

  /** Reads a count and its segments from `at`; returns where they end. */
  private fun readSegments(flat: Array<String>, at: Int, into: JSONArray): Int {
    var i = at
    repeat(flat[i++].toInt()) {
      val s = JSONObject().put("id", flat[i]).put("string", flat[i + 1])
      if (flat[i + 2].isNotEmpty()) s.put("kind", flat[i + 2])
      into.put(s)
      i += 3
    }
    return i
  }

  private companion object {
    init {
      System.loadLibrary("torphcore")
    }

    @JvmStatic external fun nativeCreate(): Long
    @JvmStatic external fun nativeDestroy(ptr: Long)
    @JvmStatic external fun nativeCall(ptr: Long, op: Int, value: String, previous: Array<String>, cursor: Int,
      decimal: String, group: String, locale: String): Array<String>
  }
}
