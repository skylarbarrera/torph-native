package dev.torph.example

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import torph.compose.TextMorph
import torph.core.TextMorphOptions
import torph.core.TorphPlugin
import torph.core.TorphTextAlign
import torph.core.TorphTextStyle

/** Upstream torph's test cases, morphing in Compose with no React Native: a list, and a case to step through. */
class MainActivity : ComponentActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()
    val cases = CaseData.load(this)
    setContent {
      var open by remember { mutableStateOf<MorphCase?>(null) }
      var plugin by remember { mutableStateOf("classic") }
      var speed by remember { mutableDoubleStateOf(1.0) }
      val controls = @Composable { Controls(plugin, speed, { plugin = it }, { speed = it }) }

      Box(Modifier.fillMaxSize().background(Theme.background).safeDrawingPadding()) {
        when (val morphCase = open) {
          null -> CaseList(cases, controls) { open = it }
          else -> {
            BackHandler { open = null }
            CaseDetail(morphCase, plugin, speed, controls) { open = null }
          }
        }
      }
    }
  }
}

@Composable
private fun CaseList(cases: CaseData, controls: @Composable () -> Unit, onOpen: (MorphCase) -> Unit) {
  LazyColumn(Modifier.fillMaxSize()) {
    item {
      BasicText("torph", Modifier.padding(20.dp, 16.dp, 20.dp, 16.dp), style = Theme.text(28, FontWeight.SemiBold))
      controls()
      Spacer(Modifier.height(12.dp))
    }
    for ((title, list) in listOf("Text" to cases.text, "Numbers" to cases.numbers)) {
      item {
        Row(Modifier.fillMaxWidth().padding(20.dp, 16.dp, 20.dp, 6.dp)) {
          BasicText(title, Modifier.weight(1f), style = Theme.text(12, FontWeight.SemiBold, Theme.tertiary))
          BasicText("${list.size}", style = Theme.text(12, FontWeight.SemiBold, Theme.tertiary))
        }
      }
      items(list, key = { title + it.label }) { morphCase ->
        Column(
          Modifier.fillMaxWidth().clickable { onOpen(morphCase) }.padding(horizontal = 20.dp, vertical = 10.dp),
          verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
          BasicText(morphCase.label, style = Theme.text(15, FontWeight.Medium))
          BasicText(
            morphCase.values.joinToString("  →  "),
            style = Theme.text(13, color = Theme.tertiary),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
          )
        }
        Box(Modifier.fillMaxWidth().padding(start = 20.dp).height(1.dp).background(Theme.line))
      }
    }
  }
}

@Composable
private fun CaseDetail(
  morphCase: MorphCase,
  plugin: String,
  speed: Double,
  controls: @Composable () -> Unit,
  onBack: () -> Unit,
) {
  var index by remember(morphCase) { mutableIntStateOf(0) }
  val context = LocalContext.current
  val style = remember(morphCase) {
    TorphTextStyle(
      typeface = context.resources.getFont(R.font.inter_medium),
      fontSize = 32f,
      color = android.graphics.Color.rgb(18, 18, 18),
      textAlign = morphCase.align,
    )
  }

  Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(20.dp)) {
    Row(Modifier.fillMaxWidth().padding(20.dp, 12.dp, 20.dp, 0.dp), verticalAlignment = Alignment.CenterVertically) {
      BasicText("Back", Modifier.clickable(onClick = onBack), style = Theme.text(15, FontWeight.Medium, Theme.secondary))
    }
    Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      BasicText(morphCase.label, style = Theme.text(22, FontWeight.SemiBold))
      BasicText(morphCase.description, style = Theme.text(15, color = Theme.secondary))
    }

    // Tap the stage to step to the next value.
    Box(
      Modifier
        .padding(horizontal = 20.dp)
        .fillMaxWidth()
        .heightIn(min = 180.dp)
        .clip(RoundedCornerShape(12.dp))
        .background(Theme.surface)
        .clickable { index = (index + 1) % morphCase.values.size }
        .padding(horizontal = 24.dp),
      contentAlignment = when (morphCase.align) {
        TorphTextAlign.RIGHT -> Alignment.CenterEnd
        TorphTextAlign.LEFT -> Alignment.CenterStart
        else -> Alignment.Center
      },
    ) {
      TextMorph(
        morphCase.values[index],
        style = style,
        options = TextMorphOptions(duration = 400 / speed, locale = morphCase.locale ?: ""),
        plugins = listOf(TorphPlugin(plugin)),
      )
    }

    Column(Modifier.padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      morphCase.values.forEachIndexed { i, value ->
        val on = i == index
        BasicText(
          value,
          Modifier.fillMaxWidth().clickable { index = i }.padding(vertical = 2.dp),
          style = Theme.text(14, if (on) FontWeight.Medium else FontWeight.Normal, if (on) Theme.primary else Theme.tertiary),
        )
      }
    }

    controls()
    Spacer(Modifier.height(12.dp))
  }
}
