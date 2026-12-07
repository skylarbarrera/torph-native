import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import SwiftUI
import TorphCore
import UIKit
import os

class SceneDelegate: RCTDefaultReactNativeFactoryDelegate, UIWindowSceneDelegate {
  var window: UIWindow?
  var reactNativeFactory: RCTReactNativeFactory?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else {
      return
    }

    // `-torphSurfaces YES`: the plugin API checked on UIKit and SwiftUI (tools/motion-compare/surfaces.ts).
    if UserDefaults.standard.bool(forKey: "torphSurfaces") {
      window = UIWindow(windowScene: windowScene)
      window?.rootViewController = SurfacesProbe()
      window?.makeKeyAndVisible()
      return
    }

    // `-torphCore YES`: the core view with no React Native (TorphCore), in a plain UIKit screen.
    if UserDefaults.standard.bool(forKey: "torphCore") {
      window = UIWindow(windowScene: windowScene)
      window?.rootViewController = NativeCoreViewController()
      window?.makeKeyAndVisible()
      return
    }

    dependencyProvider = RCTAppDependencyProvider()
    reactNativeFactory = RCTReactNativeFactory(delegate: self)
    window = UIWindow(windowScene: windowScene)
    
    #if DEBUG
    let devMenuConfiguration = RCTDevMenuConfiguration(
      devMenuEnabled: true,
      shakeGestureEnabled: true,
      keyboardShortcutsEnabled: true
    )
    reactNativeFactory?.devMenuConfiguration = devMenuConfiguration
    #endif
    
    reactNativeFactory?.startReactNative(
      withModuleName: "TorphNativeExample",
      in: window,
      connectionOptions: connectionOptions
    )

   
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    RCTLinkingManager.scene(scene, openURLContexts: URLContexts)
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    RCTLinkingManager.scene(scene, continue: userActivity)
  }

  override func bundleURL() -> URL? {
    #if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
    #else
    Bundle.main.url(forResource: "main", withExtension: "jsbundle")
    #endif
  }
}

/// TorphTextView from UIKit alone: Auto Layout sizes it from its intrinsic size, which eases
/// from value to value. Logs its size every frame and each morph's callbacks (subsystem torph.core).
final class NativeCoreViewController: UIViewController {
  private let values = ["$1,234.56", "$12,345.67", "Copy", "Copied"]
  private var index = 0
  private let log = Logger(subsystem: "torph.core", category: "demo")
  private let morph = TorphTextView(frame: .zero)
  private var lastWidth: CGFloat = -1

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .white
    morph.style = TorphTextStyle(fontFamily: "SN Pro", fontSize: 36, fontWeight: 600, color: .black)
    morph.backgroundColor = UIColor.red.withAlphaComponent(0.15)
    morph.translatesAutoresizingMaskIntoConstraints = false
    let log = self.log
    morph.onAnimationStart = { log.info("TorphCore start") }
    morph.onAnimationComplete = { [weak self] in log.info("TorphCore complete \(self?.morph.bounds.size.debugDescription ?? "")") }
    view.addSubview(morph)
    NSLayoutConstraint.activate([
      morph.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      morph.centerYAnchor.constraint(equalTo: view.centerYAnchor),
    ])
    morph.setText(values[0])
    // The SwiftUI wrapper below it, on its own clock.
    let hosting = UIHostingController(rootView: SwiftUIDemo(log: log))
    hosting.view.backgroundColor = .clear
    hosting.view.translatesAutoresizingMaskIntoConstraints = false
    addChild(hosting)
    view.addSubview(hosting.view)
    NSLayoutConstraint.activate([
      hosting.view.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      hosting.view.topAnchor.constraint(equalTo: morph.bottomAnchor, constant: 80),
    ])
    hosting.didMove(toParent: self)
    Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { [weak self] timer in
      MainActor.assumeIsolated {
        guard let self else { return timer.invalidate() }
        self.index = (self.index + 1) % self.values.count
        self.log.info("TorphCore set \(self.values[self.index])")
        self.morph.setText(self.values[self.index])
        if self.index == 0 { timer.invalidate() }
      }
    }
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    if morph.bounds.width != lastWidth {
      lastWidth = morph.bounds.width
      log.info("TorphCore size \(self.morph.bounds.width)x\(self.morph.bounds.height)")
    }
  }
}

/// TorphText in SwiftUI: an HStack whose marker rides the text's eased width.
struct SwiftUIDemo: View {
  let log: Logger
  @State private var index = 0
  private let values = ["Copy", "Copied to clipboard", "Saved", "Processing Transaction"]

  var body: some View {
    HStack(spacing: 6) {
      TorphText(values[index], style: TorphTextStyle(fontFamily: "Inter", fontSize: 22, color: .black),
                options: TorphMorphOptions(preset: "blur"),
                onAnimationComplete: { log.info("TorphSwiftUI complete") })
        .background(Color.blue.opacity(0.12))
        .background(GeometryReader { g in
          Color.clear.onChange(of: g.size.width) { _, w in log.info("TorphSwiftUI width \(w)") }
        })
      Rectangle().fill(Color.red).frame(width: 4, height: 24)
    }
    .fixedSize()
    .task {
      while !Task.isCancelled {
        try? await Task.sleep(for: .milliseconds(1500))
        index = (index + 1) % values.count
        log.info("TorphSwiftUI set \(values[index])")
      }
    }
  }
}


