// swift-tools-version: 6.2

// The React Native binding. React Native's Swift Package autolinking reads this manifest from
// node_modules/react-native-torph (see `react-native spm`); it builds the UIKit / SwiftUI core and the binding.
//
// A UIKit or SwiftUI app doesn't use this file: it adds the repository by git URL and gets the root
// Package.swift, which builds the same core targets (the `torph-core` block below) and nothing else.

import PackageDescription

let package = Package(
  name: "TorphNative",
  platforms: [.iOS(.v16), .macOS(.v13), .tvOS(.v16), .visionOS(.v1)],
  cxxLanguageStandard: .cxx20
)
package.targets += torphCoreTargets(root: "")

// React Native's side, Objective-C: <Text>'s own styling and the shadow node's size clock by tag.
// ReactNative and NitroModules are the packages React Native's autolinking places beside this one
// (addNitrogenTargets below adds them).
package.targets.append(
  .target(
    name: "TorphReactKit",
    dependencies: [
      .product(name: "ReactHeaders", package: "ReactNative"),
      .product(name: "ReactNativeHeaders", package: "ReactNative"),
      .product(name: "ReactNativeDependenciesHeaders", package: "ReactNative"),
    ],
    path: "apple-react-kit",
    publicHeadersPath: "include",
    cxxSettings: [
      .define("DEBUG", .when(configuration: .debug)),
      .define("NDEBUG", .when(configuration: .release)),
      .disableWarning("nullability-extension"),
    ]
  )
)

// Nitrogen generates the native targets below when you run npm run specs: the binding lives in apple-react.
// cpp/ is Android's (CMake); on Apple the shadow node builds in TorphFabric, after the Swift module it needs.
addNitrogenTargets(to: package, swiftSources: ["apple-react"], cxxSources: [], dependencies: ["TorphCore", "TorphReactKit"])

// The measuring shadow node and the category that installs it. Nitro v1 keeps string props as Swift Strings
// in C++, so this has to build after the Swift module, with the generated Swift header in reach.
package.targets.append(
  .target(
    name: "TorphFabric",
    dependencies: [
      "TorphNative",
      "TorphReactKit",
      "TorphEngine",
      "TorphNativeAppleCxx",
      "TorphNativeSwiftBridge",
      .product(name: "NitroModules", package: "NitroModules"),
      .product(name: "ReactHeaders", package: "ReactNative"),
      .product(name: "ReactNativeHeaders", package: "ReactNative"),
      .product(name: "ReactNativeDependenciesHeaders", package: "ReactNative"),
    ],
    path: ".",
    exclude: nitrogenExcludes(in: ".", keeping: ["cpp/TorphShadowNode.cpp", "cpp/TorphContainer.cpp", "apple-fabric/TorphComponentOverride.mm"]),
    sources: ["cpp/TorphShadowNode.cpp", "cpp/TorphContainer.cpp", "apple-fabric/TorphComponentOverride.mm"],
    publicHeadersPath: "apple-fabric",
    cxxSettings: [
      .define("DEBUG", .when(configuration: .debug)),
      .define("NDEBUG", .when(configuration: .release)),
      .disableWarning("nullability-extension"),
      .headerSearchPath("cpp"),
      .headerSearchPath("cpp/engine"),
      .headerSearchPath("nitrogen/generated/apple/c++/include"),
      .unsafeFlags(["-I${GENERATED_MODULEMAP_DIR}", "-fno-modules"]),
    ]
  )
)
package.products[0] = .library(name: "TorphNative", targets: ["TorphNativeCxx", "TorphNative", "TorphNativeSwiftBridge", "TorphReactKit", "TorphFabric", "TorphCore", "TorphCoreKit", "TorphEngine"])
package.products.append(torphCoreProduct())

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

// nitrogen:begin
//
// This section was generated by nitrogen. DO NOT MODIFY THIS SECTION.
// Running nitrogen replaces everything between "nitrogen:begin" and "nitrogen:end".
// https://github.com/margelo/nitro
// Copyright © Marc Rousavy @ Margelo
//

// swift-format-ignore
import Foundation

