import UIKit
internal import TorphCoreKit

/// How text looks: what a <Text> style or a UILabel's font settings give. Optional fields are
/// unset, as React Native distinguishes unset from a value (an explicit 0 letter spacing turns the
/// font's kerning off).
public struct TorphTextStyle: Equatable, Sendable {
  /// nil: the system font.
  public var fontFamily: String?
  public var fontSize: CGFloat
  /// 100–900; nil: the font's own.
  public var fontWeight: CGFloat?
  public var lineHeight: CGFloat?
  public var letterSpacing: CGFloat?
  public var color: UIColor
  /// Scales with the user's text size (Dynamic Type).
  public var allowFontScaling: Bool
  /// Where lines sit in the view's width; nil: the start (React Native's unset textAlign).
  public var textAlign: NSTextAlignment?
  /// React Native's fontVariant names ('tabular-nums', 'small-caps', …); nil or empty: the font's own.
  public var fontVariant: [String]?

  public init(fontFamily: String? = nil, fontSize: CGFloat = 14, fontWeight: CGFloat? = nil, lineHeight: CGFloat? = nil,
              letterSpacing: CGFloat? = nil, color: UIColor = .black, allowFontScaling: Bool = true,
              textAlign: NSTextAlignment? = nil, fontVariant: [String]? = nil) {
    self.textAlign = textAlign
    self.fontVariant = fontVariant
    self.fontFamily = fontFamily
    self.fontSize = fontSize
    self.fontWeight = fontWeight
    self.lineHeight = lineHeight
    self.letterSpacing = letterSpacing
    self.color = color
    self.allowFontScaling = allowFontScaling
  }

  /// Everything that shapes the text: the same text in a new style is a new value.
  var key: String {
    [fontFamily ?? "", "\(fontSize)", "\(fontWeight ?? .nan)", "\(lineHeight ?? .nan)", "\(letterSpacing ?? .nan)",
     color.description, "\(allowFontScaling)", "\(textAlign?.rawValue ?? -1)"].joined(separator: "\u{0}")
      + (fontVariant.map { $0.isEmpty ? "" : "\u{0}" + $0.joined(separator: " ") } ?? "")
  }
}

/// What a marker's named range sets over the view's style; nil leaves a field as it is.
public struct TorphMarkStyle: Equatable, Sendable {
  public var fontFamily: String?
  public var fontSize: CGFloat?
  /// 100–900.
  public var fontWeight: CGFloat?
  public var color: UIColor?
  public var letterSpacing: CGFloat?

  public init(fontFamily: String? = nil, fontSize: CGFloat? = nil, fontWeight: CGFloat? = nil, color: UIColor? = nil,
              letterSpacing: CGFloat? = nil) {
    self.fontFamily = fontFamily
    self.fontSize = fontSize
    self.fontWeight = fontWeight
    self.color = color
    self.letterSpacing = letterSpacing
  }
}

/// A locale's number separators, which markers read figures by.
public struct TorphNumberSymbols: Equatable, Sendable {
  public var decimal: String
  public var group: String

  public init(decimal: String, group: String) {
    self.decimal = decimal
    self.group = group
  }

  /// The separators a locale formats numbers with.
  public static func of(_ locale: Locale) -> TorphNumberSymbols {
    let f = NumberFormatter()
    f.locale = locale
    return TorphNumberSymbols(decimal: f.decimalSeparator ?? ".", group: f.groupingSeparator ?? ",")
  }
}

/// A torph plugin: one member of the plugin list the engine composes. Looks and trend compose as
/// upstream torph's plugins do (a look's text override wins unless an earlier plugin handles that
/// phase, so `[.classic, .wave()]` moves text by wave; a later trend adds its flash); markers
/// (`figure`) and decorations (`fill`) sit beside them. Add your own as static members in an
/// extension, or name any engine member with `named(_:)`.
public struct TorphPlugin: Equatable, @unchecked Sendable {
  /// The engine's member string: a name with its options as a query.
  public let member: String
  /// rows' key option: what identifies a line between values (a native closure, never serialised).
  public let rowKey: ((String) -> String)?
  /// mask's `from` as a function: called with the value shown and the new one, it names the side
  /// the new text comes in from ("below", "above", "left" or "right"); a native closure, never
  /// serialised.
  public let maskFrom: ((_ from: String, _ to: String) -> String)?

  public init(named member: String) {
    self.member = member
    rowKey = nil
    maskFrom = nil
  }
  init(named member: String, rowKey: ((String) -> String)?, maskFrom: ((String, String) -> String)? = nil) {
    self.member = member
    self.rowKey = rowKey
    self.maskFrom = maskFrom
  }
  /// The same member; a closure can't be compared, so two keyed rows are equal by member.
  public static func == (a: TorphPlugin, b: TorphPlugin) -> Bool { a.member == b.member }

  /// Values are percent-encoded (so "&", "|", "=", "?", "%" and "," survive); a list is its
  /// encoded items joined by ",". The engine decodes them.
  static func with(_ name: String, _ options: [(String, String?)], lists: [(String, [String])] = []) -> TorphPlugin {
    let scalars = options.compactMap { k, v in v.map { "\(k)=\(encode($0))" } }
    let joined = lists.map { k, items in "\(k)=\(items.map(encode).joined(separator: ","))" }
    let query = (scalars + joined).joined(separator: "&")
    return TorphPlugin(named: query.isEmpty ? name : "\(name)?\(query)")
  }

  /// encodeURIComponent's unreserved set kept, every other UTF-8 byte as %XX.
  static func encode(_ value: String) -> String {
    let unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")
    return value.addingPercentEncoding(withAllowedCharacters: unreserved) ?? value
  }

