import NitroModules
import UIKit

/// React Native's own text styling: drawn by the core it is pixel-identical to <Text>.
@MainActor
final class TorphReactStyler: TorphTextStyler {
  static let shared = TorphReactStyler()

  func attributedString(_ text: String, style: TorphTextStyle) -> NSAttributedString {
    TorphReactText.attributedString(
      withText: text, fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight ?? .nan,
      lineHeight: style.lineHeight ?? .nan, letterSpacing: style.letterSpacing ?? .nan, color: style.color,
      allowFontScaling: style.allowFontScaling, fontVariant: style.fontVariant?.joined(separator: " "))
  }
}

/// Yoga owns the size: the shadow node measures each value and eases it (TorphContainer), on
/// the morph's clock, found by the view's React tag.
@MainActor
final class TorphReactSizing: TorphExternalSizing {
  static let shared = TorphReactSizing()

  func target(for view: TextMorphView) -> CGSize? {
    let size = TorphContainerClock.target(for: view)
    return size.width.isNaN ? nil : size
  }

  func tick(_ view: TextMorphView, startMs: Double, nowMs: Double) {
    TorphContainerClock.tick(view, startMs: startMs, nowMs: nowMs)
  }

  func active(_ view: TextMorphView, nowMs: Double) -> Bool {
    TorphContainerClock.active(for: view, nowMs: nowMs)
  }

  func forget(_ view: TextMorphView) {
    TorphContainerClock.forget(view)
  }
}

/// The core view, owned on the main actor (a final main-actor class is safe to hand around).
@MainActor
final class TorphViewBox {
  let view: TextMorphView

  init() {
    view = TextMorphView(frame: .zero)
    view.styler = TorphReactStyler.shared
    view.externalSizing = TorphReactSizing.shared
  }
}

/// A JS function prop as Nitro hands it over. A `() -> Void` from JS doesn't run JS where it is called: Nitro
/// schedules the call on the JS thread (an async JS callback), so calling it from the main thread is safe.
private struct JSCallback: @unchecked Sendable {
  let call: () -> Void
  init(_ call: @escaping () -> Void) { self.call = call }
}

/// Nitro's object: plain stored props, handed to the core view once per commit.
final class HybridTorphNative: HybridTorphNativeSpec {
  private let box: TorphViewBox
  let view: UIView

  override init() {
    // Fabric creates views on the main thread.
    let box = MainActor.assumeIsolated { TorphViewBox() }
    self.box = box
    view = MainActor.assumeIsolated { box.view as UIView }
    super.init()
  }

  var text = ""
  var fontFamily = ""
  var fontSize = 14.0
  var fontWeight = Double.nan
  var lineHeight = Double.nan
  var letterSpacing = Double.nan
  var color = "#000000"
  var allowFontScaling = true
  var textAlign = ""
  var fontVariant = ""
  var markStyles: [MarkStyle] = []
  var numberSymbols = NumberSymbols(decimal: ".", group: ",")
  var preset = "classic"
  var duration = Double.nan
  var ease = ""
  var locale = ""
  var cursorIndex = Double.nan
  var rowKeys: [String] = []
  var maskSide = ""
  var disabled = false
  var respectReducedMotion = true
  var debug = false
  // JS callbacks: Nitro calls them on the JS thread, asynchronously.
  var onAnimationStart: () -> Void = {}
  var onAnimationComplete: () -> Void = {}
  var onAnimationCancel: () -> Void = {}

  /// Text native code set (a shared value), standing in for the `text` prop until that prop changes.
  private var nativeText: (base: String, text: String, cursor: Int?, keys: [String]?, side: String?)?

  func showText(text: String, cursorIndex: Double) throws {
    show(text, cursorIndex: cursorIndex, keys: nil)
  }

  func showTextWithKeys(text: String, cursorIndex: Double, rowKeys: [String]) throws {
    show(text, cursorIndex: cursorIndex, keys: rowKeys)
  }

  /// As showTextWithKeys, with mask's side (its `from` worklet's result on the UI runtime).
  func showTextWithSide(text: String, cursorIndex: Double, rowKeys: [String], side: String) throws {
    show(text, cursorIndex: cursorIndex, keys: rowKeys.isEmpty ? nil : rowKeys, side: side)
  }

  private func show(_ text: String, cursorIndex: Double, keys: [String]?, side: String? = nil) {
    let cursor = cursorIndex.isNaN ? nil : Int(cursorIndex)
    let base = self.text
    let box = self.box
    let apply: @MainActor () -> Void = {
      // The shadow node measures it first (an immediate commit), then the view morphs to it.
      TorphContainerClock.setText(box.view, base: base, text: text)
      // rows' keys travel with the change (a worklet computed them on the UI runtime).
      box.view.rowKeys = keys
      box.view.maskSide = side
      box.view.setText(text, cursorIndex: cursor)
    }
    nativeText = (base, text, cursor, keys, side)
    // A worklet calls on the UI (main) thread: show it in this frame.
    if Thread.isMainThread {
      MainActor.assumeIsolated(apply)
    } else {
      DispatchQueue.main.async { MainActor.assumeIsolated(apply) }
    }
  }

