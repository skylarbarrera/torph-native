import SwiftUI

@main
struct TorphExampleApp: App {
  @State private var settings = Settings()

  var body: some Scene {
    WindowGroup {
      CaseList()
        .environment(settings)
        .preferredColorScheme(.light)
    }
  }
}