  public static let classic = TorphPlugin(named: "classic")
  public static func blur(amount: String? = nil, rise: String? = nil, stagger: Double? = nil) -> TorphPlugin {
    with("blur", [("amount", amount), ("rise", rise), ("stagger", stagger.map { "\($0)" })])
  }
  public static func slot(down: Bool = false) -> TorphPlugin { with("slot", [("direction", down ? "down" : nil)]) }
  public static func wave(height: String? = nil, stagger: Double? = nil) -> TorphPlugin {
    with("wave", [("height", height), ("stagger", stagger.map { "\($0)" })])
  }
  /// What arrives comes into place from behind its line, and what leaves goes out of it. `from`:
  /// "below" (default), "above", "left", "right" or "auto"; `tilt`: how far text tips back, in
  /// degrees (0 slides flat).
  public static func mask(stagger: Double? = nil, cascade: String? = nil, letters: Bool? = nil, from: String? = nil,
                          bounce: Bool? = nil, clear: Double? = nil, tilt: Double? = nil) -> TorphPlugin {
    with("mask", [("tilt", tilt.map { "\($0)" }), ("stagger", stagger.map { "\($0)" }), ("cascade", cascade),
                  ("letters", letters.map { "\($0)" }), ("from", from), ("bounce", bounce.map { "\($0)" }),
                  ("clear", clear.map { "\($0)" })])
  }
  /// mask, with `from` picking the side per change: called with the value shown and the new one on
  /// the main thread, it returns "below", "above", "left" or "right".
  public static func mask(from: @escaping (_ from: String, _ to: String) -> String, stagger: Double? = nil,
                          cascade: String? = nil, letters: Bool? = nil, bounce: Bool? = nil, clear: Double? = nil,
                          tilt: Double? = nil) -> TorphPlugin {
    let m = mask(stagger: stagger, cascade: cascade, letters: letters, from: "fn", bounce: bounce, clear: clear, tilt: tilt)
    return TorphPlugin(named: m.member, rowKey: nil, maskFrom: from)
  }
  /// The whole value is one face of a turning barrel: `direction` "up" (default) or "down".
  public static func roll(direction: String? = nil) -> TorphPlugin { with("roll", [("direction", direction)]) }
  /// Each place turns over in place to its new character: `stagger` between characters, a share of
  /// the duration (0.08).
  public static func reveal(stagger: Double? = nil) -> TorphPlugin {
    with("reveal", [("stagger", stagger.map { "\($0)" })])
  }
  /// Each changing letter steps through look-alike glyphs: `families` (upstream's by default),
  /// `rate` ms each (45).
  public static func lookalike(families: [String]? = nil, rate: Double? = nil) -> TorphPlugin {
    with("lookalike", [("rate", rate.map { "\($0)" })], lists: families.map { [("families", $0)] } ?? [])
  }
  /// Arriving text scrambles into place, leaving text scrambles away: `glyphs`, `rate` ms (40),
  /// `stagger` (0.08).
  public static func scramble(glyphs: String? = nil, rate: Double? = nil, stagger: Double? = nil) -> TorphPlugin {
    with("scramble", [("glyphs", glyphs), ("rate", rate.map { "\($0)" }), ("stagger", stagger.map { "\($0)" })])
  }
  /// A departure board: each place flips round its drum `glyphs` to the new letter, at most
  /// `flips` (6).
  public static func flap(glyphs: String? = nil, flips: Int? = nil) -> TorphPlugin {
    with("flap", [("glyphs", glyphs), ("flips", flips.map { "\($0)" })])
  }
  /// New text flickers on like a neon tube warming up, glowing as it does; leaving text buzzes off.
  /// `color`: the glow (the text's own by default).
  public static func neon(color: UIColor? = nil) -> TorphPlugin {
    with("neon", [("color", color.map(css))])
  }
  // glitch is cut (step 8): its device oracle didn't pass after one optimisation pass (see tools/motion-compare/README.md); the engine keeps glitchSpec, goldens-tested, with no public surface.
  public static func trend(up: UIColor? = nil, down: UIColor? = nil) -> TorphPlugin {
    with("trend", [("up", up.map(hex)), ("down", down.map(hex))])
  }
  public static func odometer(trend: String? = nil) -> TorphPlugin { with("odometer", [("trend", trend)]) }
  /// Letter by letter, text inflates in past full size and settles; old text swells and pops away.
  /// `overshoot`: how far past full size, a share of its size (0.2); `stagger`: between letters, a
  /// share of the duration (0.1).
  public static func inflate(overshoot: Double? = nil, stagger: Double? = nil) -> TorphPlugin {
    with("inflate", [("overshoot", overshoot.map { "\($0)" }), ("stagger", stagger.map { "\($0)" })])
  }
  /// A letter that only changes case keeps its box, and pops to the new one in place.
  public static let caseless = TorphPlugin(named: "caseless")
  /// New letters pop in outward from where the text changed. `spread`: most delay per letter
  /// out from the change, a share of the duration (0.06).
  public static func ripple(spread: Double? = nil) -> TorphPlugin {
    with("ripple", [("spread", spread.map { "\($0)" })])
  }
  /// Identifiers and paths change at their joins (getUserName → getUserEmail keeps getUser); it
  /// moves by the other plugins in the list (or the engine's own).
  public static let tokens = TorphPlugin(named: "tokens")
  /// Each line is one box, known by its text, so a reordered list slides every row to its new
  /// place; a kept row whose text changed blinks. (A key function isn't supported natively yet.)
  public static let rows = TorphPlugin(named: "rows")
  /// rows with a `key`: what identifies a line between values (the whole line by default), called
  /// with each line of every new value, on the main thread.
  public static func rows(key: @escaping (String) -> String) -> TorphPlugin {
    TorphPlugin(named: "rows", rowKey: key)
  }
  /// A figure counts through the values between, quick at first and slowing as it arrives: `time`
  /// in ms (1000), `steps` values on the way (24). Each step is its own morph.
  /// New text slams down like a rubber stamp, and the line shudders when it lands: `lift`, how much
  /// bigger it starts (1.8).
  public static func stamp(lift: Double? = nil) -> TorphPlugin {
    with("stamp", [("lift", lift.map { "\($0)" })])
  }
  /// Old text backspaces from the end, then the new text types in, caret and all: `keystroke` in ms
  /// (45).
  public static func typewriter(keystroke: Double? = nil) -> TorphPlugin {
    with("typewriter", [("keystroke", keystroke.map { "\($0)" })])
  }
  /// Leaving text curls up and away like smoke, a letter at a time; new text condenses out of the
  /// haze: `rise`, how far leaving text rises in em (1.4).
  public static func smoke(rise: Double? = nil) -> TorphPlugin {
    with("smoke", [("rise", rise.map { "\($0)" })])
  }
  /// Like a cartoon: letters hop to new places, crouching, stretching and landing with a splat; new
  /// ones drop in and bounce, old ones pop away: `stretch`, the most a letter stretches as a share of
  /// its size (0.5); `hop`, how high it hops, a CSS length in em or px ("0.6em").
  public static func squash(stretch: Double? = nil, hop: String? = nil) -> TorphPlugin {
    with("squash", [("stretch", stretch.map { "\($0)" }), ("hop", hop)])
  }
  public static func countup(time: Double? = nil, steps: Int? = nil) -> TorphPlugin {
    with("countup", [("time", time.map { "\($0)" }), ("steps", steps.map { "\($0)" })])
  }
  /// A host app's counting label: "roll" (default), "direction" or "shift".
  public static func counter(mode: String? = nil) -> TorphPlugin { with("counter", [("mode", mode)]) }
  /// A changed word swaps whole, instead of morphing the letters it shares; it moves by the other
  /// plugins in the list (or the engine's own fade).
  public static let words = TorphPlugin(named: "words")
  /// A marker: names each figure's parts, 'figure.prefix' … 'figure.suffix', for `markStyles`.
  public static let figure = TorphPlugin(named: "figure")
  /// A decoration: fills the text left to right with `colors` (one: solid), replacing its colour.
  public static func fill(colors: [UIColor]) -> TorphPlugin {
    with("fill", [], lists: [("colors", colors.map(hex))])
  }

