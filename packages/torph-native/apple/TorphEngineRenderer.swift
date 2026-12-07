import CoreText
import QuartzCore
import UIKit
internal import TorphCoreKit

/// The ink of `string` as CoreText shapes and draws it in `font`, in font space (y up from the
/// baseline), every glyph at the origin: the font's feature settings applied (fontVariant's
/// tabular figures pick other glyphs, "one.tf" for "1"), where a cmap lookup
/// (CTFontGetGlyphsForCharacters) would measure the default ones. A run in a fallback face is
/// measured in that face. Nil when nothing draws.
func shapedInk(_ font: UIFont, _ string: String) -> CGRect? {
  let line = CTLineCreateWithAttributedString(NSAttributedString(string: string, attributes: [.font: font]))
  var box = CGRect.null
  for run in CTLineGetGlyphRuns(line) as? [CTRun] ?? [] {
    let count = CTRunGetGlyphCount(run)
    guard count > 0 else { continue }
    var glyphs = [CGGlyph](repeating: 0, count: count)
    CTRunGetGlyphs(run, CFRange(location: 0, length: count), &glyphs)
    let attributes = CTRunGetAttributes(run) as NSDictionary
    let face = attributes[kCTFontAttributeName as String].map { $0 as! CTFont } ?? (font as CTFont)
    let ink = CTFontGetBoundingRectsForGlyphs(face, .horizontal, glyphs, nil, count)
    // A blank glyph (a space) still counts, at its origin, as a cmap lookup measured it.
    if !ink.isNull { box = box.union(ink) }
  }
  return box.isNull ? nil : box
}

/// Whoever owns the view's size, on the morph's clock: the view itself (self-sizing) or a host
/// layout (React Native). A change starts it; each frame ticks it until it settles.
@MainActor
protocol TorphSizeDriver: AnyObject {
  func start(atMs startMs: Double, animated: Bool)
  func tick(startMs: Double, nowMs: Double)
  func active(nowMs: Double) -> Bool
}

/// Draws the shared engine's frames: one two-layer view per segment while a morph runs.
/// The outer layer is the slot (layout move, group scale, opacity, line clip); the inner one
/// draws the glyphs and takes the preset's own offset, rotation and clip, as upstream splits
/// a slot from its mover.
@MainActor
final class TorphEngineRenderer {
  private unowned let host: UIView
  /// Upstream's locale (words and numbers, "en" by default): a new one starts a new morpher.
  private var locale = ""
  private let morpher = TorphMorpher(locale: Locale(identifier: "en"))
  // Upstream's callbacks: a morph began, finished (all at rest, the container too), or was cut short.
  var onStart: (() -> Void)?
  var onComplete: (() -> Void)?
  var onCancel: (() -> Void)?
  private var morphing = false
  /// Whether a value was shown before (the first appears without a morph).
  private var hadValue = false
  /// Upstream: a change while disabled draws plain text, so the change after it appears without a morph.
  private var skipNext = false
  private var debug = false
  /// With motion off (or disabled), the container lands at once too.
  private var still = false
  private var preset = ""
  /// C8: neon's glow colour (nil: the text's own) and glitch's split pair (right, left), per look.
  private var glowColor: UIColor?
  private var splitColors: [UIColor] = []
  private var ease = ""
  private var link: CADisplayLink?
  private var pieces: [String: Piece] = [:]
  /// What each shown or leaving segment draws: the layout it was measured in.
  private var sources: [String: (segment: TorphMorphSegment, layout: TorphTextLayout, size: CGSize)] = [:]
  var onSettle: (() -> Void)?
  /// Testing: nan runs live; a number holds every morph that many ms after its change (see seek).
  private var frozenAt = Double.nan
  /// The virtual clock's time of the last change, while frozen, and the text it changed to.
  private var changedAt = 0.0
  /// Testing, script mode (see seekScript): the virtual clock's time at script time 0, or nan.
  private var scriptBase = Double.nan
  /// Testing, script mode: the script's time now, ms.
  private var scriptTime = 0.0
  /// While frozen: the virtual clock's time now. Legacy seek holds each morph `frozenAt` after its
  /// own change; a script holds one clock that every change lands on.
  private var heldAt: Double { scriptBase.isNaN ? changedAt + frozenAt : scriptBase + scriptTime }
  /// Testing, script mode: each drawn piece's phase (0 enter, 1 persist, 2 exit) and opacity.
  private(set) var scriptPhases: [String: (phase: Int, opacity: CGFloat)] = [:]
  /// Testing (script captures): the text last planned.
  private(set) var scriptText = ""
  /// What the running morph was planned for, and when it started (the container's clock).
  private var plannedKey: String?
  private var startedAt = Double.nan
  /// Whether the container still eases; one more tick lands it exactly.
  private var sizing = false
  weak var driver: TorphSizeDriver?

  private func container(at now: Double) {
    guard sizing, !startedAt.isNaN, let driver else {
      sizing = false
      return
    }
    // With motion off the container lands at once too (a host layout can't read the setting).
    let at = still ? startedAt + 1e9 : now
    driver.tick(startMs: startedAt, nowMs: at)
    sizing = driver.active(nowMs: at)
  }

  /// Freezes morphs `ms` after their change on a virtual clock; nan resumes the live clock.
  /// A negative `ms` is script mode: `seek(-1 - t)` holds the script's clock at `t` (seekScript).
  func seek(_ ms: Double) {
    if ms < 0 {
      seekScript(-1 - ms)
      return
    }
    scriptBase = .nan
    let wasFrozen = !frozenAt.isNaN
    frozenAt = ms
    if ms.isNaN {
      if wasFrozen && !pieces.isEmpty {
        stop()
        onSettle?()
      }
      return
    }
    // Held: the live loop must not draw over it.
    link?.invalidate()
    link = nil
    draw(at: changedAt + ms)
  }

  /// Testing, script mode: one virtual clock, held at script time `t` (ms). A change lands at the
  /// script's time now, with no jump, so a second change mid-motion interrupts it exactly as it
  /// would live. The first call starts the script past everything shown so far (at rest at t 0).
  func seekScript(_ t: Double) {
    if scriptBase.isNaN {
      scriptBase = max(changedAt, CACurrentMediaTime() * 1000) + 1e7
      changedAt = scriptBase
      scriptPhases = [:]
      morpher.startScriptClock(at: scriptBase)
    }
    frozenAt = 0
    scriptTime = t
    TorphScriptProbe.register(self)
    link?.invalidate()
    link = nil
    draw(at: heldAt)
  }
  /// Testing, script mode: the view's drawing surface and what each piece draws.
  var scriptHost: UIView { host }
  func scriptPieces() -> [(id: String, text: String, view: UIView)] {
    pieces.compactMap { id, piece -> (id: String, text: String, view: UIView)? in
      guard let source = sources[id] else { return nil }
      // What it shows: its substitute while that is drawn (C6).
      let text = piece.shownSubstitute ?? source.layout.attributedSubstring(with: source.segment.characterRange).string
      return (id, text, piece.outer)
    }
  }
  /// Testing, script mode: a piece's glyphs where they are drawn now, each its character and its
  /// typographic box in the piece's mover (`view`) coordinates; nil for a piece drawing a
  /// substitute (C6), whose glyphs aren't its text's.
  func scriptGlyphs(_ id: String) -> (view: UIView, glyphs: [(text: String, rect: CGRect)])? {
    guard let piece = pieces[id], piece.shownSubstitute == nil, let source = sources[id] else { return nil }
    // The layer moves by whole pixels; the rest of the move (`shift`) is drawn into its bitmap.
    let glyphs = Self.glyphRects(source.layout, source.segment.characterRange)
      .map { (text: $0.text, rect: $0.rect.offsetBy(dx: -piece.padded.minX + piece.shift.x, dy: -piece.padded.minY + piece.shift.y)) }
    return (piece.inner, glyphs)
  }

