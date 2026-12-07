package dev.torph.example

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** torph.dev's testbench, in light: Inter, quiet greys, hairlines. */
object Theme {
  val background = Color.White
  val surface = Color(0xFFF7F7F7)
  val line = Color(0xFFE8E8E8)
  val primary = Color(0xFF121212)
  val secondary = Color(0xFF6B6B6B)
  val tertiary = Color(0xFFA3A3A3)

  val inter = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_semibold, FontWeight.SemiBold),
  )

  fun text(size: Int, weight: FontWeight = FontWeight.Normal, color: Color = primary) =
    TextStyle(fontFamily = inter, fontSize = size.sp, fontWeight = weight, color = color)
}

/** A row of choices, the selected one filled. */
@Composable
fun <T> Chips(values: List<T>, selected: T, label: (T) -> String, onSelect: (T) -> Unit) {
  Row(
    Modifier.horizontalScroll(rememberScrollState()).padding(PaddingValues(horizontal = 20.dp)),
    horizontalArrangement = Arrangement.spacedBy(6.dp),
  ) {
    for (value in values) {
      val on = value == selected
      BasicText(
        label(value),
        Modifier
          .clip(RoundedCornerShape(6.dp))
          .background(if (on) Theme.primary else Theme.surface)
          .clickable { onSelect(value) }
          .padding(horizontal = 10.dp, vertical = 6.dp),
        style = Theme.text(13, FontWeight.Medium, if (on) Color.White else Theme.secondary),
      )
    }
  }
}

/** The plugin and speed pickers, shared by both screens. */
@Composable
fun Controls(plugin: String, speed: Double, onPlugin: (String) -> Unit, onSpeed: (Double) -> Unit) {
  Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
    Chips(Choices.plugins, plugin, { it }, onPlugin)
    Chips(Choices.speeds, speed, Choices::speedLabel, onSpeed)
  }
}
