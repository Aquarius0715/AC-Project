import SwiftUI

extension View {
    /// A text field that grows with its text (`axis: .vertical`), drawn anew at each text size. After the text size went
    /// back from a larger one, such a field sometimes kept the larger height: what lay under it was drawn lower than
    /// VoiceOver, a tap and the accessibility audit found it (IR1022, IR1026).
    public func growingField() -> some View {
        modifier(FreshAtEachTextSize())
    }
}

/// Gives the view a new identity at each text size, so its size is that text size's own.
private struct FreshAtEachTextSize: ViewModifier {
    @Environment(\.dynamicTypeSize) private var textSize

    func body(content: Content) -> some View {
        content.id(textSize)
    }
}