  /// A CSS colour, "#rrggbb" or "#rrggbbaa" (upstream's options are CSS colours).
  private static func css(_ c: UIColor) -> String {
    var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
    c.getRed(&r, green: &g, blue: &b, alpha: &a)
    let v = [r, g, b, a].map { Int(($0 * 255).rounded()) }
    return a >= 1 ? String(format: "#%02X%02X%02X", v[0], v[1], v[2]) : String(format: "#%02X%02X%02X%02X", v[0], v[1], v[2], v[3])
  }
  private static func hex(_ c: UIColor) -> String {
    var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
    c.getRed(&r, green: &g, blue: &b, alpha: &a)
    let v = [a, r, g, b].map { Int(($0 * 255).rounded()) }
    return a >= 1 ? String(format: "%02X%02X%02X", v[1], v[2], v[3]) : String(format: "%02X%02X%02X%02X", v[0], v[1], v[2], v[3])
  }
}

extension TorphTextStyler {
  /// The value styled run by run (the marks' fields over `style`), nudged points kerned, lines
  /// aligned by `style.textAlign`.
  func attributedString(_ text: String, style: TorphTextStyle, marks: TorphMarks) -> NSAttributedString {
    let ns = text as NSString
    let out = NSMutableAttributedString()
    for run in marks.runs {
      var s = style
      if let f = run.fontFamily { s.fontFamily = f }
      if !run.fontSize.isNaN { s.fontSize = run.fontSize }
      if !run.fontWeight.isNaN { s.fontWeight = run.fontWeight }
      if !run.letterSpacing.isNaN { s.letterSpacing = run.letterSpacing }
      if let c = run.color { s.color = c }
      out.append(attributedString(ns.substring(with: run.range), style: s))
    }
    // React Native's RCTApplyBaselineOffset: one offset for the whole string, from its tallest font,
    // so a smaller run (a mark's cents) sits on the same baseline rather than centred on its own.
    if let lineHeight = style.lineHeight, out.length > 0 {
      let height = lineHeight * (style.allowFontScaling ? UIFontMetrics.default.scaledValue(for: 1) : 1)
      var tallest: CGFloat = 0
      out.enumerateAttribute(.font, in: NSRange(location: 0, length: out.length)) { value, _, _ in
        if let font = value as? UIFont { tallest = max(tallest, font.lineHeight) }
      }
      out.addAttribute(.baselineOffset, value: (height - tallest) / 2, range: NSRange(location: 0, length: out.length))
    }
    // counter's point nudge: the 7 gives up 5pt that the point takes back, so only the point moves.
    for n in marks.pointNudges {
      let at = n.intValue
      guard at > 0, at < out.length else { continue }
      out.addAttribute(.kern, value: -5, range: NSRange(location: at - 1, length: 1))
      let kept = (out.attribute(.kern, at: at, effectiveRange: nil) as? CGFloat) ?? 0
      out.addAttribute(.kern, value: kept + 5, range: NSRange(location: at, length: 1))
    }
    if let align = style.textAlign, out.length > 0 {
      out.enumerateAttribute(.paragraphStyle, in: NSRange(location: 0, length: out.length)) { value, range, _ in
        let paragraph = ((value as? NSParagraphStyle)?.mutableCopy() as? NSMutableParagraphStyle) ?? NSMutableParagraphStyle()
        paragraph.alignment = align
        out.addAttribute(.paragraphStyle, value: paragraph, range: range)
      }
    }
    return out
  }
}

