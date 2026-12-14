// swift-tools-version: 6.2

// torph-native for UIKit and SwiftUI apps: add this repository by its git URL and link `TorphCore`.
//
// The sources live in packages/torph-native, beside the React Native binding. That directory has its own
// manifest, which React Native's Swift Package autolinking reads from node_modules; it builds these same
// targets plus the binding. Swift Package Manager only finds a manifest at a repository's root, hence this
// one. The block between `torph-core:begin` and `torph-core:end` is identical in both files.

import PackageDescription

let package = Package(
  name: "TorphNative",
  platforms: [.iOS(.v16), .tvOS(.v16), .visionOS(.v1)],
  products: [torphCoreProduct()],
  targets: torphCoreTargets(root: "packages/torph-native/"),
  cxxLanguageStandard: .cxx20
)

// torph-core:begin
// The UIKit / SwiftUI core, the same in ./Package.swift and packages/torph-native/Package.swift except for
// `root`, the path from the manifest to packages/torph-native. Change both together.
func torphCoreTargets(root: String) -> [Target] {
  [
    // The shared engine (matching, motion, container size): plain C++20, no React Native or OS dependency.
    // Each source turns floating-point contraction off itself (#pragma clang fp contract(off)), so the
    // bezier search decides as JavaScript does without a compiler flag.
    .target(
      name: "TorphEngine",
      path: root + "cpp/engine",
      exclude: ["tests", "CMakeLists.txt", "README.md", "UPSTREAM-LICENSE"],
      sources: ["Container.cpp", "Engine.cpp", "Marks.cpp", "Motion.cpp", "Presets.cpp", "Session.cpp", "Tween.cpp"],
      publicHeadersPath: ".",
      cxxSettings: [.define("NDEBUG", .when(configuration: .release))]
    ),
    // TextKit layout and the engine's Objective-C face (UIKit, no React Native)...
    .target(
      name: "TorphCoreKit",
      dependencies: ["TorphEngine"],
      path: root + "apple-core",
      publicHeadersPath: "include",
      cxxSettings: [.define("NDEBUG", .when(configuration: .release))]
    ),
    // ...and the view itself: TextMorphView and TextMorph, for UIKit and SwiftUI apps and under the
    // React Native binding.
    .target(
      name: "TorphCore",
      dependencies: ["TorphCoreKit"],
      path: root + "apple",
      swiftSettings: [.swiftLanguageMode(.v6)]
    ),
  ]
}

// A UIKit / SwiftUI app links this one.
func torphCoreProduct() -> Product {
  .library(name: "TorphCore", targets: ["TorphCore", "TorphCoreKit", "TorphEngine"])
}
// torph-core:end