  /// Testing: each character of `range` (a composed sequence at a time) and its typographic box in
  /// `layout`'s coordinates: its glyph's origin, its shaped advance (features and kerning
  /// attributes applied) and its line's height; line breaks left out. Not TextKit's glyph bounding
  /// rect, which on a line with a fallback face (emoji, Hebrew) spans far past the glyph.
  static func glyphRects(_ layout: TorphTextLayout, _ range: NSRange) -> [(text: String, rect: CGRect)] {
    let styled = layout.attributedSubstring(with: range)
    let string = styled.string as NSString
    var out: [(text: String, rect: CGRect)] = []
    string.enumerateSubstrings(in: NSRange(location: 0, length: string.length), options: .byComposedCharacterSequences) { sub, r, _, _ in
      guard let sub, sub != "\n" else { return }
      let index = range.location + r.location
      let line = layout.lineRect(forCharacterRange: NSRange(location: index, length: r.length))
      guard line != .zero else { return }
      let x = layout.baselinePointForCharacter(at: UInt(index)).x
      let advance = CTLineGetTypographicBounds(CTLineCreateWithAttributedString(styled.attributedSubstring(from: r)), nil, nil, nil)
      out.append((sub, CGRect(x: x, y: line.minY, width: CGFloat(advance), height: line.height)))
    }
    return out
  }
  private(set) var fontSize: CGFloat = 14

  init(host: UIView) {
    self.host = host
    TorphBridgeTest.runOnce()
  }

  /// The larger of `size` and `layout`'s own drawn size: the paragraph a piece drawn from an older
  /// layout may draw in.
  private static func covering(_ size: CGSize, _ layout: TorphTextLayout) -> CGSize {
    let used = layout.usedSize
    return CGSize(width: max(size.width, used.width.rounded(.up)), height: max(size.height, used.height.rounded(.up)))
  }

  /// Matches and plans a change; true while it animates.
  func show(text: String, layout: TorphTextLayout, size: CGSize, preset: String, fontSize: CGFloat,
            durationMs: Double = .nan, ease: String = "", key: String? = nil, locale: String = "",
            cursor: Int? = nil, rowKeys: [String]? = nil, side: String? = nil, disabled: Bool = false, respectReducedMotion: Bool = true,
            debug: Bool = false) -> Bool {
    let key = key ?? text
    self.debug = debug
    if locale != self.locale {
      // Upstream reconfigures and morphs on: the next change reads with the new locale.
      morpher.setLocale(Locale(identifier: locale.isEmpty ? "en" : locale))
      self.locale = locale
    }
    if preset != self.preset {
      if !morpher.setPresetNamed(preset) {
        morpher.setPresetNamed("classic")
      }
      self.preset = preset
      glowColor = morpher.glowColor
      splitColors = morpher.splitColors
    }
    if ease != self.ease {
      if !morpher.setEase(ease) {
        morpher.setEase("")
      }
      self.ease = ease
    }
    morpher.durationMs = !morpher.springDurationMs.isNaN ? morpher.springDurationMs : durationMs.isNaN ? 400 : durationMs
    self.fontSize = fontSize
    morpher.fontSize = fontSize
    // Upstream's gate: disabled, or the system's reduced motion while it's respected, swaps without a morph.
    let stillNow = disabled || (respectReducedMotion && UIAccessibility.isReduceMotionEnabled)
    let reduced = stillNow || (skipNext && key != plannedKey)
    still = reduced
    morpher.reducedMotion = reduced
    // A slot's box: its line grown by the digits' ink reach (upstream's slot clip). The clear a
    // digit slides is upstream's own rule from there (lineClear 0).
    let line = layout.lineRect(forCharacterRange: NSRange(location: 0, length: min(1, (text as NSString).length)))
    let ink = morpher.slotInk.isEmpty ? Self.slotInk : morpher.slotInk
    slotClip = line.height > 0 ? Self.slotClip(font: layout.font(at: 0), ink: ink, line: line.height) : (0, 0)
    morpher.lineClear = 0
    // Leaving slots start where the resting text drew them: upstream's whole CSS pixel (its
    // offsets) is up to half a point off, a visible twitch on the first frame.
    morpher.wholePixelExits = false
    morpher.slotTop = slotClip.top
    morpher.slotBottom = slotClip.bottom
    // Upstream's root takes dir="auto": the paragraph runs the way its first strong character does.
    morpher.rtl = Self.firstStrongIsRTL(text)
    // (a reference counting label)'s prefix: the characters before the first digit (or space), if any.
    let units = Array(text.utf16)
    var end = 0
    while end < units.count, !(units[end] >= 0x30 && units[end] <= 0x39), units[end] != 0x20 { end += 1 }
    prefixEnd = end > 0 && end < units.count ? end : nil
    // The same value again (the view resizing as its container eases re-renders it) is the change
    // already running: planning it again would restart its curve mid-flight.
    if key == plannedKey && (!pieces.isEmpty || link != nil) {
      if !frozenAt.isNaN {
        draw(at: heldAt)
      }
      return !pieces.isEmpty
    }
    let change = key != plannedKey
    plannedKey = key
    scriptText = text
    // Frozen, each change lands long after the last, so the old value is at rest.
    let now: Double
    if frozenAt.isNaN {
      now = CACurrentMediaTime() * 1000
    } else if !scriptBase.isNaN {
      // A script: the change lands on the script's clock as it reads now.
      changedAt = scriptBase + scriptTime
      now = changedAt
    } else {
      // The virtual clock starts past the live one: what was shown before freezing is in its past.
      changedAt = max(changedAt, CACurrentMediaTime() * 1000) + 1e7
      now = changedAt
    }
    morpher.side = side
    let segments = morpher.setText(text, layout: layout, nowMs: now, cursor: cursor ?? -1, rowKeys: rowKeys)
    // C6: substitutes are shaped once per change, as their pieces are made; a piece still on screen
    // (a leaving box) takes this change's list, which starts with the glyph it was left showing.
    substitutes = morpher.substitutes
    for (id, piece) in pieces { piece.resubstitute(substitutes[id] ?? []) }
    let planned = morpher.sample(atMs: now)
    leaves = !reduced && planned.contains { $0.phase == 2 }
    carryReborn(planned)
    if change {
      skipNext = stillNow
      // Upstream's callbacks: only a change that morphs (not the first value, not a still one).
      if !reduced && hadValue {
        if morphing { onCancel?() }
        morphing = true
        onStart?()
      } else if morphing {
        morphing = false
        onCancel?()
      }
      hadValue = true
    }
    // Letters of a split word that leave are drawn from the old layout.
    for letter in morpher.leavingLetters {
      // Clipped to its own (old) paragraph, not the new one: a leaving letter past the new text's
      // width would be cut off.
      sources[letter.identifier] = (letter, letter.layout, Self.covering(size, letter.layout))
    }
    // A run drawn whole that this change reopens: its parts draw from where they sat in it (the
    // previous change's own segments).
    for frame in planned where sources[frame.identifier] == nil {
      if let part = morpher.earlierSegment(withIdentifier: frame.identifier) {
        sources[frame.identifier] = (part, part.layout, Self.covering(size, part.layout))
      }
    }
    live = Set(segments.filter { !$0.lineBreak }.map(\.identifier))
    for segment in segments where !segment.lineBreak {
      sources[segment.identifier] = (segment, layout, size)
      // A persisting segment draws from the new layout from now on.
      pieces.removeValue(forKey: segment.identifier)?.remove()
    }
    // The container eases from this moment too, even if no text moves.
    startedAt = now
    sizing = true
    driver?.start(atMs: now, animated: !reduced)
    if !frozenAt.isNaN {
      // Held: one frame at the frozen time, no display link. Settled there, it is plain text again.
      draw(at: heldAt)
      return !pieces.isEmpty
    }
    draw(at: now)
    if !pieces.isEmpty || sizing {
      start()
    }
    return !pieces.isEmpty
  }