/// torph's options (torph.dev/docs/options).
public struct TorphMorphOptions: Equatable, Sendable {
  /// 'classic' | 'blur' | 'slot' | 'slot-down' | 'wave', options as a query ('blur?amount=0.1em').
  public var preset: String
  /// Milliseconds per morph; nil: 400, or a spring's own.
  public var durationMs: Double?
  /// A CSS easing (keyword, cubic-bezier(), linear()) or 'spring(stiffness, damping, mass, precision)'.
  public var ease: String
  /// For splitting words and reading numbers; '' = 'en'.
  public var locale: String
  public var disabled: Bool
  public var respectReducedMotion: Bool
  /// Outline the boxes the engine moves.
  public var debug: Bool

  public init(preset: String = "classic", durationMs: Double? = nil, ease: String = "", locale: String = "",
              disabled: Bool = false, respectReducedMotion: Bool = true, debug: Bool = false) {
    self.preset = preset
    self.durationMs = durationMs
    self.ease = ease
    self.locale = locale
    self.disabled = disabled
    self.respectReducedMotion = respectReducedMotion
    self.debug = debug
  }
}

/// Turns text and a style into the attributed string the view lays out and draws.
@MainActor
public protocol TorphTextStyler: AnyObject {
  func attributedString(_ text: String, style: TorphTextStyle) -> NSAttributedString
}

/// UIKit's own styling, laid out as React Native and the web lay text out: a set line height
/// centres the font's line in it (half-leading), unlike UILabel, which sits it on the bottom.
@MainActor
public final class TorphSystemStyler: TorphTextStyler {
  public init() {}

  public func attributedString(_ text: String, style: TorphTextStyle) -> NSAttributedString {
    let scale = style.allowFontScaling ? UIFontMetrics.default.scaledValue(for: 1) : 1
    let size = style.fontSize * scale
    let weight = style.fontWeight.map(Self.weight) ?? .regular
    var font = UIFont.systemFont(ofSize: size, weight: weight)
    if let family = style.fontFamily, !family.isEmpty {
      let descriptor = UIFontDescriptor(fontAttributes: [
        .family: family,
        .traits: [UIFontDescriptor.TraitKey.weight: weight],
      ])
      font = UIFont(descriptor: descriptor, size: size)
    }
    if let features = Self.features(style.fontVariant) {
      font = UIFont(descriptor: font.fontDescriptor.addingAttributes([.featureSettings: features]), size: size)
    }
    var attributes: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: style.color]
    if let spacing = style.letterSpacing {
      attributes[.kern] = spacing * scale
    }
    if let lineHeight = style.lineHeight {
      let height = lineHeight * scale
      let paragraph = NSMutableParagraphStyle()
      paragraph.minimumLineHeight = height
      paragraph.maximumLineHeight = height
      attributes[.paragraphStyle] = paragraph
      // React Native's RCTApplyBaselineOffset: the font's line centred in the set height.
      attributes[.baselineOffset] = (height - font.lineHeight) / 2
    }
    return NSAttributedString(string: text, attributes: attributes)
  }

  /// fontVariant as font features, as React Native's RCTFont sets them; nil when nothing is set.
  private static func features(_ variant: [String]?) -> [[UIFontDescriptor.FeatureKey: Int]]? {
    let ordinals = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
                    "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"]
    let out: [[UIFontDescriptor.FeatureKey: Int]] = (variant ?? []).compactMap { name in
      let pair: (Int, Int)
      switch name {
      case "small-caps": pair = (kLowerCaseType, kLowerCaseSmallCapsSelector)
      case "oldstyle-nums": pair = (kNumberCaseType, kLowerCaseNumbersSelector)
      case "lining-nums": pair = (kNumberCaseType, kUpperCaseNumbersSelector)
      case "tabular-nums": pair = (kNumberSpacingType, kMonospacedNumbersSelector)
      case "proportional-nums": pair = (kNumberSpacingType, kProportionalNumbersSelector)
      default:
        guard name.hasPrefix("stylistic-"), let i = ordinals.firstIndex(of: String(name.dropFirst(10))) else { return nil }
        pair = (kStylisticAlternativesType, kStylisticAltOneOnSelector + 2 * i)
      }
      return [.type: pair.0, .selector: pair.1]
    }
    return out.isEmpty ? nil : out
  }

  private static func weight(_ w: CGFloat) -> UIFont.Weight {
    switch w {
    case ..<150: .ultraLight
    case ..<250: .thin
    case ..<350: .light
    case ..<450: .regular
    case ..<550: .medium
    case ..<650: .semibold
    case ..<750: .bold
    case ..<850: .heavy
    default: .black
    }
  }
}

/// A layout system that sizes the view itself (React Native's Yoga): it measures each value
/// apart from drawing, and eases the size with the morph's clock. Without one, the view sizes
/// itself (intrinsicContentSize) and eases its own size.
@MainActor
public protocol TorphExternalSizing: AnyObject {
  /// The size the current value lays out at (the host's measurement), nil until known.
  func target(for view: TorphTextView) -> CGSize?
  /// The running change began at `startMs` and it is `nowMs`: lay out at once.
  func tick(_ view: TorphTextView, startMs: Double, nowMs: Double)
  /// Whether the size still eases at `nowMs`.
  func active(_ view: TorphTextView, nowMs: Double) -> Bool
  /// The view went (unmounted, recycled).
  func forget(_ view: TorphTextView)
}

