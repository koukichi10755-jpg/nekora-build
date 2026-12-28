import Foundation
import SwiftUI
import Security

final class SessionStore: ObservableObject {
    @Published var token: String?
    @Published var user: User?
    @Published var coins: Int = 0

    private let keychain = KeychainService()

    func restore() -> Bool {
        if let t = keychain.load("nekora.token"), !t.isEmpty {
            token = t
        }
        if let u = keychain.loadJSON("nekora.user", as: User.self) {
            user = u
            coins = u.coins
        }
        return token != nil && user != nil
    }

    func save(token: String, user: User) {
        self.token = token
        self.user = user
        self.coins = user.coins
        keychain.save("nekora.token", value: token)
        keychain.saveJSON("nekora.user", value: user)
    }

    func clear() {
        token = nil
        user = nil
        coins = 0
        keychain.delete("nekora.token")
        keychain.delete("nekora.user")
    }
}

final class KeychainService {
    private func query(for service: String) -> [String: Any] {
        [String(kSecClass): kSecClassGenericPassword, String(kSecAttrService): Bundle.main.bundleIdentifier ?? "nekora", String(kSecAttrAccount): service, String(kSecAttrAccessible): kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
    }

    func save(_ service: String, value: String) {
        delete(service)
        var q = query(for: service)
        q[String(kSecValueData)] = value.data(using: .utf8)!
        SecItemAdd(q as CFDictionary, nil)
    }

    func load(_ service: String) -> String? {
        var q = query(for: service)
        q[String(kSecReturnData)] = kCFBooleanTrue!
        q[String(kSecMatchLimit)] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess else { return nil }
        guard let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    func saveJSON<T: Encodable>(_ service: String, value: T) {
        guard let data = try? JSONEncoder().encode(value) else { return }
        delete(service)
        var q = query(for: service)
        q[String(kSecValueData)] = data
        SecItemAdd(q as CFDictionary, nil)
    }

    func loadJSON<T: Decodable>(_ service: String, as type: T.Type) -> T? {
        var q = query(for: service)
        q[String(kSecReturnData)] = kCFBooleanTrue!
        q[String(kSecMatchLimit)] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess else { return nil }
        guard let data = item as? Data else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }

    func delete(_ service: String) {
        SecItemDelete(query(for: service) as CFDictionary)
    }
}
