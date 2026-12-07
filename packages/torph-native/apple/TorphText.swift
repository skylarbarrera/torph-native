import SwiftUI
import UIKit

/// SwiftUI's torph: text that morphs to each new value. It sizes itself as `Text` does, and eases
/// that size from value to value, so the layout around it follows.
///
/// ```swift
/// TorphText(balance, style: TorphTextStyle(fontFamily: "SN Pro", fontSize: 36, fontWeight: 600))
///   .plugins([.counter(), .figure])
///   .markStyle("figure.fraction", TorphMarkStyle(fontSize: 24))
/// ```
public struct TorphText: UIViewRepresentable {
  public var text: String
  public var style: TorphTextStyle
  public var options: TorphMorphOptions
  public var cursor: Int?
  public var animatesSize: Bool
  public var onAnimationStart: (() -> Void)?
  public var onAnimationComplete: (() -> Void)?
  /// Styles for the ranges the plugins' markers name, over `style`.
  public var markStyles: [String: TorphMarkStyle] = [:]
  /// The separators markers read figures by; nil: the options' locale's.
  public var numberSymbols: TorphNumberSymbols?

  public init(_ text: String, style: TorphTextStyle = TorphTextStyle(), options: TorphMorphOptions = TorphMorphOptions(),
              cursor: Int? = nil, animatesSize: Bool = true, onAnimationStart: (() -> Void)? = nil,
              onAnimationComplete: (() -> Void)? = nil) {
    self.text = text
    self.style = style
    self.options = options
    self.cursor = cursor
    self.animatesSize = animatesSize
    self.onAnimationStart = onAnimationStart
    self.onAnimationComplete = onAnimationComplete
  }

  /// The same text with other options.
  public func options(_ options: TorphMorphOptions) -> TorphText {
    var copy = self
    copy.options = options
    return copy
  }

  /// The same text with these plugins (the options' preset).
  public func plugins(_ plugins: [TorphPlugin]) -> TorphText {
    var copy = self
    copy.options.preset = plugins.isEmpty ? "classic" : plugins.map(\.member).joined(separator: "|")
    return copy
  }

  /// The same text with `name`'s range (a marker's, e.g. "figure.fraction") styled so.
  public func markStyle(_ name: String, _ style: TorphMarkStyle) -> TorphText {
    var copy = self
    copy.markStyles[name] = style
    return copy
  }

  /// The same text reading figures by these separators.
  public func numberSymbols(_ symbols: TorphNumberSymbols) -> TorphText {
    var copy = self
    copy.numberSymbols = symbols
    return copy
  }

  public func makeUIView(context: Context) -> TorphTextView {
    let view = TorphTextView(frame: .zero)
    view.setContentHuggingPriority(.required, for: .horizontal)
    view.setContentHuggingPriority(.required, for: .vertical)
    view.setContentCompressionResistancePriority(.required, for: .horizontal)
    view.setContentCompressionResistancePriority(.required, for: .vertical)
    return view
  }

  public func updateUIView(_ view: TorphTextView, context: Context) {
    view.style = style
    view.options = options
    view.markStyles = markStyles
    view.numberSymbols = numberSymbols
    view.animatesSize = animatesSize
    view.onAnimationStart = onAnimationStart
    view.onAnimationComplete = onAnimationComplete
    if view.text != text || view.cursor != cursor {
      view.setText(text, cursor: cursor)
    }
  }

  /// The view's own (eased) size; it wraps at the proposed width, as `Text` does.
  public func sizeThatFits(_ proposal: ProposedViewSize, uiView: TorphTextView, context: Context) -> CGSize? {
    let width = proposal.width.map { $0.isFinite ? $0 : .greatestFiniteMagnitude } ?? .greatestFiniteMagnitude
    if uiView.preferredMaxLayoutWidth != width {
      uiView.preferredMaxLayoutWidth = width
    }
    return uiView.intrinsicContentSize
  }
}