/// Draws a glyph range exactly as RCTParagraphTextView draws its whole range: UIView -drawRect.
final class TorphDrawView: UIView {
  var layout: TorphTextLayout?
  var glyphRange = NSRange(location: 0, length: 0)
  var drawsAll = false
  /// The paragraph's own frame in this view's coordinates: RN's <Text> never draws ink past it.
  var paragraphClip = CGRect.null
  /// Where this view's top-left sits in the host at rest, when its superview is not the host.
  var contentOrigin: CGPoint?

  override init(frame: CGRect) {
    super.init(frame: frame)
    isOpaque = false
    backgroundColor = .clear
    isUserInteractionEnabled = false
  }

  required init?(coder: NSCoder) { fatalError() }

  override func draw(_ rect: CGRect) {
    guard let layout else { return }
    // The content origin sits at the host's (0,0); this view is offset by frame.origin.
    let at = contentOrigin ?? frame.origin
    let origin = CGPoint(x: -at.x, y: -at.y)
    if !paragraphClip.isNull {
      UIGraphicsGetCurrentContext()?.clip(to: paragraphClip)
    }
    if drawsAll {
      layout.drawAll(at: origin)
    } else {
      layout.drawGlyphRange(glyphRange, at: origin)
    }
  }
}

/// Text that morphs to each new value (torph), drawn with TextKit. Use it from UIKit directly,
/// wrap it for SwiftUI, or through the React Native component.
@MainActor
open class TorphTextView: UIView {
  /// The value shown. Set it with `setText`.
  public private(set) var text = ""
  /// The caret for a single-number value (upstream cursorIndex): caret matching instead of place matching.
  public private(set) var cursor: Int?
  public var style = TorphTextStyle() { didSet { if style != oldValue { setNeedsRender() } } }
  public var options = TorphMorphOptions() { didSet { if options != oldValue { setNeedsRender() } } }
  public var styler: TorphTextStyler = TorphSystemStyler() { didSet { shown = nil; setNeedsRender() } }
  /// The plugin list, as the engine composes it (sets `options.preset`).
  public var plugins: [TorphPlugin] {
    get {
      options.preset.split(separator: "|").map {
        TorphPlugin(named: String($0), rowKey: $0 == "rows" ? rowKey : nil, maskFrom: Self.maskFn(String($0)) ? maskFrom : nil)
      }
    }
    set {
      rowKey = newValue.lazy.compactMap(\.rowKey).first
      maskFrom = newValue.lazy.compactMap(\.maskFrom).first
      options.preset = newValue.isEmpty ? "classic" : newValue.map(\.member).joined(separator: "|")
    }
  }
  /// rows' key option (from `plugins`): called with each line of every new value.
  private var rowKey: ((String) -> String)?
  /// mask's `from` function (from `plugins`): the side for each change.
  private var maskFrom: ((String, String) -> String)?
  private static func maskFn(_ member: String) -> Bool {
    member.hasPrefix("mask?") && member.split(separator: "?", maxSplits: 1).last!.split(separator: "&").contains("from=fn")
  }
  /// mask's side for the next change, computed by the host (React Native: on the JS or UI runtime
  /// with the author's function); nil: `plugins`' closure, else the look's own.
  public var maskSide: String? { didSet { if maskSide != oldValue { setNeedsRender() } } }
  /// The side for a change from `from` to `to`: the host's, else the closure's, else none.
  private func side(from: String, to: String) -> String? {
    guard options.preset.split(separator: "|").contains(where: { Self.maskFn(String($0)) }) else { return nil }
    if let maskSide { return maskSide }
    return maskFrom?(from, to)
  }
  /// rows' keys for the current text, line by line, computed by the host (React Native: on the JS
  /// or UI runtime with the author's function); nil: `plugins`' closure, else each line itself.
  public var rowKeys: [String]? { didSet { if rowKeys != oldValue { setNeedsRender() } } }
  /// rows' keys for `value`: the host's, else the closure's, else none (each line its own key).
  private func rowKeys(for value: String) -> [String]? {
    guard options.preset.split(separator: "|").contains("rows") else { return nil }
    if let rowKeys { return rowKeys }
    guard let rowKey else { return nil }
    return value.components(separatedBy: "\n").map(rowKey)
  }
  /// Styles for the ranges the plugins' markers name ("figure.fraction"), over `style`, field by field.
  public var markStyles: [String: TorphMarkStyle] = [:] { didSet { if markStyles != oldValue { setNeedsRender() } } }
  /// The separators markers read figures by; nil: `options.locale`'s.
  public var numberSymbols: TorphNumberSymbols? { didSet { if numberSymbols != oldValue { setNeedsRender() } } }
  /// nil: the view sizes itself. Set by a host layout that owns the size (React Native).
  public var externalSizing: TorphExternalSizing? { didSet { shown = nil; setNeedsRender() } }
  /// Self-sizing only: eases the size from value to value (upstream's container resize). Off, it snaps.
  public var animatesSize = true
  /// Self-sizing only: the width the text wraps at, as UILabel's.
  public var preferredMaxLayoutWidth: CGFloat = .greatestFiniteMagnitude {
    didSet { if preferredMaxLayoutWidth != oldValue { setNeedsRender() } }
  }
  public var onAnimationStart: (() -> Void)?
  /// Everything at rest, the size included.
  public var onAnimationComplete: (() -> Void)?
  /// The next change cut a morph short.
  public var onAnimationCancel: (() -> Void)?

