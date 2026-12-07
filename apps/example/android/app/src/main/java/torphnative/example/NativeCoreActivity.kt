package torphnative.example

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.util.Log
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.ViewTreeObserver
import android.widget.LinearLayout
import androidx.core.content.res.ResourcesCompat
import torph.core.TorphMorphOptions
import torph.core.TorphTextStyle
import torph.core.TorphTextView

/**
 * The core view with no React Native: a plain Activity, the view sized by its own measure.
 * `adb shell am start -n torphnative.example/.NativeCoreActivity`; logcat tag TorphCore has its
 * size every frame and each morph's callbacks.
 */
class NativeCoreActivity : Activity() {
  private val values = listOf("$1,234.56", "$12,345.67", "Copy", "Copied")
  private var index = 0

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val morph = TorphTextView(this).apply {
      style = TorphTextStyle(typeface = ResourcesCompat.getFont(this@NativeCoreActivity, R.font.snpro_semibold), fontSize = 36f, color = Color.BLACK)
      options = TorphMorphOptions(preset = "classic")
      setBackgroundColor(Color.argb(40, 255, 0, 0))
      onAnimationStart = { Log.i("TorphCore", "start") }
      onAnimationComplete = { Log.i("TorphCore", "complete ${width}x$height") }
      setText(values[0])
    }
    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER
      setBackgroundColor(Color.WHITE)
      addView(morph, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT))
    }
    setContentView(root)
    var last = -1
    morph.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
      override fun onPreDraw(): Boolean {
        if (morph.width != last) Log.i("TorphCore", "size ${morph.width}x${morph.height}")
        last = morph.width
        return true
      }
    })
    root.postDelayed(object : Runnable {
      override fun run() {
        index = (index + 1) % values.size
        Log.i("TorphCore", "set ${values[index]}")
        morph.setText(values[index])
        if (index != 0) root.postDelayed(this, 1500)
      }
    }, 1500)
  }
}
