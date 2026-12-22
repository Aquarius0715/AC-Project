import Foundation

/// An option of a search picker (IR1049), the iOS side of the web's search select (IR1041): its words, an optional
/// second line (a code, a place, a stock count) that the search also matches.
public struct SearchOption: Sendable, Equatable, Identifiable {
    public let id: String
    public let label: String
    public let detail: String?

    public init(id: String, label: String, detail: String? = nil) {
        self.id = id
        self.label = label
        self.detail = detail
    }
}

extension Array where Element == SearchOption {
    /// The options whose words or second line contain `query`, without regard to case or accents (the web's
    /// `matchOptions`); every option for an empty query.
    public func matching(_ query: String) -> [SearchOption] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !needle.isEmpty else { return self }
        return filter { option in
            let text = [option.label, option.detail ?? ""].joined(separator: " ")
            return text.range(of: needle, options: [.caseInsensitive, .diacriticInsensitive]) != nil
        }
    }

    /// The words of the option `id`, for the picker's row; nil when no option has it.
    public func label(of id: String) -> String? {
        first { $0.id == id }?.label
    }
}