  /// What draws: the text at rest and the moving pieces. Normally a plain subview; with a gradient,
  /// the gradient's mask.
  private let canvas = UIView()
  private var gradientView: UIView?
  private let fill = CAGradientLayer()
  /// The previous value's line box while a change runs: the gradient spans both (their union), as
  /// reference counting label spans every live string's.
  private var morphingFrom: CGRect?
  private lazy var engine = TorphEngineRenderer(host: canvas)
  private let container = TorphContainerSize()
  /// The self-sizing clock: the latest time the engine ticked the size at.
  private var sizeNow = 0.0
  /// What is shown: its layout, its size, the value (text and style) and the width it wrapped at.
  private var shown: (layout: TorphTextLayout, size: CGSize, key: String, wrap: CGFloat)?
  private var scheduled = false
  private var lastBounds = CGSize.zero

  public override init(frame: CGRect) {
    super.init(frame: frame)
    isOpaque = false
    backgroundColor = .clear
    clipsToBounds = false
    canvas.isUserInteractionEnabled = false
    canvas.backgroundColor = .clear
    addSubview(canvas)
    // Upstream's torph-sr: screen readers get the whole value once; the moving pieces stay silent.
    isAccessibilityElement = true
    accessibilityTraits = .staticText
    engine.driver = self
    engine.onSettle = { [weak self] in
      guard let self, let shown = self.shown else { return }
      self.morphingFrom = nil
      self.showWhole(shown.layout, size: shown.size)
    }
    // A tween's later steps are its own morphs: their start and cancel stay silent.
    engine.onStart = { [weak self] in if self?.stepping != true { self?.onAnimationStart?() } }
    engine.onComplete = { [weak self] in
      guard let self else { return }
      if let t = self.tween, t.next < t.steps.count { return }
      self.tween = nil
      self.onAnimationComplete?()
    }
    engine.onCancel = { [weak self] in if self?.stepping != true { self?.onAnimationCancel?() } }
  }

  public required init?(coder: NSCoder) { fatalError("init(coder:) is not supported") }

  /// Shows `text`, morphing from what is shown (the first value appears without motion). Now.
  public func setText(_ text: String, cursor: Int? = nil) {
    self.text = text
    fromHost = true
    self.cursor = cursor
    render()
  }

  /// Sets everything at once and renders on the next run loop turn, with whatever else changed
  /// meanwhile (a host that sets props, then lays out).
  public func update(text: String, cursor: Int?, style: TorphTextStyle, options: TorphMorphOptions,
                     markStyles: [String: TorphMarkStyle] = [:], numberSymbols: TorphNumberSymbols? = nil) {
    self.text = text
    fromHost = true
    self.cursor = cursor
    self.style = style
    self.options = options
    self.markStyles = markStyles
    self.numberSymbols = numberSymbols
    setNeedsRender()
  }

  /// Testing: holds every morph `ms` after its change on a virtual clock; NaN resumes the live clock.
  public func seek(_ ms: Double) {
    engine.seek(ms)
  }

  /// Testing: what the screen shows around the view (blur ladder included).
  public func snapshot(padding: CGFloat = 0) -> UIImage? {
    guard let window else { return nil }
    let rect = convert(bounds, to: window).insetBy(dx: -padding, dy: -padding)
    let format = UIGraphicsImageRendererFormat()
    format.scale = window.screen.scale
    format.preferredRange = .standard
    return UIGraphicsImageRenderer(size: rect.size, format: format).image { _ in
      window.drawHierarchy(in: CGRect(origin: CGPoint(x: -rect.minX, y: -rect.minY), size: window.bounds.size),
                           afterScreenUpdates: true)
    }
  }

  /// The host is done with the view (React Native: unmounted or recycled).
  public func drop() {
    externalSizing?.forget(self)
  }

  // MARK: Self-sizing

  open override var intrinsicContentSize: CGSize {
    guard externalSizing == nil else { return super.intrinsicContentSize }
    let size = container.sample(atMs: sizeNow)
    return size.width.isNaN ? .zero : size
  }

  open override func sizeThatFits(_ size: CGSize) -> CGSize {
    guard externalSizing == nil else { return super.sizeThatFits(size) }
    return intrinsicContentSize
  }

  open override func layoutSubviews() {
    super.layoutSubviews()
    canvas.frame = bounds
    gradientView?.frame = bounds
    layoutGradient()
    if bounds.size != lastBounds {
      lastBounds = bounds.size
      // A host-sized view lays out at its new size; a self-sized one doesn't depend on its bounds.
      if externalSizing != nil { setNeedsRender() }
    }
  }

  // MARK: Rendering

