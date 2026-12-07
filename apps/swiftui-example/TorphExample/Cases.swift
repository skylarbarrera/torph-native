import Foundation
import UIKit

/// One of upstream torph's test cases: a label, what to look for, and the values it steps through.
struct MorphCase: Decodable, Identifiable, Hashable {
  var label: String
  var description: String
  var values: [String]
  var align: String?
  var locale: String?
  var decimals: Int?

  var id: String { label }

  var textAlign: NSTextAlignment? {
    switch align {
    case "right": .right
    case "center": .center
    case "left": .left
    default: nil
    }
  }
}

/// data/cases.json, generated from the repo's cases/ by scripts/cases.ts.
struct CaseData: Decodable {
  var text: [MorphCase]
  var numbers: [MorphCase]

  static let bundled: CaseData = {
    guard let url = Bundle.main.url(forResource: "cases", withExtension: "json"),
          let data = try? Data(contentsOf: url),
          let cases = try? JSONDecoder().decode(CaseData.self, from: data)
    else { return CaseData(text: [], numbers: []) }
    return cases
  }()
}

/// The plugin and speed every case plays with.
@Observable
final class Settings {
  static let plugins = ["classic", "blur", "slot", "wave", "mask", "odometer", "inflate", "ripple", "roll", "scramble",
                        "stamp", "typewriter"]
  static let speeds: [Double] = [0.25, 0.5, 1, 2]

  var plugin = "classic"
  var speed = 1.0

  /// torph's default 400 ms, scaled by the speed.
  var durationMs: Double { 400 / speed }
}
