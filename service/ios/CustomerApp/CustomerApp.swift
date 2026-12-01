import ACKit
import ACShared
import CustomerFeature
import SwiftUI

/// AC Customer (DEC-112): the customer's air conditioners, notifications and the home/away geofence. The geofence is
/// set up when the app starts, also when the phone starts it in the background for a crossing: no screen is shown then.
@main
struct CustomerApp: App {
    private let launch: Launch
    private let presences: Presences

    init() {
        launch = Launch.start(role: "client")
        guard case let .ready(connection, web) = launch else {
            presences = Presences(stubbed: false)
            return
        }
        #if DEBUG
        let isStubbed = web != nil
        #else
        let isStubbed = false
        #endif
        presences = Presences(stubbed: isStubbed)
        let session = connection.session
        let presence = presences.of(session)
        if case .signedIn = session.state { Task { await presence.resume() } }
    }

    var body: some Scene {
        WindowGroup {
            switch launch {
            case let .ready(connection, web):
                let session = connection.session
                CustomerRoot(session: session, presence: presences.of(session), web: web).id(ObjectIdentifier(session))
            case let .misconfigured(key): Text(verbatim: "Info.plist: \(key)")
            }
        }
    }
}

/// The geofence of the session the app shows: a session on another server (IR887) gets its own, on that server's Core
/// API. The one before was paused when its session signed out.
@MainActor
private final class Presences {
    private let stubbed: Bool
    private var current: (session: ObjectIdentifier, model: PresenceModel)?

    init(stubbed: Bool) {
        self.stubbed = stubbed
    }

    func of(_ session: SessionModel) -> PresenceModel {
        if let current, current.session == ObjectIdentifier(session) { return current.model }
        let model = Self.presence(client: session.client, stubbed: stubbed)
        current = (ObjectIdentifier(session), model)
        return model
    }

    private static func presence(client: CoreClient, stubbed: Bool) -> PresenceModel {
        #if DEBUG
        if stubbed { return PresenceModel(client: client, location: StubLocationSource(), settings: MemoryPresenceSettings()) }
        #endif
        return PresenceModel(client: client, location: CoreLocationSource(), settings: UserDefaultsPresenceSettings())
    }
}