  private func setNeedsRender() {
    guard !scheduled else { return }
    scheduled = true
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      self.scheduled = false
      self.render()
    }
  }

  private func scale() -> CGFloat { window?.screen.scale ?? traitCollection.displayScale }

  /// The value: text and everything that shapes it. A new wrap width is not a new value: it reflows.
  /// The engine's marks for the value: its runs, and the keys for what shapes and what paints it.
  private func currentMarks() -> TorphMarks {
    let symbols = numberSymbols ?? .of(Locale(identifier: options.locale.isEmpty ? "en" : options.locale))
    let specs = markStyles.sorted { $0.key < $1.key }.map { name, m in
      TorphMarkStyleSpec(name: name, fontFamily: m.fontFamily, fontSize: m.fontSize.map(Double.init) ?? .nan,
                         fontWeight: m.fontWeight.map(Double.init) ?? .nan,
                         letterSpacing: m.letterSpacing.map(Double.init) ?? .nan, color: m.color)
    }
    return TorphMarks(text: text, preset: options.preset, decimal: symbols.decimal, group: symbols.group,
                      styles: specs, baseFontSize: style.fontSize, baseFamily: style.fontFamily,
                      baseWeight: style.fontWeight.map(Double.init) ?? .nan)
  }

  /// Whether the plugin list fills the text (its glyph colours don't show).
  private var filled: Bool {
    options.preset.split(separator: "|").contains { $0 == "fill" || $0.hasPrefix("fill?") }
  }

  private func styled(_ marks: TorphMarks) -> NSAttributedString {
    // Under a fill the glyphs are only its mask: drawn black, as the label draws its masking
    // content, whatever colour the style or marks give them.
    guard filled else { return styler.attributedString(text, style: style, marks: marks) }
    var black = style
    black.color = .black
    let out = NSMutableAttributedString(attributedString: styler.attributedString(text, style: black, marks: marks))
    out.addAttribute(.foregroundColor, value: UIColor.black, range: NSRange(location: 0, length: out.length))
    return out
  }

  /// What paints the value: its colours, unless a fill replaces them.
  private func paintKey(_ marks: TorphMarks) -> String { filled ? "fill" : marks.paintKey }

  /// What paints the value without shaping it: a change here repaints in place.
  private var shownPaint = ""

  /// Same shape, new paint: the text at rest and the pieces still showing this value redraw in the
  /// new colours, with no morph; leaving pieces keep theirs.
  private func repaint(_ marks: TorphMarks) {
    guard let shown else { return }
    shownPaint = paintKey(marks)
    let layout = TorphTextLayout(attributedString: styled(marks), size: shown.size)
    self.shown?.layout = layout
    if !engine.repaint(layout: layout) {
      showWhole(layout, size: shown.size)
    }
  }

  // MARK: Value tweens (C7, countup)

  /// A tween in flight: the destination, its steps, the next one due, and when the first landed on
  /// the renderer's clock (each step is due that long after it).
  private var tween: (destination: String, steps: [(value: String, at: Double)], next: Int, anchor: Double)?
  /// The value the host last asked for, and whether the text now set is a new one from it.
  private var requested: String?
  private var fromHost = false
  /// The value on screen (the last rendered), which mid-tween is a step.
  private var displayed: String?
  /// Testing: what the last tween did as it started, in order ("a11y <text>", "timer <ms>").
  public private(set) var tweenTrace: [String] = []
  /// While a later step (not the host) changes the text: the renderer's start and cancel stay
  /// silent, as upstream's passing() does; the tween completes or cancels once.
  private var stepping = false

  /// A new value from the host: under countup it counts there from what is shown, step by step
  /// (upstream morph() → play()); false: it morphs at once.
  private func beginTween(to destination: String) -> Bool {
    tween = nil
    guard let from = displayed, from != destination, shown != nil else { return false }
    let frames = TorphMorpher.tween(from: from, to: destination, preset: options.preset)
      .compactMap { f -> (value: String, at: Double)? in
        guard let v = f[0] as? String, let at = (f[1] as? NSNumber)?.doubleValue else { return nil }
        return (v, at)
      }
    guard !frames.isEmpty else { return false }
    // The reader hears where it's going first; only then is each step scheduled.
    accessibilityLabel = destination
    tweenTrace = ["a11y \(destination)"] + frames.map { "timer \($0.at)" }
    tween = (destination, frames, 0, .nan)
    return true
  }

  /// Steps due on the renderer's clock at `nowMs`, the last of them shown (each its own morph).
  private func stepTween(nowMs: Double) {
    guard var t = tween, t.next < t.steps.count, !t.anchor.isNaN else { return }
    var due: String?
    while t.next < t.steps.count, t.anchor + t.steps[t.next].at <= nowMs {
      due = t.steps[t.next].value
      t.next += 1
    }
    tween = t
    guard let due else { return }
    // On the next turn, not inside the renderer's frame.
    DispatchQueue.main.async { [weak self] in
      guard let self, self.tween?.destination == t.destination else { return }
      self.stepping = true
      self.text = due
      self.render()
      self.stepping = false
    }
  }

  private func render() {
    if fromHost {
      fromHost = false
      if text != requested {
        requested = text
        if beginTween(to: text), let first = tween?.steps.first {
          // The first step is due at once; the rest on the renderer's clock from it.
          tween?.next = 1
          text = first.value
        }
      }
    }
    accessibilityLabel = tween?.destination ?? text
    let marks = currentMarks()
    let key = text + "\u{0}" + style.key + "\u{0}" + marks.metricKey
    let sameValue = shown?.key == key
    if sameValue, engineConfigured == options, paintKey(marks) != shownPaint {
      repaint(marks)
      return
    }
    let layout: TorphTextLayout
    let size: CGSize
    if let externalSizing {
      // The host's measurement: mid-change the bounds are the eased size, not the new value's.
      size = externalSizing.target(for: self) ?? bounds.size
      guard size.width > 0, size.height > 0 else { return }
      if sameValue, let shown, shown.size == size {
        // A host re-laying out mid-change: nothing that shapes the text changed.
        if engineConfigured == options { return }
        layout = shown.layout
      } else {
        layout = TorphTextLayout(attributedString: styled(marks), size: size)
      }
    } else if sameValue, let shown,
              min(shown.wrap, preferredMaxLayoutWidth) >= shown.size.width {
      // The same value, and neither width wraps it: the same lines (SwiftUI proposes widths often).
      if engineConfigured == options {
        self.shown?.wrap = preferredMaxLayoutWidth
        return
      }
      layout = shown.layout
      size = shown.size
    } else {
      // One pass: wrapped at the width it may take, then sized to whole pixels, as React Native
      // rounds a measurement. The lines are the same in the rounded box, so the layout stays.
      layout = TorphTextLayout(attributedString: styled(marks),
                               size: CGSize(width: preferredMaxLayoutWidth, height: .greatestFiniteMagnitude))
      let s = scale()
      let used = layout.usedSize
      size = CGSize(width: (used.width * s).rounded(.up) / s, height: (used.height * s).rounded(.up) / s)
    }
    let previous = sameValue ? nil : shown.map { Self.lineBox($0.layout, size: $0.size) }
    let side = side(from: displayed ?? "", to: text)
    shown = (layout, size, key, preferredMaxLayoutWidth)
    displayed = text
    shownPaint = paintKey(marks)
    engineConfigured = options
    if engine.show(text: text, layout: layout, size: size, preset: options.preset, fontSize: style.fontSize,
                   durationMs: options.durationMs ?? .nan, ease: options.ease, key: key, locale: options.locale,
                   cursor: cursor, rowKeys: rowKeys(for: text), side: side, disabled: options.disabled,
                   respectReducedMotion: options.respectReducedMotion, debug: options.debug) {
      // The previous value's box counts while some of it is still leaving (the label keeps a string
      // alive through its dying characters).
      if let previous, engine.leaves { morphingFrom = morphingFrom.map { $0.union(previous) } ?? previous }
      canvas.subviews.filter { ($0 as? TorphDrawView)?.drawsAll == true }.forEach { $0.removeFromSuperview() }
    } else {
      morphingFrom = nil
      showWhole(layout, size: size)
    }
    applyFill()
  }

  /// The options the engine last planned with: new options with the same text still re-plan.
  private var engineConfigured: TorphMorphOptions?

  private func showWhole(_ layout: TorphTextLayout, size: CGSize) {
    canvas.subviews.forEach { $0.removeFromSuperview() }
    let v = TorphDrawView(frame: CGRect(origin: .zero, size: size))
    v.layout = layout
    v.drawsAll = true
    canvas.addSubview(v)
    layoutGradient()
  }

  // MARK: Gradient

  /// The fill decoration: a gradient (or one colour, solid) takes the canvas as its mask, the
  /// text's coverage, moving pieces included.
  private func applyFill() {
    let fillColors = engine.fillColors
    if !fillColors.isEmpty {
      let colors = fillColors.count == 1 ? [fillColors[0], fillColors[0]] : fillColors
      if gradientView == nil {
        let g = UIView(frame: bounds)
        g.isUserInteractionEnabled = false
        g.layer.addSublayer(fill)
        canvas.removeFromSuperview()
        g.mask = canvas
        addSubview(g)
        gradientView = g
      }
      fill.colors = colors.map(\.cgColor)
      fill.startPoint = CGPoint(x: 0, y: 0.5)
      fill.endPoint = CGPoint(x: 1, y: 0.5)
      layoutGradient()
    } else if let g = gradientView {
      g.mask = nil
      g.removeFromSuperview()
      gradientView = nil
      addSubview(canvas)
      canvas.frame = bounds
    }
  }

  /// The lines' box, as the text's alignment places it.
  private static func lineBox(_ layout: TorphTextLayout, size: CGSize) -> CGRect {
    let used = layout.usedRect
    return used.isNull || used.isEmpty ? CGRect(origin: .zero, size: size) : used
  }

  /// Across the current value's lines (and the previous value's while a change runs), widened by
  /// 5% each side: reference counting label.boundingRectForContent.
  private func layoutGradient() {
    guard gradientView != nil, let shown else { return }
    var box = Self.lineBox(shown.layout, size: shown.size)
    if let from = morphingFrom { box = box.union(from) }
    box = box.insetBy(dx: -box.width * 0.05, dy: 0)
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    // Tall enough for whatever moves past the line (wheels turning, text rising), as the label's
    // gradient covers its whole drawing inset.
    let height = max(bounds.height, shown.size.height)
    fill.frame = CGRect(x: box.minX, y: -height, width: box.width, height: height * 3)
    CATransaction.commit()
  }
}