// MARK: - Surfaces probe

/// One surface under test: the core view as a host app would use it.
@MainActor protocol ProbeHost: AnyObject {
  var name: String { get }
  var container: UIView { get }
  /// The core view that draws (its size is what layout gives it).
  var morph: TorphTextView? { get }
  var starts: Int { get }
  func set(text: String, plugins: [TorphPlugin], marks: [String: TorphMarkStyle], symbols: TorphNumberSymbols?)
}

/// UIKit: the view's own properties, sized by Auto Layout from its intrinsic size.
@MainActor final class UIKitHost: ProbeHost {
  let name = "uikit"
  let container = UIView()
  private let view = TorphTextView(frame: .zero)
  var morph: TorphTextView? { view }
  private(set) var starts = 0

  init(style: TorphTextStyle) {
    view.style = style
    view.onAnimationStart = { [weak self] in self?.starts += 1 }
    view.translatesAutoresizingMaskIntoConstraints = false
    container.addSubview(view)
    NSLayoutConstraint.activate([view.leadingAnchor.constraint(equalTo: container.leadingAnchor),
                                 view.topAnchor.constraint(equalTo: container.topAnchor)])
  }

  func set(text: String, plugins: [TorphPlugin], marks: [String: TorphMarkStyle], symbols: TorphNumberSymbols?) {
    view.plugins = plugins
    view.markStyles = marks
    view.numberSymbols = symbols
    if view.text != text { view.setText(text) }
  }
}

/// SwiftUI: TorphText with its modifiers, in a hosting controller.
@MainActor final class SwiftUIHost: ProbeHost {
  final class Model: ObservableObject {
    @Published var text = ""
    @Published var plugins: [TorphPlugin] = []
    @Published var marks: [String: TorphMarkStyle] = [:]
    @Published var symbols: TorphNumberSymbols?
    var starts = 0
  }
  struct Root: View {
    @ObservedObject var model: Model
    let style: TorphTextStyle
    var body: some View {
      var text = TorphText(model.text, style: style, onAnimationStart: { model.starts += 1 }).plugins(model.plugins)
      for (name, mark) in model.marks { text = text.markStyle(name, mark) }
      if let s = model.symbols { text = text.numberSymbols(s) }
      return HStack { text; Spacer(minLength: 0) }.frame(maxHeight: .infinity, alignment: .topLeading)
    }
  }
  let name = "swiftui"
  let model = Model()
  let controller: UIHostingController<Root>
  var container: UIView { controller.view }
  var morph: TorphTextView? { Self.find(controller.view) }
  var starts: Int { model.starts }

  init(style: TorphTextStyle) {
    controller = UIHostingController(rootView: Root(model: model, style: style))
    controller.view.backgroundColor = .clear
  }

  func set(text: String, plugins: [TorphPlugin], marks: [String: TorphMarkStyle], symbols: TorphNumberSymbols?) {
    model.plugins = plugins
    model.marks = marks
    model.symbols = symbols
    model.text = text
  }

  private static func find(_ v: UIView) -> TorphTextView? {
    if let t = v as? TorphTextView { return t }
    for s in v.subviews { if let t = find(s) { return t } }
    return nil
  }
}

