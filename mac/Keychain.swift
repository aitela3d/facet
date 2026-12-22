import Foundation
import Security

/// The sync key lives only here, never in files.
enum Keychain {
  /// The key is there but macOS did not let the app have it: that is not the same as "no key".
  struct Denied: Error {}

  private static let current = "app.facet.mac.key"
  /// Versions before 1.2 were signed anew with every build, and macOS asked about their record after every update.
  private static let former = "app.facet.mac.sync"

  private static func record(_ service: String) -> [String: Any] {
    [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: "github"]
  }

  private static func read(_ service: String) throws -> String? {
    var q = record(service)
    q[kSecReturnData as String] = true
    q[kSecMatchLimit as String] = kSecMatchLimitOne
    var out: AnyObject?
    let status = SecItemCopyMatching(q as CFDictionary, &out)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let d = out as? Data else { throw Denied() }
    return String(data: d, encoding: .utf8)
  }

  static func get() throws -> String? {
    if let key = try read(current) { return key }
    guard let key = try read(former) else { return nil }
    // One permission is enough: the new record belongs to this app for good. The old one goes only after that.
    if add(key) { SecItemDelete(record(former) as CFDictionary) }
    return key
  }

  static func set(_ value: String) -> Bool {
    SecItemDelete(record(current) as CFDictionary)
    guard add(value) else { return false }
    SecItemDelete(record(former) as CFDictionary)
    return true
  }

  private static func add(_ value: String) -> Bool {
    var q = record(current)
    q[kSecValueData as String] = Data(value.utf8)
    q[kSecAttrLabel as String] = "Facet"
    return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
  }

  static func delete() { for s in [current, former] { SecItemDelete(record(s) as CFDictionary) } }
}