extension TorphTextView: TorphSizeDriver {
  func start(atMs startMs: Double, animated: Bool) {
    guard externalSizing == nil, let shown else { return }
    container.begin(withTarget: shown.size, valueKey: shown.key, durationMs: options.durationMs ?? .nan,
                    ease: options.ease, preset: options.preset, startMs: startMs, animate: animated && animatesSize)
    sizeNow = startMs
    invalidateIntrinsicContentSize()
  }

  func tick(startMs: Double, nowMs: Double) {
    if let t = tween, t.next < t.steps.count {
      // The first step's morph started at `startMs`: the clock the rest are due on.
      if t.anchor.isNaN { tween?.anchor = startMs }
      stepTween(nowMs: nowMs)
    }
    if let externalSizing {
      externalSizing.tick(self, startMs: startMs, nowMs: nowMs)
      return
    }
    sizeNow = nowMs
    invalidateIntrinsicContentSize()
  }

  func active(nowMs: Double) -> Bool {
    // Ticking on while a tween has steps to come: they're due on this clock.
    if let t = tween, t.next < t.steps.count { return true }
    if let externalSizing { return externalSizing.active(self, nowMs: nowMs) }
    return container.active(atMs: nowMs)
  }
}

// Main-actor isolated, so safe to hand between isolation domains; Swift doesn't infer it for an open class.
extension TorphTextView: @unchecked Sendable {}
