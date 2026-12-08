import SwiftUI
import UIKit

/// SwiftUI text that morphs to each new value, sizing itself as `Text` does and easing between sizes.
///
/// ```swift
/// TextMorph(balance, style: TorphTextStyle(fontSize: 36, fontWeight: 600))
///   .plugins([.odometer(), .figure])
///   .markStyle("figure.fraction", TorphMarkStyle(fontSize: 24))
/// ```
public struct TextMorph: UIViewRepresentable {
  public var text: String
  public var style: TorphTextStyle
  public var options: TextMorphOptions
  public var cursorIndex: Int?
  /// Native addition: eases the view's size from value to value.
  public var animatesSize: Bool
  public var onAnimationStart: (() -> Void)?
  public var onAnimationComplete: (() -> Void)?
  public var onAnimationCancel: (() -> Void)?
  /// Native addition: styles for the ranges the plugins' markers name, over `style`.
  public var markStyles: [String: TorphMarkStyle] = [:]
  /// Native addition: the separators markers read figures by; nil: the options' locale's.
  public var numberSymbols: TorphNumberSymbols?

  public init(_ text: String, style: TorphTextStyle = TorphTextStyle(), options: TextMorphOptions = TextMorphOptions(),
              cursorIndex: Int? = nil, animatesSize: Bool = true, onAnimationStart: (() -> Void)? = nil,
              onAnimationComplete: (() -> Void)? = nil, onAnimationCancel: (() -> Void)? = nil) {
    self.text = text
    self.style = style
    self.options = options
    self.cursorIndex = cursorIndex
    self.animatesSize = animatesSize
    self.onAnimationStart = onAnimationStart
    self.onAnimationComplete = onAnimationComplete
    self.onAnimationCancel = onAnimationCancel
  }

  /// The same text with other options.
  public func options(_ options: TextMorphOptions) -> TextMorph {
    var copy = self
    copy.options = options
    return copy
  }

  /// The same text with these plugins (the options' preset).
  public func plugins(_ plugins: [TorphPlugin]) -> TextMorph {
    var copy = self
    copy.options.preset = plugins.isEmpty ? "classic" : plugins.map(\.member).joined(separator: "|")
    return copy
  }

  // MARK: Native additions (not in torph)

  /// The same text with `name`'s range (a marker's, e.g. "figure.fraction") styled so.
  public func markStyle(_ name: String, _ style: TorphMarkStyle) -> TextMorph {
    var copy = self
    copy.markStyles[name] = style
    return copy
  }

  /// The same text reading figures by these separators.
  public func numberSymbols(_ symbols: TorphNumberSymbols) -> TextMorph {
    var copy = self
    copy.numberSymbols = symbols
    return copy
  }

  public func makeUIView(context: Context) -> TextMorphView {
    let view = TextMorphView(frame: .zero)
    view.setContentHuggingPriority(.required, for: .horizontal)
    view.setContentHuggingPriority(.required, for: .vertical)
    view.setContentCompressionResistancePriority(.required, for: .horizontal)
    view.setContentCompressionResistancePriority(.required, for: .vertical)
    return view
  }

  public func updateUIView(_ view: TextMorphView, context: Context) {
    view.style = style
    view.options = options
    view.markStyles = markStyles
    view.numberSymbols = numberSymbols
    view.animatesSize = animatesSize
    view.onAnimationStart = onAnimationStart
    view.onAnimationComplete = onAnimationComplete
    view.onAnimationCancel = onAnimationCancel
    if view.text != text || view.cursorIndex != cursorIndex {
      view.setText(text, cursorIndex: cursorIndex)
    }
  }

  /// The view's own (eased) size; it wraps at the proposed width, as `Text` does.
  public func sizeThatFits(_ proposal: ProposedViewSize, uiView: TextMorphView, context: Context) -> CGSize? {
    let width = proposal.width.map { $0.isFinite ? $0 : .greatestFiniteMagnitude } ?? .greatestFiniteMagnitude
    if uiView.preferredMaxLayoutWidth != width {
      uiView.preferredMaxLayoutWidth = width
    }
    return uiView.fittingSize(width: width)
  }
}
