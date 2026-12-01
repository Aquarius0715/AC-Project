import ACKit
import Foundation
import Observation

/// How an app starts: its configuration from the Info.plist, its session in the Keychain (or, in a stubbed UI test,
/// the stub's) on the server chosen last, or the Info.plist key that is missing.
@MainActor
public enum Launch {
    case ready(ServerSession, web: WebSignIn?)
    case misconfigured(key: String)

    public static func start(
        role: String,
        bundle: Bundle = .main,
        environment: [String: String] = ProcessInfo.processInfo.environment
    ) -> Self {
        Localizer.use(.preferred(), in: bundle)
        var configuration: AppConfiguration
        do {
            configuration = try AppConfiguration(role: role, lookup: bundle.object(forInfoDictionaryKey:))
        } catch {
            return .misconfigured(key: error.key)
        }
        #if os(iOS) && !targetEnvironment(simulator)
        // a phone: this Mac's address would be the phone's own
        configuration = configuration.onDevice()
        #endif
        #if DEBUG
        if UITestStub.isActive(environment) {
            let connection = ServerSession(configuration: configuration, settings: UITestStub.ServerChoice()) {
                UITestStub.session(configuration: configuration, server: $0, environment: environment)
            }
            return .ready(connection, web: UITestStub.signIn)
        }
        #endif
        let settings = UserDefaultsServerSettings()
        #if DEBUG
        // the live UI tests name the dev stack, whatever was chosen on this simulator before
        if let id = environment["AC_SERVER"] { settings.set(id) }
        #endif
        // the Keychain item is the app's: an app always has a bundle identifier, the fallback only names the item
        let store = KeychainSessionStore(service: bundle.bundleIdentifier ?? "ac")
        let connection = ServerSession(configuration: configuration, settings: settings) {
            SessionModel(configuration: configuration, server: $0, store: store)
        }
        return .ready(connection, web: nil)
    }
}

/// The app's session on the server it signs in to (IR887): choosing another server on the sign-in screen keeps the
/// choice on the phone and starts a new session on that server, which the app's screens then show.
@MainActor @Observable
public final class ServerSession {
    public private(set) var session: SessionModel
    @ObservationIgnored private let make: @MainActor (Server) -> SessionModel
    @ObservationIgnored private let settings: any ServerSettings

    /// `make` builds a session on a server; the first is on the server chosen last (the configuration's first before).
    public init(configuration: AppConfiguration, settings: any ServerSettings, make: @escaping @MainActor (Server) -> SessionModel) {
        self.make = make
        self.settings = settings
        session = make(configuration.server(settings.serverId))
        session.chooser = { [weak self] in self?.use($0) }
    }

    private func use(_ server: Server) {
        settings.set(server.id)
        session = make(server)
        session.chooser = { [weak self] in self?.use($0) }
    }
}
