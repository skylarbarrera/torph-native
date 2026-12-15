require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

# The React Native binding, a Nitro view, with the core it draws through: one pod, one module (TorphNative).
# The engine (cpp/engine), the core's TextKit layout (apple-core) and view (apple), React Native's text
# styling and size clock (apple-react-kit), the Nitro objects (apple-react), the measuring shadow node
# (cpp/Torph*, installed by apple-fabric) and nitrogen's generated specs.
#
# UIKit and SwiftUI apps don't use this file: they add the repository by git URL and get the root Package.swift.
Pod::Spec.new do |s|
  s.name = "TorphNative"
  s.version = package["version"]
  s.summary = package["description"]
  s.homepage = package["homepage"]
  s.license = package["license"]
  s.authors = package["author"]
  s.source = { :git => package["repository"]["url"].delete_prefix("git+"), :tag => "v#{s.version}" }
  s.platforms = { :ios => "16.0" }
  s.swift_version = "6.0"

  s.source_files = [
    "cpp/engine/*.{hpp,cpp}",
    "cpp/*.{hpp,cpp}",
    "apple-core/**/*.{h,mm}",
    "apple/**/*.swift",
    "apple-react-kit/**/*.{h,mm}",
    "apple-react/**/*.swift",
    "apple-fabric/**/*.{h,mm}",
  ]
  # Swift reaches the core's and React Native's Objective-C through the module's umbrella header; the
  # engine and the shadow node stay private (C++, React Native's renderer).
  s.public_header_files = [
    "apple-core/include/*.h",
    "apple-react-kit/include/*.h",
  ]

  # Every C and C++ file as Objective-C++ (as react-native-mmkv does): nitrogen's C++ bridge includes the
  # module's Swift header, which declares the core's public Swift API, and that uses UIKit types
  # (TorphTextStyle.textAlign is an NSTextAlignment).
  s.compiler_flags = "-x objective-c++"

  s.pod_target_xcconfig = {
    "HEADER_SEARCH_PATHS" => [
      "\"$(PODS_TARGET_SRCROOT)/cpp/engine\"",
      "\"$(PODS_TARGET_SRCROOT)/cpp\"",
      "\"$(PODS_TARGET_SRCROOT)/apple-core/include\"",
      "\"$(PODS_TARGET_SRCROOT)/apple-react-kit/include\"",
      "\"$(PODS_TARGET_SRCROOT)/nitrogen/generated/shared/c++/views\"",
    ].join(" "),
  }

  # nitrogen's specs and Swift bridge (nitrogen/generated/ios), and NitroModules.
  load "nitrogen/generated/ios/TorphNative+autolinking.rb"
  add_nitrogen_files(s)

  s.dependency "React-jsi"
  s.dependency "React-callinvoker"
  install_modules_dependencies(s)
end
