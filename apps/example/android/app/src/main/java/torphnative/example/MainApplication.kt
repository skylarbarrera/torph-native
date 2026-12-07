package torphnative.example

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.common.assets.ReactFontManager
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
        },
    )
  }

  override fun onCreate() {
    super.onCreate()
    // As expo-font's plugin does in a host app: XML font families registered by name.
    ReactFontManager.getInstance().addCustomFont(this, "Inter", R.font.inter)
    // LOCAL ONLY: a face from apps/example/local/ (gitignored), registered when present.
    resources.getIdentifier("ftregolaneue", "font", packageName).takeIf { it != 0 }
      ?.let { ReactFontManager.getInstance().addCustomFont(this, "FTRegolaNeue", it) }
    // The torph.dev site's faces: SN Pro for demos, Inter for chrome.
    ReactFontManager.getInstance().addCustomFont(this, "SN Pro", R.font.snpro)
    loadReactNative(this)
  }
}
