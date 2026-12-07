package dev.torph.example

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import torph.core.TorphTextAlign

/** One of upstream torph's test cases: a label, what to look for, and the values it steps through. */
data class MorphCase(
  val label: String,
  val description: String,
  val values: List<String>,
  val align: TorphTextAlign?,
  val locale: String?,
)

/** data/cases.json, generated from the repo's cases/ by scripts/cases.ts. */
class CaseData(val text: List<MorphCase>, val numbers: List<MorphCase>) {
  companion object {
    fun load(context: Context): CaseData {
      val json = JSONObject(context.assets.open("cases.json").bufferedReader().use { it.readText() })
      return CaseData(parse(json.getJSONArray("text")), parse(json.getJSONArray("numbers")))
    }

    private fun parse(array: JSONArray) = List(array.length()) { i ->
      val c = array.getJSONObject(i)
      val values = c.getJSONArray("values")
      MorphCase(
        label = c.getString("label"),
        description = c.getString("description"),
        values = List(values.length()) { values.getString(it) },
        align = when (c.optString("align")) {
          "right" -> TorphTextAlign.RIGHT
          "center" -> TorphTextAlign.CENTER
          "left" -> TorphTextAlign.LEFT
          else -> null
        },
        locale = c.optString("locale").ifEmpty { null },
      )
    }
  }
}

/** The plugins and speeds every case can play with. */
object Choices {
  val plugins = listOf("classic", "blur", "slot", "wave", "mask", "odometer", "inflate", "ripple", "roll", "scramble",
    "stamp", "typewriter")
  val speeds = listOf(0.25, 0.5, 1.0, 2.0)

  fun speedLabel(speed: Double) = if (speed % 1.0 == 0.0) "${speed.toInt()}x" else "${speed}x"
}