/// Drives UIKit and SwiftUI through the same steps; writes Documents/surfaces/results.json.
@MainActor final class SurfacesProbe: UIViewController {
  /// The local-only face when the build copied it in (apps/example/local/), else Inter.
  nonisolated private static func face(_ size: CGFloat) -> UIFont {
    UIFont(name: "FTRegolaNeue-Bold", size: size) ?? UIFont(name: "Inter-SemiBold", size: size) ?? .systemFont(ofSize: size, weight: .semibold)
  }
  // The system styler takes a family name and a weight (React Native's takes the PostScript name).
  private let style = TorphTextStyle(fontFamily: SurfacesProbe.face(64).familyName, fontSize: 64,
                                     fontWeight: 700, color: .black, allowFontScaling: false)
  private var results: [String: Any] = [:]

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .white
    Task { await run() }
  }

  private func wait(_ ms: Int) async { try? await Task.sleep(for: .milliseconds(ms)) }

  /// The size a plain attributed string of the same runs takes, whole pixels (the reference).
  /// `small`: the UTF-16 range set at `cents` (the figure's point and fraction).
  private func reference(_ cents: CGFloat?, small range: NSRange = NSRange(location: 6, length: 3)) -> CGSize {
    let text = "$1,204.42"
    let whole = Self.face(64)
    let s = NSMutableAttributedString(string: text, attributes: [.font: whole])
    if let cents {
      s.addAttribute(.font, value: Self.face(cents), range: range)
    }
    let r = s.boundingRect(with: CGSize(width: 10_000, height: 10_000), options: [.usesLineFragmentOrigin], context: nil)
    let k = view.window?.screen.scale ?? 3
    return CGSize(width: (r.width * k).rounded(.up) / k, height: (r.height * k).rounded(.up) / k)
  }

  private func png(_ host: ProbeHost) -> Data {
    guard let m = host.morph, let window = view.window else { return Data() }
    let rect = m.convert(m.bounds, to: window).insetBy(dx: -8, dy: -8)
    let format = UIGraphicsImageRendererFormat()
    format.scale = window.screen.scale
    return UIGraphicsImageRenderer(size: rect.size, format: format).image { _ in
      window.drawHierarchy(in: CGRect(origin: CGPoint(x: -rect.minX, y: -rect.minY), size: window.bounds.size), afterScreenUpdates: true)
    }.pngData() ?? Data()
  }

  private func size(_ host: ProbeHost) -> CGSize { host.morph?.bounds.size ?? .zero }

  private func run() async {
    let hosts: [ProbeHost] = [UIKitHost(style: style), SwiftUIHost(style: style)]
    for host in hosts {
      if let h = host as? SwiftUIHost { addChild(h.controller) }
      host.container.frame = CGRect(x: 20, y: 120, width: view.bounds.width - 40, height: 200)
      view.addSubview(host.container)
      results[host.name] = await steps(host)
      host.container.removeFromSuperview()
    }
    let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("surfaces")
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    if let data = try? JSONSerialization.data(withJSONObject: results, options: [.prettyPrinted, .sortedKeys]) {
      try? data.write(to: dir.appendingPathComponent("results.json"))
    }
    try? "done".write(to: dir.appendingPathComponent("DONE"), atomically: true, encoding: .utf8)
  }

  private func steps(_ host: ProbeHost) async -> [String: Any] {
    var out: [String: Any] = [:]
    let look: [TorphPlugin] = [.counter(), .figure]
    let fill = TorphPlugin.fill(colors: [UIColor(red: 0.48, green: 0.38, blue: 1, alpha: 1), UIColor(red: 0.23, green: 0.82, blue: 1, alpha: 1)])
    func cents(_ size: CGFloat, color: UIColor? = nil) -> [String: TorphMarkStyle] {
      ["figure.point": TorphMarkStyle(fontSize: size), "figure.fraction": TorphMarkStyle(fontSize: size, color: color)]
    }
    let w = { (s: CGSize) in Double(s.width) }

    // 1. Plugins and mark styles: the size a plain attributed string of the same runs takes.
    host.set(text: "$1,204.42", plugins: look, marks: cents(44), symbols: nil)
    await wait(900)
    let plain = size(host), ref44 = reference(44)
    out["plain"] = ["w": w(plain), "h": Double(plain.height), "refW": w(ref44), "refH": Double(ref44.height)]

    // 2. A colour only: same size, new pixels, no morph.
    var snap = png(host)
    var starts = host.starts
    host.set(text: "$1,204.42", plugins: look, marks: cents(44, color: .red), symbols: nil)
    await wait(500)
    out["color"] = ["sameSize": size(host) == plain, "repainted": png(host) != snap, "morphs": host.starts - starts]

    // 3. A colour under an opaque fill: nothing changes.
    host.set(text: "$1,204.42", plugins: look + [fill], marks: cents(44), symbols: nil)
    await wait(700)
    snap = png(host)
    starts = host.starts
    host.set(text: "$1,204.42", plugins: look + [fill], marks: cents(44, color: .blue), symbols: nil)
    await wait(500)
    out["fillColor"] = ["sameSize": size(host) == plain, "samePixels": png(host) == snap, "morphs": host.starts - starts]

    // 4. A size: the view eases through the widths between, to the new reference.
    host.set(text: "$1,204.42", plugins: look, marks: cents(44), symbols: nil)
    await wait(700)
    let from = size(host)
    host.set(text: "$1,204.42", plugins: look, marks: cents(30), symbols: nil)
    var widths: [Double] = []
    for _ in 0..<45 {
      await wait(16)
      widths.append(w(size(host)))
    }
    await wait(300)
    let to = size(host), ref30 = reference(30)
    out["size"] = ["from": w(from), "to": w(to), "refTo": w(ref30),
                   "between": widths.contains { $0 < w(from) - 0.5 && $0 > w(to) + 0.5 }, "widths": widths]

    // 5. Toggles on one string: the marker off and on, then German separators.
    host.set(text: "$1,204.42", plugins: [.counter()], marks: cents(44), symbols: nil)
    await wait(900)
    let unmarked = size(host), ref64 = reference(nil)
    host.set(text: "$1,204.42", plugins: look, marks: cents(44), symbols: nil)
    await wait(900)
    let marked = size(host)
    host.set(text: "$1,204.42", plugins: look, marks: cents(44), symbols: TorphNumberSymbols(decimal: ",", group: "."))
    await wait(900)
    // German separators: "1,204" with the comma as its point, so only ",204" is the fraction.
    let german = size(host), refDe = reference(44, small: NSRange(location: 2, length: 4))
    out["toggle"] = ["unmarked": w(unmarked), "ref64": w(ref64), "marked": w(marked), "ref44": w(ref44),
                     "german": w(german), "refDe": w(refDe)]
    return out
  }
}
