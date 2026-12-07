import SwiftUI

/// Every case, text then numbers. Tap one to step through its values.
struct CaseList: View {
  private let cases = CaseData.bundled

  var body: some View {
    NavigationStack {
      List {
        Section {
          Controls()
            .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 12, trailing: 0))
            .listRowSeparator(.hidden)
        }
        section("Text", cases.text)
        section("Numbers", cases.numbers)
      }
      .listStyle(.plain)
      .scrollContentBackground(.hidden)
      .background(Theme.background)
      .navigationTitle("torph")
      .navigationDestination(for: MorphCase.self) { CaseDetail(morphCase: $0) }
    }
    .tint(Theme.primary)
  }

  private func section(_ title: String, _ cases: [MorphCase]) -> some View {
    Section {
      ForEach(cases) { morphCase in
        NavigationLink(value: morphCase) {
          VStack(alignment: .leading, spacing: 3) {
            Text(morphCase.label)
              .font(Theme.inter(15, .medium))
              .foregroundStyle(Theme.primary)
            Text(morphCase.values.joined(separator: "  →  "))
              .font(Theme.inter(13))
              .foregroundStyle(Theme.tertiary)
              .lineLimit(1)
          }
          .padding(.vertical, 4)
        }
        .listRowBackground(Theme.background)
        .listRowSeparatorTint(Theme.line)
      }
    } header: {
      HStack {
        Text(title)
        Spacer()
        Text("\(cases.count)")
      }
      .font(Theme.inter(12, .semibold))
      .foregroundStyle(Theme.tertiary)
    }
  }
}
