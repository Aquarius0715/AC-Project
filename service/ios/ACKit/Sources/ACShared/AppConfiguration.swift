import ACKit
import Foundation

/// One address set an app can sign in to (IR887): the Core API and the identity provider of the same stack, as the
/// web apps are opened on the lab network's address or the Tailnet's (IR651). The shared test environment answers on
/// both, and its Core API accepts the tokens of a sign-in on either; a session belongs to the address it signed in on.
/// Staging is another stack, on its own domain behind Cloudflare (IR1059).
public struct Server: Sendable, Equatable, Identifiable {
    public enum Kind: String, Sendable, CaseIterable {
        /// The dev stack on this Mac, which the simulator shares; a phone has no such address.
        case mac
        /// The shared test environment on the lab network's address.
        case lab
        /// The shared test environment on its Tailscale address.
        case tailnet
        /// Staging, on its domain's host names behind Cloudflare (IR1059).
        case staging
    }

    public let kind: Kind
    public let coreAPI: URL
    public let issuer: URL

    public init(kind: Kind, coreAPI: URL, issuer: URL) {
        self.kind = kind
        self.coreAPI = coreAPI
        self.issuer = issuer
    }

    public var id: String { kind.rawValue }

    /// The name the sign-in screen shows.
    public var label: String {
        switch kind {
        case .mac: tr("This Mac")
        case .lab: tr("Lab network")
        case .tailnet: tr("Tailscale")
        case .staging: tr("Staging")
        }
    }
}

/// The addresses an app is built for (its Info.plist, set per build configuration in service/ios/project.yml): the
/// servers it can sign in to and the app's client. Checked when the app starts.
public struct AppConfiguration: Sendable, Equatable {
    /// The servers in the build's order; the first is the one an app uses until another is chosen.
    public let servers: [Server]
    public let clientId: String
    public let redirectURI: URL
    /// The `role` claim the app signs in (`client`, `technician`).
    public let role: String

    /// Why an Info.plist names no usable configuration.
    public struct Invalid: Error, Equatable {
        public let key: String
    }

    /// Reads `ACServers`, `ACClientID` and `ACRedirectURI`; every one is required, the URLs absolute.
    public init(info: [String: Any], role: String) throws(Invalid) {
        try self.init(role: role) { info[$0] }
    }

    /// The same, from a lookup by key (a bundle's `object(forInfoDictionaryKey:)`).
    public init(role: String, lookup: (String) -> Any?) throws(Invalid) {
        guard let client = lookup("ACClientID") as? String, !client.isEmpty else { throw Invalid(key: "ACClientID") }
        guard let text = lookup("ACRedirectURI") as? String, let redirect = URL(string: text), redirect.scheme != nil else {
            throw Invalid(key: "ACRedirectURI")
        }
        guard let list = lookup("ACServers") as? String, let servers = Self.servers(list) else { throw Invalid(key: "ACServers") }
        self.servers = servers
        clientId = client
        redirectURI = redirect
        self.role = role
    }

    /// `ACServers`: `kind=<Core API> <issuer>` entries separated by `;`, each kind once, at least one entry. An entry
    /// whose host ends in a dot was built without its domain (`AC_STAGING_DOMAIN` left empty, service/ios/project.yml)
    /// and is left out.
    static func servers(_ list: String) -> [Server]? {
        var servers: [Server] = []
        for entry in list.split(separator: ";") {
            let parts = entry.split(separator: "=", maxSplits: 1)
            guard parts.count == 2, let kind = Server.Kind(rawValue: parts[0].trimmingCharacters(in: .whitespacesAndNewlines)),
                !servers.contains(where: { $0.kind == kind })
            else { return nil }
            let urls = parts[1].split(whereSeparator: \.isWhitespace).compactMap { URL(string: String($0)) }.filter { $0.scheme != nil }
            guard urls.count == 2 else { return nil }
            if urls.contains(where: { $0.host()?.hasSuffix(".") == true }) { continue }
            servers.append(Server(kind: kind, coreAPI: urls[0], issuer: urls[1]))
        }
        return servers.isEmpty ? nil : servers
    }

    /// The servers a build on a phone offers: this Mac's address is the phone's own there.
    public func onDevice() -> Self {
        let reachable = servers.filter { $0.kind != .mac }
        return reachable.isEmpty ? self : Self(servers: reachable, clientId: clientId, redirectURI: redirectURI, role: role)
    }

    private init(servers: [Server], clientId: String, redirectURI: URL, role: String) {
        self.servers = servers
        self.clientId = clientId
        self.redirectURI = redirectURI
        self.role = role
    }

    /// The server a stored choice names, else the first.
    public func server(_ id: String?) -> Server {
        servers.first { $0.id == id } ?? servers[0]
    }

    /// The sign-in of the app's client on a server.
    public func oidc(_ server: Server) -> OIDCConfiguration {
        OIDCConfiguration(issuer: server.issuer, clientId: clientId, redirectURI: redirectURI)
    }
}

/// Where the server a phone chose is kept (it is the device's, as the web's address is the browser's).
public protocol ServerSettings: Sendable {
    var serverId: String? { get }
    func set(_ serverId: String)
}

/// The choice in the app's UserDefaults.
public struct UserDefaultsServerSettings: ServerSettings, @unchecked Sendable {
    // UserDefaults is thread-safe; it is not marked Sendable in the SDK
    let defaults: UserDefaults
    static let key = "ac.server"

    public init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    public var serverId: String? { defaults.string(forKey: Self.key) }

    public func set(_ serverId: String) {
        defaults.set(serverId, forKey: Self.key)
    }
}
