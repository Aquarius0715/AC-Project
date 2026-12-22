import SwiftUI

/// A picker for a list that grows with use (IR1049): a row with its title and the chosen option that opens the list
/// with a search field, as the web's search select (IR1041) does. Typing narrows the options by their words and second
/// line; a tap chooses one and goes back. Short fixed choices stay a `Picker`. It goes inside a NavigationStack.
public struct SearchPicker: View {
    let title: String
    @Binding var selection: String
    let options: [SearchOption]
    let identifier: String

    public init(_ title: String, selection: Binding<String>, options: [SearchOption], identifier: String) {
        self.title = title
        self._selection = selection
        self.options = options
        self.identifier = identifier
    }

    public var body: some View {
        NavigationLink {
            SearchPickerList(title: title, selection: $selection, options: options, identifier: identifier)
        } label: {
            HStack(spacing: Spacing.s) {
                Text(verbatim: title)
                Spacer(minLength: Spacing.s)
                Text(verbatim: options.label(of: selection) ?? tr("Select…"))
                    .multilineTextAlignment(.trailing)
                Image(symbol: .disclosure).font(.footnote.weight(.semibold)).accessibilityHidden(true)
            }
            .foregroundStyle(Color.primary)
            .contentShape(Rectangle())
        }
        .accessibilityIdentifier(identifier)
    }
}

/// The list a `SearchPicker` opens: the options matching the search, the chosen one marked.
struct SearchPickerList: View {
    let title: String
    @Binding var selection: String
    let options: [SearchOption]
    let identifier: String
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    var body: some View {
        let shown = options.matching(query)
        List {
            if shown.isEmpty { Text(verbatim: tr("No match — try another name")) }
            ForEach(shown) { option in
                Button {
                    selection = option.id
                    dismiss()
                } label: {
                    HStack(spacing: Spacing.s) {
                        VStack(alignment: .leading, spacing: Spacing.xs) {
                            Text(verbatim: option.label)
                            if let detail = option.detail { Text(verbatim: detail).font(.subheadline) }
                        }
                        Spacer(minLength: 0)
                        if option.id == selection { Image(symbol: .chosen).accessibilityHidden(true) }
                    }
                    .foregroundStyle(Color.primary)
                    .contentShape(Rectangle())
                }
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(option.id == selection ? .isSelected : [])
                .accessibilityIdentifier("\(identifier).\(option.id)")
            }
        }
        .searchable(text: $query, prompt: Text(verbatim: tr("Type to search…")))
        .navigationTitle(title)
    }
}

#Preview("Search picker") {
    NavigationStack {
        Form {
            SearchPicker(
                "Part (catalog)",
                selection: .constant("F200"),
                options: [
                    SearchOption(id: "", label: "Not in the catalog…"),
                    SearchOption(id: "F200", label: "Filter F-200", detail: "F200 · 4 in van"),
                ],
                identifier: "preview.part"
            )
        }
    }
}

#Preview("Search picker list, dark, largest text") {
    NavigationStack {
        SearchPickerList(
            title: "Part (catalog)",
            selection: .constant("F200"),
            options: [
                SearchOption(id: "", label: "Not in the catalog…"),
                SearchOption(id: "F200", label: "Filter F-200", detail: "F200 · 4 in van"),
            ],
            identifier: "preview.part"
        )
    }
    .preferredColorScheme(.dark)
    .dynamicTypeSize(.accessibility3)
}
