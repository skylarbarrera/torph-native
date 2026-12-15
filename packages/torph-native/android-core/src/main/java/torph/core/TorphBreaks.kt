package torph.core

import android.icu.text.BreakIterator
import android.icu.util.ULocale

/**
 * Word and grapheme boundaries for the native engine (libtorphcore calls [boundaries] through JNI):
 * android.icu's BreakIterator, the ICU that upstream's Intl.Segmenter is built on. API 24+, where the
 * NDK's own ICU needs API 31.
 */
internal object TorphBreaks {
  private val iterators = HashMap<String, BreakIterator>()

  /** The end of each piece of `text`, in UTF-16 units: words (whitespace runs included) or graphemes. */
  @JvmStatic
  fun boundaries(text: String, byWord: Boolean, locale: String): IntArray = synchronized(iterators) {
    val key = (if (byWord) "w|" else "g|") + locale
    val it = iterators.getOrPut(key) {
      val l = ULocale.forLanguageTag(locale.ifEmpty { "en" })
      if (byWord) BreakIterator.getWordInstance(l) else BreakIterator.getCharacterInstance(l)
    }
    it.setText(text)
    val ends = ArrayList<Int>()
    it.first()
    var end = it.next()
    while (end != BreakIterator.DONE) {
      ends.add(end)
      end = it.next()
    }
    it.setText("") // don't keep the text alive
    ends.toIntArray()
  }
}
