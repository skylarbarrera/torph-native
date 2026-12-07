import SwiftUI
import TorphCore

/// One case: its text morphing, larger. Tap the stage, or a value, to move to it.
struct CaseDetail: View {
  var morphCase: MorphCase
  @Environment(Settings.self) private var settings
  @State private var index = 0

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 20) {
        Text(morphCase.description)
          .font(Theme.inter(15))
          .foregroundStyle(Theme.secondary)
          .lineSpacing(3)
          .padding(.horizontal, 20)

        stage

        VStack(alignment: .leading, spacing: 6) {
          ForEach(Array(morphCase.values.enumerated()), id: \.offset) { offset, value in
            Button { index = offset } label: {
              HStack {
                Text(value)
                  .font(Theme.inter(14, offset == index ? .medium : .regular))
                  .foregroundStyle(offset == index ? Theme.primary : Theme.tertiary)
                Spacer()
              }
              .contentShape(.rect)
            }
            .buttonStyle(.plain)
          }
        }
        .padding(.horizontal, 20)

        Controls()
      }
      .padding(.vertical, 12)
    }
    .background(Theme.background)
    .navigationTitle(morphCase.label)
    .navigationBarTitleDisplayMode(.inline)
  }

  private var stage: some View {
    TextMorph(
      morphCase.values[index],
      style: TorphTextStyle(fontFamily: "Inter", fontSize: 32, fontWeight: 500, color: UIColor(white: 0.07, alpha: 1),
                            textAlign: morphCase.textAlign)
    )
    .options(TextMorphOptions(duration: settings.durationMs, locale: morphCase.locale ?? ""))
    .plugins([TorphPlugin(named: settings.plugin)])
    .frame(maxWidth: .infinity, alignment: frameAlignment)
    .padding(.horizontal, 24)
    .frame(minHeight: 180)
    .background(Theme.surface, in: .rect(cornerRadius: 12))
    .contentShape(.rect)
    .onTapGesture { index = (index + 1) % morphCase.values.count }
    .padding(.horizontal, 20)
  }

  private var frameAlignment: Alignment {
    switch morphCase.textAlign {
    case .right: .trailing
    case .left: .leading
    default: .center
    }
  }
}