  func seek(ms: Double) throws {
    let box = self.box
    DispatchQueue.main.async { MainActor.assumeIsolated { box.view.seek(ms) } }
  }

  func snapshot(padding: Double) throws -> Promise<String> {
    let promise = Promise<String>()
    let box = self.box
    // Two run loop turns, so props, layout and the held frame are all on screen.
    DispatchQueue.main.async {
      DispatchQueue.main.async {
        MainActor.assumeIsolated {
          // Testing only: see DEVELOPMENT.md.
          if padding < 0 {
            TorphScriptProbe.capture(view: box.view, padding: -1 - padding) { json in
              if let json {
                promise.resolve(withResult: json)
              } else {
                promise.reject(withError: RuntimeError.error(withMessage: "no scripted view"))
              }
            }
            return
          }
          if let png = box.view.snapshot(padding: padding)?.pngData()?.base64EncodedString() {
            promise.resolve(withResult: png)
          } else {
            promise.reject(withError: RuntimeError.error(withMessage: "not on screen"))
          }
        }
      }
    }
    return promise
  }

  /// Unmounted (or recycled): the shadow node's size entry goes with it.
  func onDropView() {
    let box = self.box
    MainActor.assumeIsolated { box.view.drop() }
  }

  func afterUpdate() {
    // NaN and '' are unset, as <Text> leaves an unset style prop empty.
    let style = TorphTextStyle(
      fontFamily: fontFamily.isEmpty ? nil : fontFamily, fontSize: fontSize,
      fontWeight: fontWeight.isNaN ? nil : fontWeight, lineHeight: lineHeight.isNaN ? nil : lineHeight,
      letterSpacing: letterSpacing.isNaN ? nil : letterSpacing, color: Self.color(color),
      allowFontScaling: allowFontScaling, textAlign: Self.align(textAlign),
      fontVariant: fontVariant.isEmpty ? nil : fontVariant.split(separator: " ").map(String.init))
    // The plugins' named ranges, as the core view takes them ('' and NaN unset).
    var marks: [String: TorphMarkStyle] = [:]
    for m in markStyles {
      marks[m.name] = TorphMarkStyle(
        fontFamily: m.fontFamily.isEmpty ? nil : m.fontFamily, fontSize: m.fontSize.isNaN ? nil : m.fontSize,
        fontWeight: m.fontWeight.isNaN ? nil : m.fontWeight, color: m.color.isEmpty ? nil : Self.color(m.color),
        letterSpacing: m.letterSpacing.isNaN ? nil : m.letterSpacing)
    }
    // JS read them from Intl: the shadow node measures with the same ones.
    let symbols = TorphNumberSymbols(decimal: numberSymbols.decimal, group: numberSymbols.group)
    let options = TextMorphOptions(
      preset: preset, duration: duration.isNaN ? nil : duration, ease: ease, locale: locale, disabled: disabled,
      respectReducedMotion: respectReducedMotion, debug: debug)
    let start = JSCallback(onAnimationStart), complete = JSCallback(onAnimationComplete)
    let cancel = JSCallback(onAnimationCancel)
    // The prop is what shows, unless native code set text since and the prop hasn't changed.
    if let o = nativeText, o.base != self.text { nativeText = nil }
    let text = nativeText?.text ?? self.text
    let cursor = nativeText.map { $0.cursor } ?? (cursorIndex.isNaN ? nil : Int(cursorIndex))
    // rows' keys for what shows: native code's with its text, else the prop's.
    let keys = nativeText.map { $0.keys } ?? (rowKeys.isEmpty ? nil : rowKeys)
    // mask's side likewise.
    let side = nativeText.map { $0.side } ?? (maskSide.isEmpty ? nil : maskSide)
    let box = self.box
    // Fabric sets props on the main thread; the frame lands in the same mount, so render after both.
    MainActor.assumeIsolated {
      let morph = box.view
      morph.onAnimationStart = { start.call() }
      morph.onAnimationComplete = { complete.call() }
      morph.onAnimationCancel = { cancel.call() }
      morph.rowKeys = keys
      morph.maskSide = side
      morph.update(text: text, cursorIndex: cursor, style: style, options: options, markStyles: marks,
                   numberSymbols: symbols)
    }
  }

  private static func align(_ value: String) -> NSTextAlignment? {
    switch value {
    case "left": .left
    case "center": .center
    case "right": .right
    default: nil
    }
  }

  /// '#rrggbb' or '#aarrggbb'.
  private static func color(_ hex: String) -> UIColor {
    let h = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
    let v = UInt32(h, radix: 16) ?? 0
    let a = h.count > 6 ? CGFloat((v >> 24) & 0xFF) / 255 : 1
    return UIColor(
      red: CGFloat((v >> 16) & 0xFF) / 255, green: CGFloat((v >> 8) & 0xFF) / 255, blue: CGFloat(v & 0xFF) / 255,
      alpha: a)
  }
}
