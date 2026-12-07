package torphnative.example

import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import torph.compose.TorphText
import torph.core.TorphMorphOptions
import torph.core.TorphTextStyle

/**
 * TorphText in Compose, no React Native: a Row whose marker rides the text's eased width.
 * `adb shell am start -n torphnative.example/.ComposeCoreActivity`; logcat tag TorphCompose.
 */
class ComposeCoreActivity : ComponentActivity() {
  private val values = listOf("Copy", "Copied to clipboard", "Saved", "Processing Transaction")

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    setContent {
      var index by remember { mutableIntStateOf(0) }
      LaunchedEffect(Unit) {
        while (true) {
          delay(1500)
          index = (index + 1) % values.size
          Log.i("TorphCompose", "set ${values[index]}")
        }
      }
      Box(Modifier.fillMaxSize().background(Color.White), contentAlignment = Alignment.Center) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          TorphText(
            values[index],
            modifier = Modifier.background(Color(0x1F0000FF)).onSizeChanged { Log.i("TorphCompose", "width ${it.width}") },
            style = TorphTextStyle(fontSize = 22f, color = android.graphics.Color.BLACK),
            options = TorphMorphOptions(preset = "blur"),
            onAnimationComplete = { Log.i("TorphCompose", "complete") },
          )
          Box(Modifier.size(4.dp, 24.dp).background(Color.Red))
        }
      }
    }
  }
}
