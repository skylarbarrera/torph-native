import SwiftUI

@main
struct TorphExampleApp: App {
  @State private var settings = Settings()

  var body: some Scene {
    WindowGroup {
      // `-torphSurfaces YES`: the plugin API checked on UIKit and SwiftUI (tools/motion-compare/surfaces.ts).
      if UserDefaults.standard.bool(forKey: "torphSurfaces") {
        SurfacesProbeView().ignoresSafeArea()
      } else {
        CaseList()
          .environment(settings)
          .preferredColorScheme(.light)
      }
    }
  }
}