/// Adds the `TorphNative` library and its targets to `package`:
///
/// - `TorphNativeCxx`: The generated cross-platform C++ specs, and your C++ sources.
/// - `TorphNativeAppleCxx`: The generated C++ bridge declarations that Swift imports.
/// - `TorphNative`: Your Swift sources and the generated Swift specs.
/// - `TorphNativeSwiftBridge`: The generated C++ wrappers that call into Swift, and autolinking.
///
/// It also adds the packages these targets depend on: React Native's `ReactNative` package,
/// `NitroModules`, and the Nitro modules whose types the specs use.
/// React Native's autolinking references every library through `build/generated/autolinking/libs/<SwiftName>`,
/// and SwiftPM resolves the relative package paths against that location.
/// List every Nitro module this library depends on in `swiftpmConfig.dependencies` in package.json,
/// so React Native's autolinking links it too.
/// Packages without a C++ language standard use C++20.
///
/// - Parameters:
///   - package: The package to add the library and its targets to.
///   - swiftSources: Directories or files containing your Swift sources, relative to the package root.
///     Paths that don't exist are skipped.
///   - cxxSources: Directories or files containing your C++ sources, relative to the package root.
///     Paths that don't exist are skipped. Their directories are also added to the header search paths.
///   - dependencies: Additional dependencies of all targets.
///   - swiftSettings: Additional Swift settings of the `TorphNative` Swift target.
///   - cxxSettings: Additional C++ settings of the `TorphNativeCxx` and `TorphNativeSwiftBridge` targets.
// swift-format-ignore
func addNitrogenTargets(
    to package: Package,
    swiftSources: [String] = ["apple"],
    cxxSources: [String] = ["cpp"],
    dependencies: [Target.Dependency] = [],
    swiftSettings: [SwiftSetting] = [],
    cxxSettings: [CXXSetting] = []
) {
    package.dependencies += [
        .package(name: "ReactNative", path: "../../../../xcframeworks"),
        .package(name: "NitroModules", path: "../NitroModules"),
    ]
    let nitroModuleDependencies: [Target.Dependency] = [
        .product(name: "NitroModules", package: "NitroModules"),
    ] + dependencies

    let packageDirectory = URL(fileURLWithPath: Context.packageDirectory)
    func exists(_ path: String) -> Bool {
        return FileManager.default.fileExists(atPath: packageDirectory.appendingPathComponent(path).path)
    }
    let userSwiftSources = swiftSources.filter(exists)
    let userCxxSources = cxxSources.filter(exists)
    func userHeaderSearchPaths(relativeTo targetPath: String) -> [CXXSetting] {
        let targetComponents = packageDirectory.appendingPathComponent(targetPath).standardizedFileURL.pathComponents
        return userCxxSources.map { source in
            let sourceURL = packageDirectory.appendingPathComponent(source)
            var isDirectory: ObjCBool = false
            FileManager.default.fileExists(atPath: sourceURL.path, isDirectory: &isDirectory)
            let directory = isDirectory.boolValue ? sourceURL : sourceURL.deletingLastPathComponent()
            let headerComponents = directory.standardizedFileURL.pathComponents
            let commonCount = zip(targetComponents, headerComponents).prefix { $0.0 == $0.1 }.count
            let relativeComponents = Array(repeating: "..", count: targetComponents.count - commonCount)
                + headerComponents.dropFirst(commonCount)
            return .headerSearchPath(relativeComponents.isEmpty ? "." : relativeComponents.joined(separator: "/"))
        }
    }

    // React Native's prebuilt React.framework is either Debug or Release, keep the C++ ABI in sync.
    let releaseSettings: [CXXSetting] = [
        .define("DEBUG", .when(configuration: .debug)),
        .define("NDEBUG", .when(configuration: .release)),
    ]
    let commonCxxSettings: [CXXSetting] = releaseSettings + [
        .disableWarning("nullability-extension"),
    ]
    let reactNativeDependencies: [Target.Dependency] = [
        .product(name: "ReactNativeHeaders", package: "ReactNative"),
        .product(name: "ReactNativeDependenciesHeaders", package: "ReactNative"),
    ]

    let cxxSourcesInTarget = ["nitrogen/generated/shared/c++"] + userCxxSources
    let cxxTarget: Target = .target(
        name: "TorphNativeCxx",
        dependencies: nitroModuleDependencies + reactNativeDependencies,
        path: ".",
        exclude: nitrogenExcludes(in: ".", keeping: cxxSourcesInTarget)
            + ["nitrogen/generated/shared/c++/include"],
        sources: cxxSourcesInTarget,
        publicHeadersPath: "nitrogen/generated/shared/c++/include",
        cxxSettings: commonCxxSettings + userHeaderSearchPaths(relativeTo: ".") + cxxSettings
    )

    let appleCxxTarget: Target = .target(
        name: "TorphNativeAppleCxx",
        dependencies: ["TorphNativeCxx"] + nitroModuleDependencies,
        path: "nitrogen/generated/apple/TorphNativeAppleCxx",
        cxxSettings: commonCxxSettings + userHeaderSearchPaths(relativeTo: "nitrogen/generated/apple/TorphNativeAppleCxx")
    )

    let swiftSourcesInTarget = userSwiftSources + [
        "nitrogen/generated/apple/swift",
    ]
    let swiftDependencies: [Target.Dependency] = ["TorphNativeAppleCxx"] + nitroModuleDependencies
    let generatedSwiftSettings: [SwiftSetting] = [
        .swiftLanguageMode(.v6),
        .enableUpcomingFeature("InternalImportsByDefault"),
        .interoperabilityMode(.Cxx),
        .unsafeFlags(["-Xfrontend", "-clang-header-expose-decls=has-expose-attr-or-stdlib"]),
        // Swift leaves declarations that use another module's Swift types, like AnyJSON,
        // out of the generated header unless that module's header is exposed to it.
        .unsafeFlags([
            "-Xfrontend", "-clang-header-expose-module", "-Xfrontend", "NitroModules=NitroModules-Swift.h",
        ]),
    ]
    let swiftTarget: Target = .target(
        name: "TorphNative",
        dependencies: swiftDependencies,
        path: ".",
        exclude: nitrogenExcludes(in: ".", keeping: swiftSourcesInTarget),
        sources: swiftSourcesInTarget,
        cxxSettings: releaseSettings,
        swiftSettings: generatedSwiftSettings + swiftSettings
    )

    let swiftBridgeSources = [
        "c++",
        "TorphNative-Swift-Cxx-Bridge.cpp",
        "TorphNativeAutolinking.cpp",
        "TorphNativeAutolinking.mm",
    ].filter { exists("nitrogen/generated/apple/" + $0) }
    let swiftBridgeSettings: [CXXSetting] = [
        // Include Swift's generated header textually after the C++ declarations it uses.
        // Swift Build and Xcode provide the generated header directory.
        .unsafeFlags(["-I${GENERATED_MODULEMAP_DIR}", "-fno-modules"]),
    ]
    let swiftBridgeTarget: Target = .target(
        name: "TorphNativeSwiftBridge",
        dependencies: [
            "TorphNative",
            "TorphNativeAppleCxx",
        ] + nitroModuleDependencies + reactNativeDependencies,
        path: "nitrogen/generated/apple",
        exclude: nitrogenExcludes(in: "nitrogen/generated/apple", keeping: swiftBridgeSources)
            + ["c++/include"],
        sources: swiftBridgeSources,
        publicHeadersPath: "c++/include",
        cxxSettings: commonCxxSettings + userHeaderSearchPaths(relativeTo: "nitrogen/generated/apple") + swiftBridgeSettings + cxxSettings
    )

    package.products.append(
        .library(name: "TorphNative", targets: ["TorphNativeCxx", "TorphNative", "TorphNativeSwiftBridge"])
    )
    package.targets += [cxxTarget, appleCxxTarget, swiftTarget, swiftBridgeTarget]
    if package.cxxLanguageStandard == nil {
        package.cxxLanguageStandard = .cxx20
    }
}

/// Returns the files and directories in `path` that are neither `sources` nor contain them.
/// Excluding them stops SwiftPM from scanning unrelated files, like `node_modules`.
// swift-format-ignore
func nitrogenExcludes(in path: String, keeping sources: [String]) -> [String] {
    var parents: Set<String> = [""]
    for source in sources {
        var components = source.split(separator: "/").dropLast()
        while !components.isEmpty {
            parents.insert(components.joined(separator: "/"))
            components = components.dropLast()
        }
    }

    let targetURL = URL(fileURLWithPath: Context.packageDirectory).appendingPathComponent(path)
    var excludes: [String] = []
    for parent in parents.sorted() {
        let parentURL = targetURL.appendingPathComponent(parent)
        let entries = (try? FileManager.default.contentsOfDirectory(atPath: parentURL.path)) ?? []
        for entry in entries.sorted() where !entry.hasPrefix(".") {
            let entryPath = parent.isEmpty ? entry : "\(parent)/\(entry)"
            if !sources.contains(entryPath) && !parents.contains(entryPath) {
                excludes.append(entryPath)
            }
        }
    }
    return excludes
}
// nitrogen:end
