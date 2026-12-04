import Foundation
import os

/// The writes that got no answer. Such a write may have been made: the user, told so, sends it again, and the second call
/// has to carry the same `Idempotency-Key`, or a request or an invitation is made twice (IR985).
final class UnansweredWrites: Sendable {
    private let keys = OSAllocatedUnfairLock(initialState: [String: UUID]())

    /// The key of a write: the one it was sent with when that got no answer, else a new one.
    func key(of write: String) -> UUID {
        keys.withLock { known in
            let key = known[write] ?? UUID()
            known[write] = key
            return key
        }
    }

    /// The write was answered: the same write on purpose is a new one.
    func answered(_ write: String) {
        keys.withLock { known in known[write] = nil }
    }
}
