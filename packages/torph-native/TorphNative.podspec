require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

# Not a CocoaPods build. On iOS this library builds with Swift Package Manager, through Package.swift,
# as Nitro V1 (react-native-nitro-modules 1.x) does: an app runs `npx react-native spm` (see README.md).
# React Native CLI 20 finds a library's iOS side only through a podspec, so this one exists for that
# discovery: it names the package and its platforms and builds no sources.
Pod::Spec.new do |s|
  s.name = "TorphNative"
  s.version = package["version"]
  s.summary = package["description"]
  s.homepage = package["homepage"]
  s.license = package["license"]
  s.authors = package["author"]
  s.source = { :git => package["repository"]["url"].delete_prefix("git+"), :tag => "v#{s.version}" }
  s.ios.deployment_target = "16.0"
  s.osx.deployment_target = "13.0"
  s.tvos.deployment_target = "16.0"
  s.visionos.deployment_target = "1.0"
end
