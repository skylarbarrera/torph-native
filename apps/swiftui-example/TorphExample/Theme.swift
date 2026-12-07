import SwiftUI
import UIKit

/// torph.dev's testbench, in light: Inter, quiet greys, hairlines.
enum Theme {
  static let background = Color.white
  static let surface = Color(white: 0.97)
  static let line = Color(white: 0.91)
  static let primary = Color(white: 0.07)
  static let secondary = Color(white: 0.42)
  static let tertiary = Color(white: 0.64)

  static func inter(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
    let name = switch weight {
    case .semibold, .bold: "Inter-SemiBold"
    case .medium: "Inter-Medium"
    default: "Inter-Regular"
    }
    return .custom(name, size: size)
  }
}

/// A row of choices, the selected one filled.
struct Chips<Value: Hashable>: View {
  var values: [Value]
  @Binding var selection: Value
  var title: (Value) -> String

  var body: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 6) {
        ForEach(values, id: \.self) { value in
          let selected = value == selection
          Button(title(value)) { selection = value }
            .font(Theme.inter(13, .medium))
            .foregroundStyle(selected ? Color.white : Theme.secondary)
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(selected ? Theme.primary : Theme.surface, in: .rect(cornerRadius: 6))
        }
      }
      .padding(.horizontal, 20)
    }
  }
}

/// The plugin and speed pickers, shared by both screens.
struct Controls: View {
  @Environment(Settings.self) private var settings

  var body: some View {
    @Bindable var settings = settings
    VStack(alignment: .leading, spacing: 10) {
      Chips(values: Settings.plugins, selection: $settings.plugin) { $0 }
      Chips(values: Settings.speeds, selection: $settings.speed) { speed in
        speed == speed.rounded() ? "\(Int(speed))x" : "\(speed)x"
      }
    }
  }
}
