import Foundation
internal import TorphCoreKit

/// Testing: the ObjC++ → Swift Frame bridge round trip. TorphMorphFrame.debugFrames builds two
/// torph::Frames with every field set by name to a distinct value (frame 1 = frame 0 + 100, its
/// rollDir, bools and phase swapped) through the initializer sampleAtMs uses; this reads each
/// property the renderer reads and checks it holds its own field's value.
enum TorphBridgeTest {
  static func roundTrip(negative: Bool = false) -> String {
    let frames = TorphMorphFrame.debugFramesNegative(negative)
    var bad: [String] = []
    var checked = 0
    if frames.count != 2 { bad.append("count \(frames.count)") }
    for (k, f) in frames.enumerated() {
      let d: Double = k == 0 ? 0 : 100
      let doubles: [(String, Double, Double)] = [
        ("box.x", f.box.minX, 1.25 + d), ("box.y", f.box.minY, 2.25 + d),
        ("box.width", f.box.width, 3.25 + d), ("box.height", f.box.height, 4.25 + d),
        ("opacity", f.opacity, 0.5 + d), ("scale", f.scale, 6.25 + d), ("originX", f.originX, 7.25 + d),
        ("originY", f.originY, 8.25 + d), ("dx", f.dx, 9.25 + d), ("dy", f.dy, 10.25 + d), ("rotate", f.rotate, 11.25 + d),
        ("blur", f.blur, 12.25 + d), ("clipTop", f.clipTop, 0.125 + d), ("clipBottom", f.clipBottom, 0.375 + d),
        ("tint", f.tint, 0.625 + d), ("roll", f.roll, 18.25 + d), ("slotInset", f.slotInset, 22.25 + d),
        ("rollSpacing", f.rollSpacing, -23.25 + d), ("caret", f.caret, 0.875 + d),
        ("rotateX", f.rotateX, 25.25 + d), ("rotateY", f.rotateY, 26.25 + d), ("perspective", f.perspective, 27.25 + d),
        ("turnX", f.turnX, 28.25 + d), ("turnY", f.turnY, 29.25 + d), ("turnZ", f.turnZ, -30.25 + d),
        ("clipSides", f.clipSides, 0.0625 + d),
        ("ma", f.ma, 34.25 + d), ("mb", f.mb, 35.25 + d), ("mc", f.mc, -36.25 + d), ("md", f.md, 37.25 + d),
        ("mOriginX", f.mOriginX, 38.25 + d), ("mOriginY", f.mOriginY, 39.25 + d),
        ("glow", f.glow, 40.25 + d), ("glowAlpha", f.glowAlpha, 0.1875 + d), ("split", f.split, -42.25 + d),
      ]
      for (name, read, wrote) in doubles {
        checked += 1
        if read != wrote { bad.append("frame \(k) \(name): read \(read), wrote \(wrote)") }
      }
      let ints: [(String, Int, Int)] = [
        ("rollFrom", f.rollFrom, 19 + k * 100), ("rollDir", f.rollDir, k == 0 ? -1 : 1),
        ("rollSteps", f.rollSteps, 21 + k * 100), ("phase", f.phase, k == 0 ? 2 : 0),
        ("glyph", f.glyph, 31 + k * 100), ("backfaceHidden", f.backfaceHidden, 33 + k * 100),
      ]
      for (name, read, wrote) in ints {
        checked += 1
        if read != wrote { bad.append("frame \(k) \(name): read \(read), wrote \(wrote)") }
      }
      checked += 3
      if f.slot != (k == 0) { bad.append("frame \(k) slot: read \(f.slot)") }
      if f.feather != (k == 1) { bad.append("frame \(k) feather: read \(f.feather)") }
      if f.identifier != "bridge-\(k)" { bad.append("frame \(k) identifier: read \(f.identifier)") }
    }
    return bad.isEmpty ? "PASS \(checked) fields, 2 frames" : "FAIL \(bad.joined(separator: "; "))"
  }

  nonisolated(unsafe) private static var ran = false

  /// Launched with `-torphBridgeTest YES` (tools/motion-compare/bridge.ts): once per process, the
  /// result to the log (TorphBridge).
  static func runOnce() {
    guard !ran else { return }
    ran = true
    guard UserDefaults.standard.bool(forKey: "torphBridgeTest") else { return }
    // The negative control (-torphBridgeNegative YES): turnX and turnY written swapped; must FAIL.
    let negative = UserDefaults.standard.bool(forKey: "torphBridgeNegative")
    // The unified log cuts a message near 1 KB: a long result goes in numbered parts, joined again
    // by tools/motion-compare/bridge.ts.
    let result = roundTrip(negative: negative)
    let parts = stride(from: 0, to: result.count, by: 600).map { start -> String in
      let a = result.index(result.startIndex, offsetBy: start)
      let b = result.index(a, offsetBy: min(600, result.count - start))
      return String(result[a..<b])
    }
    for (i, part) in parts.enumerated() {
      NSLog("TorphBridge: objc++-swift frame round trip%@ [%d/%d]: %@", negative ? " (negative control)" : "", i + 1, parts.count, part)
    }
  }
}
