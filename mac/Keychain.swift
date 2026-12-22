import Foundation
import Security

/// The sync key lives only here, never in files.
enum Keychain {
  private static let base: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "app.facet.mac.sync",
    kSecAttrAccount as String: "github",
  ]

  static func get() -> String? {
    var q = base
    q[kSecReturnData as String] = true
    q[kSecMatchLimit as String] = kSecMatchLimitOne
    var out: AnyObject?
    guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
    return String(data: d, encoding: .utf8)
  }

  static func set(_ value: String) -> Bool {
    SecItemDelete(base as CFDictionary)
    var q = base
    q[kSecValueData as String] = Data(value.utf8)
    q[kSecAttrLabel as String] = "Facet"
    return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
  }

  static func delete() { SecItemDelete(base as CFDictionary) }
}