  func stop() {
    link?.invalidate()
    link = nil
    pieces.values.forEach { $0.remove() }
    pieces.removeAll()
  }

  private func start() {
    guard link == nil else { return }
    let link = CADisplayLink(target: Ticker(self), selector: #selector(Ticker.tick))
    link.preferredFrameRateRange = CAFrameRateRange(minimum: 60, maximum: 120, preferred: 120)
    link.add(to: .main, forMode: .common)
    self.link = link
  }

  fileprivate func tick() {
    draw(at: CACurrentMediaTime() * 1000)
  }

  /// C6: the last change's substitutes per box (reveal, lookalike, scramble, flap), by identifier.
  private var substitutes: [String: [String]] = [:]

  private func draw(at now: Double) {
    container(at: now)
    guard !pieces.isEmpty || morpher.active(atMs: now) else {
      if !sizing { halt() }
      return
    }
    let frames = morpher.sample(atMs: now)
    let tintColor = morpher.tintColor
    var seen = Set<String>()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    // Root effects (stamp's shake) move the whole view, not its boxes.
    let shake = morpher.rootOffset(atMs: now)
    host.layer.sublayerTransform = shake == .zero ? CATransform3DIdentity : CATransform3DMakeTranslation(shake.x, shake.y, 0)
    for frame in frames {
      guard let source = sources[frame.identifier] else { continue }
      seen.insert(frame.identifier)
      frameInset = frame.slotInset
      let piece = pieces[frame.identifier] ?? {
        let p = makePiece(source, slot: frame.slot, feather: frame.feather)
        if let texts = substitutes[frame.identifier] { p.substitute(texts, layout: source.layout, at: source.segment.characterRange.location) }
        return p
      }()
      pieces[frame.identifier] = piece
      piece.apply(frame, tint: tintColor, glow: glowColor, split: splitColors)
      if !scriptBase.isNaN { scriptPhases[frame.identifier] = (frame.phase, frame.opacity) }
    }
    if morpher.prefixFade {
      applyPrefixFade(frames)
    }
    CATransaction.commit()
    for (id, piece) in pieces where !seen.contains(id) {
      piece.remove()
      pieces.removeValue(forKey: id)
    }
    sources = sources.filter { seen.contains($0.key) }
    if !morpher.active(atMs: now) {
      // The text is at rest; the display link runs on only while the container still eases.
      host.layer.sublayerTransform = CATransform3DIdentity
      pieces.values.forEach { $0.remove() }
      pieces.removeAll()
      if !sizing { halt() }
      onSettle?()
    }
  }

  /// A leaving box whose ID the change brings back carries on leaving under `id\0xN` (the engine's
  /// rename): it keeps the source and piece it was drawn from, before the arriving one takes `id`.
  private func carryReborn(_ frames: [TorphMorphFrame]) {
    for frame in frames where frame.phase == 2 && sources[frame.identifier] == nil {
      guard let mark = frame.identifier.range(of: "\u{0}x", options: .backwards) else { continue }
      let base = String(frame.identifier[..<mark.lowerBound])
      guard let source = sources[base] else { continue }
      sources[frame.identifier] = source
      if let piece = pieces.removeValue(forKey: base) { pieces[frame.identifier] = piece }
    }
  }

  /// Where the current value's prefix ends (UTF-16), for counter's prefix fade.
  private var prefixEnd: Int?
  /// The fill decoration's colours (empty: none).
  var fillColors: [UIColor] { morpher.fillColors }
  /// The segments the current value shows (not the ones leaving it).
  private var live = Set<String>()

  /// Same shape, new paint: the pieces still showing this value draw from `layout` from now on;
  /// leaving pieces keep the layout they were drawn from. False when nothing is moving (draw the
  /// text whole instead).
  func repaint(layout: TorphTextLayout) -> Bool {
    for id in live {
      guard let source = sources[id] else { continue }
      sources[id] = (source.segment, layout, source.size)
      pieces[id]?.relayout(layout)
    }
    return !pieces.isEmpty
  }
  /// Whether the change last planned has anything leaving (the previous value stays on screen).
  private(set) var leaves = false

  /// reference counting label.drawElements: while the prefix's last character overlaps any
  /// other (arriving, staying or leaving), everything but the prefix is drawn through a mask that
  /// opens from that character's middle over its right half.
  private func applyPrefixFade(_ frames: [TorphMorphFrame]) {
    var last: (piece: Piece, ink: CGRect)?
    var others: [(Piece, CGRect?)] = []
    for frame in frames {
      guard let piece = pieces[frame.identifier] else { continue }
      let ink = piece.currentInk()
      if frame.phase != 2, let end = prefixEnd, piece.characterIndex < end {
        if last == nil || piece.characterIndex > last!.piece.characterIndex, let ink { last = (piece, ink) }
      } else {
        others.append((piece, ink))
      }
    }
    var edge: CGFloat?
    if let last, others.contains(where: { $0.1?.intersects(last.ink) ?? false }) {
      edge = last.ink.minX + last.ink.width / 2
    }
    for (piece, _) in others {
      piece.fade(from: edge, over: (last?.ink.width ?? 0) / 2)
    }
    last?.piece.fade(from: nil, over: 0)
    // The prefix is drawn last, over the rest (as the label draws it, unclipped, on top).
    if let end = prefixEnd {
      for frame in frames where frame.phase != 2 {
        if let piece = pieces[frame.identifier], piece.characterIndex < end, piece.outer.superview === host,
           host.subviews.last !== piece.outer {
          host.bringSubviewToFront(piece.outer)
        }
      }
    }
  }

  private func halt() {
    link?.invalidate()
    link = nil
    // Everything at rest, the container included: upstream's complete.
    if morphing {
      morphing = false
      onComplete?()
    }
  }

  /// How far inside its box the piece being made clips (its frame's slotInset).
  private var frameInset: CGFloat = 1
  /// How far a slot's box reaches past its line, above and below, in points.
  private var slotClip: (top: CGFloat, bottom: CGFloat) = (0, 0)

  /// What a slot holds unless its kind says otherwise (upstream DIGIT_INK).
  private static let slotInk = "0123456789$€£¥%,."

  /// Upstream's slotClip (utils/slot.ts + the slot rule in styles.ts): the digits' ink reach from
  /// the line's centre plus the 0.15em fade band, past half the line, rounded up to whole points.
  private static func slotClip(font: UIFont?, ink slotInk: String, line: CGFloat) -> (top: CGFloat, bottom: CGFloat) {
    guard let font else { return (0, 0) }
    // The glyphs' ink in font space: y up from the baseline (maxY above it, minY below), as
    // shaped with the font's features (tabular figures are other glyphs).
    guard let ink = shapedInk(font, slotInk) else { return (0, 0) }
    // The content area is centred in the line box: its centre sits (ascent - descent) / 2 above the baseline.
    let centre = (font.ascender + font.descender) / 2
    let inkTop = ink.maxY - centre
    let inkBottom = -ink.minY + centre
    let fade = 0.15 * font.pointSize
    func past(_ reach: CGFloat) -> CGFloat { (max(0, fade + reach - line / 2)).rounded(.up) }
    return (past(inkTop), past(inkBottom))
  }

  /// The paragraph direction the browser gives dir="auto": that of the first strong character.
  private static func firstStrongIsRTL(_ text: String) -> Bool {
    for scalar in text.unicodeScalars {
      let v = scalar.value
      // Hebrew, Arabic, Syriac, Thaana, NKo, Samaritan, Mandaic, their presentation forms, and the
      // RTL astral blocks: strong R or AL.
      if (0x0590...0x08FF).contains(v) || (0xFB1D...0xFDFF).contains(v) || (0xFE70...0xFEFF).contains(v)
        || (0x10800...0x10FFF).contains(v) || (0x1E800...0x1EFFF).contains(v) {
        return true
      }
      if scalar.properties.isAlphabetic { return false }
    }
    return false
  }

  /// The box a digit slot clips to: its line grown by the slot padding (the mask's extent).
  private func band(for line: CGRect) -> CGRect {
    CGRect(x: line.minX, y: line.minY - slotClip.top, width: line.width, height: line.height + slotClip.top + slotClip.bottom)
  }

  private func makePiece(_ source: (segment: TorphMorphSegment, layout: TorphTextLayout, size: CGSize), slot: Bool,
                         feather: Bool) -> Piece {
    let scale = host.window?.screen.scale ?? UIScreen.main.scale
    func aligned(_ r: CGRect) -> CGRect {
      let x = (r.minX * scale).rounded(.down) / scale
      let y = (r.minY * scale).rounded(.down) / scale
      return CGRect(x: x, y: y, width: (r.maxX * scale).rounded(.up) / scale - x, height: (r.maxY * scale).rounded(.up) / scale - y)
    }
    let rect = source.segment.rect
    // Ink overhangs the typographic box (italics, accents, antialiasing).
    let padded = aligned(rect.insetBy(dx: -fontSize, dy: -fontSize))
    let outerRect = slot ? aligned(CGRect(x: padded.minX, y: band(for: source.segment.lineRect).minY,
                                          width: padded.width, height: band(for: source.segment.lineRect).height))
                         : padded
    let piece = Piece(rect: rect, outerRect: outerRect, padded: padded, maxBlur: morpher.maxBlurPx, scale: scale)
    if debug {
      // Upstream's debug outline: the box the engine moves.
      piece.outer.layer.borderWidth = 1 / scale
      piece.outer.layer.borderColor = UIColor(red: 1, green: 0.23, blue: 0.19, alpha: 0.63).cgColor
    }
    if slot {
      // Upstream clips a pixel inside the slot's box (clip-path: inset(1px …)) and leaves the
      // inline axis open. Its 0.15em edge fade applies only to a slot marked moving, which a hook
      // returning its motion gets: mask's do; numbers' (classic's digits) return none.
      let h = outerRect.height
      let mask = feather ? CAGradientLayer() : CALayer()
      // Upstream's inset(1px …); odometer's wheels inset(0 …).
      let inset = frameInset
      mask.frame = CGRect(x: -outerRect.width, y: inset, width: outerRect.width * 3, height: max(0, h - 2 * inset))
      if let gradient = mask as? CAGradientLayer {
        let fade = 0.15 * fontSize
        gradient.colors = [UIColor.clear.cgColor, UIColor.black.cgColor, UIColor.black.cgColor, UIColor.clear.cgColor]
        // The ramp spans the whole box; the inset only trims its outermost pixel.
        let f = min(0.5, fade / max(h, 1))
        let start = inset / max(h - 2 * inset, 1)
        gradient.locations = [NSNumber(value: Double(-start)), NSNumber(value: Double(f - start)), NSNumber(value: Double(1 - f + start)), NSNumber(value: Double(1 + start))]
      } else {
        mask.backgroundColor = UIColor.black.cgColor
      }
      piece.outer.layer.mask = mask
      piece.slotMask = (mask, inset, feather ? 0.15 * fontSize : 0)
    }
    piece.glyphs.layout = source.layout
    // typewriter's caret: the text's colour and em where the box starts.
    let index = source.segment.characterRange.location
    if source.segment.characterRange.length > 0 {
      let styled = source.layout.attributedSubstring(with: NSRange(location: index, length: 1))
      if styled.length > 0, let color = styled.attribute(.foregroundColor, at: 0, effectiveRange: nil) as? UIColor {
        piece.caretColor = color
      }
      piece.caretEm = source.layout.font(at: UInt(index))?.pointSize ?? fontSize
    }
    piece.characterIndex = source.segment.characterRange.location
    piece.characterLength = source.segment.characterRange.length
    piece.glyphs.glyphRange = source.segment.glyphRange
    piece.glyphs.contentOrigin = padded.origin
    piece.glyphs.paragraphClip = CGRect(origin: CGPoint(x: -padded.minX, y: -padded.minY), size: source.size)
    host.addSubview(piece.outer)
    return piece
  }

  @MainActor
  final class Piece {
    /// The slot: layout move, group scale, opacity, line clip.
    let outer = UIView()
    /// The mover: the preset's offset, rotation and clip. Holds the sharp glyphs, or their blur.
    let inner = UIView()
    let glyphs = TorphDrawView(frame: .zero)
    let rect: CGRect
    let outerRect: CGRect
    let padded: CGRect
    private let mask = CALayer()
    /// The slot's mask, its inset and its feather (pt); mask's sideways clip (C10) reshapes it.
    var slotMask: (layer: CALayer, inset: CGFloat, feather: CGFloat)?
    private var sides = false
    private let maxBlur: CGFloat
    private let scale: CGFloat

    init(rect: CGRect, outerRect: CGRect, padded: CGRect, maxBlur: CGFloat, scale: CGFloat) {
      self.rect = rect
      self.outerRect = outerRect
      self.padded = padded
      self.maxBlur = maxBlur
      self.scale = scale
      outer.isUserInteractionEnabled = false
      outer.frame = outerRect
      inner.frame = padded.offsetBy(dx: -outerRect.minX, dy: -outerRect.minY)
      glyphs.frame = inner.bounds
      inner.addSubview(glyphs)
      outer.addSubview(inner)
      mask.backgroundColor = UIColor.black.cgColor
    }

    func remove() { outer.removeFromSuperview() }

    /// The same glyphs in new paint: draw from `layout` (same shape) from now on.
    func relayout(_ layout: TorphTextLayout) {
      glyphs.layout = layout
      glyphs.setNeedsDisplay()
      glyphs.layer.displayIfNeeded()
      if let wheel {
        wheel.relayout(layout)
      }
      tintLayer?.removeFromSuperlayer()
      tintLayer = nil
      dropShadows()
      sharp = nil
      blurred = [:]
      shownBlur = -1
    }

    /// trend: the change's colour over the glyphs (a colour layer masked by them), fading back.
    private var tintLayer: CALayer?

    /// The character the piece draws, for a wheel's digits in its style.
    var characterIndex = 0
    var characterLength = 1
    /// odometer: the turning column, drawn in place of the glyphs while a wheel turns.
    private var wheel: WheelView?

    /// typewriter's caret: upstream's `box-shadow: 0.06em 0 0 0 currentColor` on an inline-block
    /// box, whose visible part is a bar 0.06em wide just past the box's right edge, its full
    /// height, in the text's colour; partway (the shadow interpolating from none) that share of
    /// its width and alpha. It moves with the box (the inner layer).
    var caretColor: UIColor = .black
    var caretEm: CGFloat = 14
    private var caretLayer: CALayer?

    private func applyCaret(_ amount: CGFloat) {
      guard amount > 0.001 else {
        caretLayer?.isHidden = true
        return
      }
      let layer = caretLayer ?? {
        let l = CALayer()
        inner.layer.addSublayer(l)
        caretLayer = l
        return l
      }()
      layer.isHidden = false
      let box = rect.offsetBy(dx: -padded.minX, dy: -padded.minY)
      layer.frame = CGRect(x: box.maxX, y: box.minY, width: 0.06 * caretEm * amount, height: box.height)
      var alpha: CGFloat = 0
      caretColor.getRed(nil, green: nil, blue: nil, alpha: &alpha)
      layer.backgroundColor = caretColor.withAlphaComponent(alpha * amount).cgColor
    }

    /// C6: the substitutes (reveal's old character, lookalike's steps, scramble's glyphs, flap's
    /// faces), each a CTLine made once per change (at most 64), drawn in place of the glyphs while a
    /// frame's `glyph` names one: no text layout per frame, one small redraw when it changes.
    private var swap: SwapView?
    private var swapTexts: [String] = []
    /// The substitute while it is shown (testing).
    var shownSubstitute: String? {
      guard let swap, !swap.isHidden, swap.index > 0, swap.index <= swapTexts.count else { return nil }
      return swapTexts[swap.index - 1]
    }
    private var swapLayout: (TorphTextLayout, Int)?
    func resubstitute(_ texts: [String]) {
      guard texts != swapTexts else { return }
      if texts.isEmpty {
        swap?.removeFromSuperview()
        swap = nil
        swapTexts = []
        return
      }
      guard let (layout, index) = swapLayout ?? glyphs.layout.map({ ($0, characterIndex) }) else { return }
      swap?.removeFromSuperview()
      swap = nil
      substitute(texts, layout: layout, at: index)
    }
    func substitute(_ texts: [String], layout: TorphTextLayout, at index: Int) {
      swapLayout = (layout, index)
      let styled = layout.attributedSubstring(with: NSRange(location: index, length: 1))
      guard styled.length > 0 else { return }
      let attributes = styled.attributes(at: 0, effectiveRange: nil)
      let view = SwapView(frame: glyphs.frame)
      swapTexts = Array(texts.prefix(64))
      view.lines = swapTexts.map { CTLineCreateWithAttributedString(NSAttributedString(string: $0, attributes: attributes)) }
      view.baseline = layout.baselinePointForCharacter(at: UInt(index))
      view.contentOrigin = glyphs.contentOrigin ?? .zero
      view.isHidden = true
      inner.addSubview(view)
      swap = view
    }

    func apply(_ f: TorphMorphFrame, tint color: UIColor?, glow glowColor: UIColor? = nil, split splitColors: [UIColor] = []) {
      applyTint(f.tint, color)
      applyRoll(f)
      applyCaret(f.caret)
      applyGlow(f.glow, f.glowAlpha, glowColor)
      applySplit(f.split, splitColors)
      // The frame's order: the layout move, then a scale about the frame's origin (given where the
      // box has moved to). The layer scales about its centre first and translates after, so the
      // move is scaled too: p' = o + s·(p + move − o).
      let s = f.scale
      var tx = s * (f.box.minX - rect.minX) + (1 - s) * (f.originX - outerRect.midX)
      var ty = s * (f.box.minY - rect.minY) + (1 - s) * (f.originY - outerRect.midY)
      if s == 1 {
        // The layer moves by whole device pixels; the rest is drawn into its bitmap, so the glyphs
        // land where CoreGraphics would put them drawn in place (as UIKit text drawn at a fractional
        // origin), not resampled between pixels.
        travel = CGPoint(x: tx, y: ty)
        let wholeX = (tx * scale).rounded(.down) / scale, wholeY = (ty * scale).rounded(.down) / scale
        subpixel(CGPoint(x: tx - wholeX, y: ty - wholeY))
        tx = wholeX
        ty = wholeY
      }
      outer.layer.transform = s == 1 ? CATransform3DMakeTranslation(tx, ty, 0)
        : CATransform3DScale(CATransform3DMakeTranslation(tx, ty, 0), s, s, 1)
      outer.layer.opacity = Float(f.opacity)
      if f.rotateX != 0 || f.rotateY != 0 {
        // C5: CSS's `perspective(d) translate(dx, dy) rotateX rotateY` about the turn's origin, which
        // is relative to the layer's anchor (the inner view's centre, moved by the outer's travel).
        inner.layer.transform = Self.turn(f, origin: CGPoint(x: f.turnX - padded.midX - tx, y: f.turnY - padded.midY - ty))
      } else if f.ma != 1 || f.mb != 0 || f.mc != 0 || f.md != 1 {
        // C5: a 2D linear part (smoke's skew, squash's uneven scale and lean) about its origin, inside
        // the offset, relative to the layer's anchor as the turn's origin is. Skipped at identity.
        inner.layer.transform = Self.linear(f, origin: CGPoint(x: f.mOriginX - padded.midX - tx, y: f.mOriginY - padded.midY - ty))
      } else {
        inner.layer.transform = CATransform3DRotate(CATransform3DMakeTranslation(f.dx, f.dy, 0), f.rotate * .pi / 180, 0, 0, 1)
      }
      applySides(f.clipSides > 0.5)
      // C5: backface-visibility: hidden, turned past edge-on.
      let back = f.backfaceHidden == 1 && cos(f.rotateX * .pi / 180) * cos(f.rotateY * .pi / 180) < 0
      if inner.isHidden != back { inner.isHidden = back }
      if f.clipTop > 0 || f.clipBottom > 0 {
        // Inset from the text box, in the glyphs' own (moving) coordinates.
        let box = rect.offsetBy(dx: -padded.minX, dy: -padded.minY)
        let top = box.minY + f.clipTop * box.height
        let bottom = box.maxY - f.clipBottom * box.height
        mask.frame = CGRect(x: 0, y: top, width: padded.width, height: max(0, bottom - top))
        if inner.layer.mask == nil { inner.layer.mask = mask }
      } else if inner.layer.mask != nil {
        inner.layer.mask = nil
      }
      applyBlur(f.blur)
      // C6: the substitute in place of the glyphs until the half-turn (after blur and tint, which
      // set the glyphs' visibility each frame).
      if let swap {
        let on = f.glyph > 0
        if on, swap.index != f.glyph {
          swap.index = f.glyph
          swap.setNeedsDisplay()
          swap.layer.displayIfNeeded()
        }
        if swap.isHidden == on { swap.isHidden = !on }
        if on { glyphs.isHidden = true }
      }
    }

    /// C5: T(dx, dy)·T(o)·L·T(−o), L the frame's CSS matrix(ma, mb, mc, md), as CoreAnimation's
    /// row-vector matrix. Scalars only.
    static func linear(_ f: TorphMorphFrame, origin o: CGPoint) -> CATransform3D {
      var t = CATransform3DIdentity
      t.m11 = f.ma; t.m12 = f.mb
      t.m21 = f.mc; t.m22 = f.md
      t.m41 = f.dx + o.x - (f.ma * o.x + f.mc * o.y)
      t.m42 = f.dy + o.y - (f.mb * o.x + f.md * o.y)
      return t
    }

    /// M = T(o)·P·T(dx, dy)·Rx·Ry·T(−o) (column vectors, CSS's order), as CoreAnimation's row-vector
    /// matrix (its transpose). P: w = 1 − z/d, m34 = −1/d.
    static func turn(_ f: TorphMorphFrame, origin: CGPoint) -> CATransform3D {
      // Scalars only: no allocation per frame.
      let a = f.rotateX * .pi / 180, b = f.rotateY * .pi / 180
      let ca = cos(a), sa = sin(a), cb = cos(b), sb = sin(b)
      // R = Rx·Ry, rows.
      let r00 = cb, r01: CGFloat = 0, r02 = sb
      let r10 = sa * sb, r11 = ca, r12 = -sa * cb
      let r20 = -ca * sb, r21 = sa, r22 = ca * cb
      let ox = origin.x, oy = origin.y, oz = f.turnZ
      // N = T(dx, dy)·R·T(−o): [R | b].
      let b0 = f.dx - (r00 * ox + r01 * oy + r02 * oz)
      let b1 = f.dy - (r10 * ox + r11 * oy + r12 * oz)
      let b2 = -(r20 * ox + r21 * oy + r22 * oz)
      let k: CGFloat = f.perspective > 0 ? 1 / f.perspective : 0
      // P·N's last row, then T(o) adds o·w to rows 0–2.
      let w0 = -k * r20, w1 = -k * r21, w2 = -k * r22, w3 = 1 - k * b2
      var t = CATransform3DIdentity
      t.m11 = r00 + ox * w0; t.m21 = r01 + ox * w1; t.m31 = r02 + ox * w2; t.m41 = b0 + ox * w3
      t.m12 = r10 + oy * w0; t.m22 = r11 + oy * w1; t.m32 = r12 + oy * w2; t.m42 = b1 + oy * w3
      t.m13 = r20 + oz * w0; t.m23 = r21 + oz * w1; t.m33 = r22 + oz * w2; t.m43 = b2 + oz * w3
      t.m14 = w0; t.m24 = w1; t.m34 = w2; t.m44 = w3
      return t
    }

    /// C10: mask's sideways clip, the box's own four edges (inset(0 0 0 0)) instead of the slot's
    /// inset(1px −100vw); the feather's ramp still spans the box.
    private var tileMask: CALayer?
    private func applySides(_ on: Bool) {
      guard on != sides else { return }
      guard let (layer, inset, feather) = slotMask else {
        // Not a slot (flap's tile): clipped at its own box, clip-path inset(0).
        sides = on
        if on {
          let mask = tileMask ?? CALayer()
          mask.backgroundColor = UIColor.black.cgColor
          mask.frame = rect.offsetBy(dx: -outerRect.minX, dy: -outerRect.minY)
          tileMask = mask
          outer.layer.mask = mask
        } else if let tileMask, outer.layer.mask === tileMask {
          outer.layer.mask = nil
        }
        return
      }
      sides = on
      let h = outerRect.height
      let clip = on ? 0 : inset
      let box = rect.offsetBy(dx: -outerRect.minX, dy: 0)
      layer.frame = on ? CGRect(x: box.minX, y: 0, width: box.width, height: h)
        : CGRect(x: -outerRect.width, y: inset, width: outerRect.width * 3, height: max(0, h - 2 * inset))
      if let gradient = layer as? CAGradientLayer {
        let f = min(0.5, feather / max(h, 1))
        let start = clip / max(h - 2 * clip, 1)
        gradient.locations = [NSNumber(value: Double(-start)), NSNumber(value: Double(f - start)), NSNumber(value: Double(1 - f + start)), NSNumber(value: Double(1 + start))]
      }
    }

    /// The fraction of a pixel the glyphs are drawn shifted by inside the piece.
    private(set) var shift = CGPoint.zero
    /// How far the layout move has carried the piece from its place, in points.
    private var travel = CGPoint.zero
    private var edgeMask: CAGradientLayer?

    /// Its glyphs' ink where it is now, in the host's coordinates.
    func currentInk() -> CGRect? {
      guard let layout = glyphs.layout else { return nil }
      var box = CGRect.null
      for i in 0..<characterLength {
        let index = characterIndex + i
        let char = layout.attributedSubstring(with: NSRange(location: index, length: 1)).string
        // As drawn: shaped with the font's features (tabular figures), not looked up by cmap.
        guard let font = layout.font(at: UInt(index)), !char.isEmpty, let ink = shapedInk(font, char) else { continue }
        let at = layout.baselinePointForCharacter(at: UInt(index))
        box = box.union(CGRect(x: at.x + ink.minX, y: at.y - ink.maxY, width: ink.width, height: ink.height))
      }
      return box.isNull ? nil : box.offsetBy(dx: travel.x, dy: travel.y)
    }

    /// Drawn only right of `edge` (host x), opening over `width`; nil: unmasked.
    func fade(from edge: CGFloat?, over width: CGFloat) {
      guard let edge else {
        if let edgeMask, outer.layer.mask === edgeMask { outer.layer.mask = nil }
        return
      }
      let mask = edgeMask ?? CAGradientLayer()
      edgeMask = mask
      // The outer view's own coordinates: its frame, moved by the whole-pixel part of the travel.
      let origin = outerRect.minX + outer.layer.transform.m41
      // Sized to the piece (a mask far past it would exceed the GPU's texture limits): clear left of
      // the edge, opening over `width`, opaque from there to the piece's right side.
      let bounds = outer.bounds
      let left = min(max(edge - origin, bounds.minX), bounds.maxX)
      let ramp = max(width, 0.001)
      let span = max(bounds.maxX - (edge - origin), ramp)
      mask.colors = [UIColor.clear.cgColor, UIColor.black.cgColor, UIColor.black.cgColor]
      mask.locations = [0, NSNumber(value: Double(ramp / span)), 1]
      mask.startPoint = CGPoint(x: 0, y: 0.5)
      mask.endPoint = CGPoint(x: 1, y: 0.5)
      _ = left
      mask.frame = CGRect(x: edge - origin, y: bounds.minY, width: span, height: bounds.height)
      if outer.layer.mask !== mask { outer.layer.mask = mask }
    }
    private func subpixel(_ d: CGPoint) {
      guard abs(d.x - shift.x) > 0.001 || abs(d.y - shift.y) > 0.001 else { return }
      shift = d
      let at = CGPoint(x: padded.minX - d.x, y: padded.minY - d.y)
      glyphs.contentOrigin = at
      glyphs.setNeedsDisplay()
      glyphs.layer.displayIfNeeded()
      if let wheel {
        wheel.origin = at
        wheel.updateWindow()
        wheel.setNeedsDisplay()
        wheel.layer.displayIfNeeded()
      }
    }

    private func applyRoll(_ f: TorphMorphFrame) {
      guard f.rollSteps > 0, let layout = glyphs.layout else {
        if let wheel, !wheel.isHidden {
          wheel.isHidden = true
          glyphs.isHidden = false
        }
        return
      }
      if wheel == nil {
        let w = WheelView(frame: glyphs.frame)
        w.layout = layout
        w.characterIndex = characterIndex
        w.origin = CGPoint(x: padded.minX - shift.x, y: padded.minY - shift.y)
        w.line = rect.height
        inner.addSubview(w)
        wheel = w
      }
      guard let wheel else { return }
      wheel.isHidden = false
      glyphs.isHidden = true
      if wheel.roll != f.roll || wheel.from != f.rollFrom || wheel.dir != f.rollDir || wheel.steps != f.rollSteps
        || wheel.spacing != f.rollSpacing {
        wheel.roll = f.roll
        wheel.from = f.rollFrom
        wheel.dir = f.rollDir
        wheel.steps = f.rollSteps
        wheel.spacing = f.rollSpacing
        wheel.updateWindow()
        wheel.setNeedsDisplay()
        // Drawn now: under a gradient the canvas is a mask, and nothing in a mask redraws on its own.
        wheel.layer.displayIfNeeded()
      }
    }

    /// trend: whether the glyphs are drawn in the mixed colour (the tint layer) instead of their own.
    private var tinting = false

    private func applyTint(_ amount: CGFloat, _ color: UIColor?) {
      guard let color, amount > 0.002 else {
        tintLayer?.opacity = 0
        tinting = false
        return
      }
      if tintLayer == nil {
        let format = UIGraphicsImageRendererFormat()
        format.scale = scale
        format.opaque = false
        let shape = UIGraphicsImageRenderer(bounds: glyphs.bounds, format: format).image { _ in
          glyphs.draw(glyphs.bounds)
        }
        let mask = CALayer()
        mask.contents = shape.cgImage
        mask.contentsScale = scale
        mask.frame = CGRect(origin: .zero, size: glyphs.bounds.size)
        let layer = CALayer()
        layer.frame = glyphs.frame
        layer.mask = mask
        inner.layer.addSublayer(layer)
        tintLayer = layer
      }
      // CSS animates the text's colour itself: per channel, `amount` of the way from the text's own
      // colour to the tint, and draws the glyphs once in it. So the glyphs' shape is filled with the
      // mix and the own-colour glyphs hidden (a tint laid over them would darken every antialiased edge).
      tintLayer?.backgroundColor = Self.mix(textColor, color, amount).cgColor
      tintLayer?.opacity = 1
      tinting = true
      glyphs.isHidden = true
    }

    /// The glyphs' own colour (the first character's).
    private var textColor: UIColor {
      guard let layout = glyphs.layout, characterLength > 0 else { return .black }
      let run = layout.attributedSubstring(with: NSRange(location: characterIndex, length: 1))
      return run.length > 0 ? (run.attribute(.foregroundColor, at: 0, effectiveRange: nil) as? UIColor ?? .black) : .black
    }

    /// Per channel in sRGB, premultiplied, as CSS interpolates a colour.
    static func mix(_ a: UIColor, _ b: UIColor, _ t: CGFloat) -> UIColor {
      var (ar, ag, ab, aa) = (CGFloat(0), CGFloat(0), CGFloat(0), CGFloat(0))
      var (br, bg, bb, ba) = (CGFloat(0), CGFloat(0), CGFloat(0), CGFloat(0))
      a.getRed(&ar, green: &ag, blue: &ab, alpha: &aa)
      b.getRed(&br, green: &bg, blue: &bb, alpha: &ba)
      let alpha = aa + (ba - aa) * t
      guard alpha > 0 else { return .clear }
      let channel = { (x: CGFloat, y: CGFloat) in (x * aa + (y * ba - x * aa) * t) / alpha }
      return UIColor(red: channel(ar, br), green: channel(ag, bg), blue: channel(ab, bb), alpha: alpha)
    }

    private func applyBlur(_ blur: CGFloat) {
      guard maxBlur > 0, blur > 0.05 else {
        // A turning wheel draws its column in their place; trend's mix draws them in its colour.
        glyphs.isHidden = (wheel.map { !$0.isHidden } ?? false) || tinting
        blurLayer?.isHidden = true
        return
      }
      // CSS blur(r) is a Gaussian with σ = r. Each quarter point of σ is blurred once (from the
      // sharp glyphs, kept for the piece's life) and shown alone: no cross-fade between two radii,
      // which loses ink wherever both are opaque.
      let quantum = Int((blur * 4).rounded())
      if sharp == nil {
        let format = UIGraphicsImageRendererFormat()
        format.scale = scale
        format.opaque = false
        sharp = UIGraphicsImageRenderer(bounds: glyphs.bounds, format: format).image { _ in
          glyphs.draw(glyphs.bounds)
        }.cgImage
      }
      guard let sharp else { return }
      if blurLayer == nil {
        let layer = CALayer()
        layer.magnificationFilter = .linear
        layer.frame = glyphs.frame
        inner.layer.addSublayer(layer)
        blurLayer = layer
      }
      if quantum != shownBlur, let layer = blurLayer {
        let image = blurred[quantum] ?? TorphBlur.blurred(sharp, sigmaPx: CGFloat(quantum) / 4 * scale)
        if let image {
          blurred[quantum] = image
          layer.contents = image
          layer.contentsScale = CGFloat(image.width) / glyphs.bounds.width
        }
        shownBlur = quantum
      }
      glyphs.isHidden = true
      blurLayer?.isHidden = false
    }

    // C8, upstream's text-shadow, as layers under the glyphs: each a colour masked by the glyphs'
    // shape (drawn once per piece), or by a blur of it per quarter point of σ (made once each):
    // a frame only moves layers, sets an opacity, or swaps in a made image.
    /// The glyphs' shape, as drawn when it was taken (its subpixel shift then).
    private var shape: (image: CGImage, shift: CGPoint)?
    private func glyphShape() -> (image: CGImage, shift: CGPoint)? {
      if let shape { return shape }
      let format = UIGraphicsImageRendererFormat()
      format.scale = scale
      format.opaque = false
      guard let image = UIGraphicsImageRenderer(bounds: glyphs.bounds, format: format).image(actions: { _ in
        glyphs.draw(glyphs.bounds)
      }).cgImage else { return nil }
      shape = (image, shift)
      return shape
    }
    private func shadowLayer(_ image: CGImage, color: UIColor) -> CALayer {
      let mask = CALayer()
      mask.contents = image
      mask.frame = CGRect(origin: .zero, size: glyphs.bounds.size)
      let layer = CALayer()
      layer.frame = glyphs.frame
      layer.mask = mask
      layer.backgroundColor = color.cgColor
      // Under the glyphs (and under any blur, tint or substitute drawn in their place).
      inner.layer.insertSublayer(layer, at: 0)
      return layer
    }
    /// The glyphs' place now, against the shape's: the copies follow a new subpixel shift.
    private func shapeCentre(_ dx: CGFloat) -> CGPoint {
      let moved = shape.map { CGPoint(x: shift.x - $0.shift.x, y: shift.y - $0.shift.y) } ?? .zero
      return CGPoint(x: glyphs.frame.midX + dx + moved.x, y: glyphs.frame.midY + moved.y)
    }

    /// glitch: `split` points right in the first colour and left in the second (text-shadow
    /// `±split 0` in each: copies of the glyphs in that colour, unblurred). The box's clips apply.
    private var splitLayers: [CALayer] = []
    private func applySplit(_ split: CGFloat, _ colors: [UIColor]) {
      guard split != 0, colors.count == 2 else {
        for layer in splitLayers where !layer.isHidden { layer.isHidden = true }
        return
      }
      if splitLayers.isEmpty {
        guard let (image, _) = glyphShape() else { return }
        // Each goes in lowest: the left copy (last in CSS's list) ends under the right one.
        splitLayers = [shadowLayer(image, color: colors[0]), shadowLayer(image, color: colors[1])]
      }
      splitLayers[0].position = shapeCentre(split)
      splitLayers[1].position = shapeCentre(-split)
      for layer in splitLayers where layer.isHidden { layer.isHidden = false }
    }

    /// neon: `text-shadow: 0 0 r c, 0 0 4r c` (r = glow, c the glow colour, else the text's), at
    /// `alpha`: two copies blurred σ = r/2 and 2r (a CSS shadow's blur radius is 2σ).
    private var glowLayers: [CALayer] = []
    private var shownGlow: [Int] = [-1, -1]
    private var glowImages: [Int: CGImage] = [:]
    private func applyGlow(_ glow: CGFloat, _ alpha: CGFloat, _ color: UIColor?) {
      guard glow > 0, alpha > 0 else {
        for layer in glowLayers where !layer.isHidden { layer.isHidden = true }
        return
      }
      if glowLayers.isEmpty {
        guard let (image, _) = glyphShape() else { return }
        let c = color ?? textColor
        // Each goes in lowest: the outer (4r, last in CSS's list) ends under the inner one.
        glowLayers = [shadowLayer(image, color: c), shadowLayer(image, color: c)]
      }
      guard let (image, _) = shape else { return }
      for (k, radius) in [glow, 4 * glow].enumerated() {
        let layer = glowLayers[k]
        // σ = r/2, by quarter point.
        let quantum = Int((radius / 2 * 4).rounded())
        if quantum != shownGlow[k] {
          let blurred = glowImages[quantum] ?? TorphBlur.blurred(image, sigmaPx: CGFloat(quantum) / 4 * scale)
          if let blurred {
            // Bounded: a glow easing to none passes through many radii.
            if glowImages.count > 32 { glowImages.removeAll() }
            glowImages[quantum] = blurred
            layer.mask?.contents = blurred
          }
          shownGlow[k] = quantum
        }
        layer.position = shapeCentre(0)
        if layer.opacity != Float(alpha) { layer.opacity = Float(alpha) }
        if layer.isHidden { layer.isHidden = false }
      }
    }
    private func dropShadows() {
      (splitLayers + glowLayers).forEach { $0.removeFromSuperlayer() }
      splitLayers = []
      glowLayers = []
      shownGlow = [-1, -1]
      glowImages = [:]
      shape = nil
    }

    private var sharp: CGImage?
    private var blurLayer: CALayer?
    private var blurred: [Int: CGImage] = [:]
    private var shownBlur = -1
  }

  /// A turning wheel: the digits from `from`, one per line (or `pitch`), `roll` of them turned, each
  /// drawn in its character's own style at its place (a one-digit layout, baseline on the line's).
  /// With a `fade`, it shows through its digit's ink grown that far above and below, the band
  /// fading out (counter: (a reference counting label)'s gradient mask).
  /// C6: one substitute string, drawn where its box's first character sits.
  final class SwapView: UIView {
    var lines: [CTLine] = []
    var index = 0
    var baseline = CGPoint.zero
    var contentOrigin: CGPoint = .zero
    override init(frame: CGRect) {
      super.init(frame: frame)
      isOpaque = false
      backgroundColor = .clear
      isUserInteractionEnabled = false
    }
    required init?(coder: NSCoder) { fatalError() }
    override func draw(_ rect: CGRect) {
      guard index > 0, index <= lines.count, let c = UIGraphicsGetCurrentContext() else { return }
      c.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
      c.textPosition = CGPoint(x: baseline.x - contentOrigin.x, y: baseline.y - contentOrigin.y)
      CTLineDraw(lines[index - 1], c)
    }
  }

  final class WheelView: UIView {
    var layout: TorphTextLayout?
    var characterIndex = 0
    var origin = CGPoint.zero
    var line: CGFloat = 0
    var roll: CGFloat = 0
    var from = 0, dir = 1, steps = 0
    /// Frame.rollSpacing: 0, one line per digit; else the gap as a share of the cap height, signed.
    var spacing: CGFloat = 0
    /// (a reference counting label): a cap height plus a gap of ceil(0.66 cap) per digit,
    /// seen through the ink grown by the gap less a pixel (0.8 of a gap past 30). In its own font.
    private var metrics: (pitch: CGFloat, fade: CGFloat) {
      guard spacing != 0, let (one, _) = digit(0), let font = one.font(at: 0) else { return (0, 0) }
      let gap = (font.capHeight * abs(spacing)).rounded(.up)
      let pitch = font.capHeight + gap
      return (spacing < 0 ? -pitch : pitch, gap > 30 ? (gap * 0.8).rounded(.down) : gap - 1)
    }
    private var pitch: CGFloat { metrics.pitch }
    private var fade: CGFloat { metrics.fade }

    /// A digit's ink box at the wheel's resting place, in this view's coordinates.
    private func ink(_ d: Int) -> CGRect? {
      guard let layout, let (one, _) = digit(d), let font = one.font(at: 0) else { return nil }
      // The digit as the wheel draws it: shaped with the font's features (tabular figures).
      guard let box = shapedInk(font, String(d)) else { return nil }
      let at = layout.baselinePointForCharacter(at: UInt(characterIndex))
      return CGRect(x: at.x - origin.x + box.minX, y: at.y - origin.y - box.maxY, width: box.width, height: box.height)
    }

    /// The window: the new digit's ink (rolling by digit), or the old digit's easing into the new
    /// one's as the wheel turns (rolling with the value), grown by the fade band; nil: no fade.
    private var windowRect: CGRect? {
      guard fade > 0 else { return nil }
      let to = ((from + dir * steps) % 10 + 10) % 10
      guard let end = ink(to) else { return nil }
      var box = end
      if pitch > 0, steps > 0, let start = ink(from) {
        let p = roll / CGFloat(steps)
        box = CGRect(x: start.minX + (end.minX - start.minX) * p, y: start.minY + (end.minY - start.minY) * p,
                     width: start.width + (end.width - start.width) * p, height: start.height + (end.height - start.height) * p)
      }
      return box.insetBy(dx: -box.width / 2, dy: -fade)
    }

    /// The fade, as the label rasters it (a reference counting label): black, clear to
    /// opaque over `fade` at the top and bottom, opaque between; drawn as a clip, so it also works
    /// where the whole text is itself a mask (a gradient fill). Kept for the turn: a window that
    /// moves stretches the one raster, as the label's directional wheel does.
    private var raster: (key: String, image: CGImage)?
    private func fadeImage(size: CGSize) -> CGImage? {
      let key = "\(from) \(dir) \(steps) \(spacing)"
      if let raster, raster.key == key { return raster.image }
      let format = UIGraphicsImageRendererFormat()
      format.scale = self.window?.screen.scale ?? UIScreen.main.scale
      format.opaque = false
      format.preferredRange = .standard
      let colors = [UIColor.black.withAlphaComponent(0).cgColor, UIColor.black.cgColor] as CFArray
      guard let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: nil) else { return nil }
      let image = UIGraphicsImageRenderer(size: size, format: format).image { ctx in
        let c = ctx.cgContext
        c.drawLinearGradient(gradient, start: .zero, end: CGPoint(x: 0, y: fade), options: [])
        c.drawLinearGradient(gradient, start: CGPoint(x: 0, y: size.height), end: CGPoint(x: 0, y: size.height - fade), options: [])
        c.setFillColor(gray: 1, alpha: 1)
        c.fill(CGRect(x: 0, y: fade, width: size.width, height: size.height - 2 * fade))
      }.cgImage
      if let image { raster = (key, image) }
      return image
    }

    /// The window moved: redraw.
    func updateWindow() {
      setNeedsDisplay()
    }
    private var digits: [Int: (TorphTextLayout, CGPoint)] = [:]

    /// The same digits in new paint.
    func relayout(_ layout: TorphTextLayout) {
      self.layout = layout
      digits = [:]
      setNeedsDisplay()
      self.layer.displayIfNeeded()
    }

    override init(frame: CGRect) {
      super.init(frame: frame)
      isOpaque = false
      backgroundColor = .clear
      isUserInteractionEnabled = false
    }

    required init?(coder: NSCoder) { fatalError() }

    private func digit(_ d: Int) -> (TorphTextLayout, CGPoint)? {
      if let cached = digits[d] { return cached }
      guard let layout else { return nil }
      let style = layout.attributedSubstring(with: NSRange(location: characterIndex, length: 1))
      let string = NSMutableAttributedString(attributedString: style)
      string.replaceCharacters(in: NSRange(location: 0, length: string.length), with: String(d))
      let one = TorphTextLayout(attributedString: string, size: CGSize(width: 10_000, height: 10_000))
      // Its own baseline onto the full layout's, where the character sits.
      let at = layout.baselinePointForCharacter(at: UInt(characterIndex))
      let own = one.baselinePointForCharacter(at: 0)
      let entry = (one, CGPoint(x: at.x - own.x, y: at.y - own.y))
      digits[d] = entry
      return entry
    }

    override func draw(_ rect: CGRect) {
      let first = Int(roll.rounded(.down))
      let step = pitch != 0 ? pitch : line
      // A faded window reaches past one pitch: the digits either side may show.
      let lo = fade > 0 ? max(0, first - 1) : first
      let hi = fade > 0 ? min(steps, first + 2) : min(first + 1, steps)
      let context = UIGraphicsGetCurrentContext()
      if let window = windowRect, let context {
        guard let image = fadeImage(size: window.size) else { return }
        context.saveGState()
        // As the label clips (the raster is symmetric, so UIKit's flip doesn't show).
        context.clip(to: window, mask: image)
      }
      let clipped = windowRect != nil
      defer { if clipped { context?.restoreGState() } }
      for k in lo...hi {
        let d = ((from + dir * k) % 10 + 10) % 10
        guard let (one, offset) = digit(d) else { continue }
        let dy = CGFloat(dir) * (CGFloat(k) - roll) * step
        one.drawAll(at: CGPoint(x: offset.x - origin.x, y: offset.y - origin.y + dy))
      }
    }
  }

  /// CADisplayLink retains its target; this keeps the renderer free to go.
  private final class Ticker: NSObject {
    weak var renderer: TorphEngineRenderer?
    init(_ renderer: TorphEngineRenderer) { self.renderer = renderer }
    @objc func tick() {
      // The display link runs on the main run loop.
      let renderer = self.renderer
      MainActor.assumeIsolated { renderer?.tick() }
    }
  }
}
