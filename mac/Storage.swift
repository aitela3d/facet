import Foundation

/// Files in ~/Library/Application Support/Facet/. Every write is atomic: a full
/// temporary file is flushed to disk and then swapped in with rename(2).
final class Storage {
  let root: URL
  private var data: URL { root.appendingPathComponent("data", isDirectory: true) }
  private var backups: URL { root.appendingPathComponent("backups", isDirectory: true) }
  private let fm = FileManager.default
  private let keepDaily = 14

  init() throws {
    if let override = ProcessInfo.processInfo.environment["FACET_DATA_DIR"], !override.isEmpty {
      root = URL(fileURLWithPath: override, isDirectory: true)
    } else {
      root = try FileManager.default
        .url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        .appendingPathComponent("Facet", isDirectory: true)
    }
    try fm.createDirectory(at: data, withIntermediateDirectories: true)
    try fm.createDirectory(at: backups, withIntermediateDirectories: true)
  }

  static func isSafe(_ name: String) -> Bool {
    name.range(of: "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}\\.json$", options: .regularExpression) != nil
  }

  private func isValidJSON(_ d: Data) -> Bool {
    (try? JSONSerialization.jsonObject(with: d, options: [.fragmentsAllowed])) != nil
  }

  /// A damaged file is set aside, never deleted, and replaced by its newest good backup copy.
  func loadAll() throws -> [String: String] {
    var out: [String: String] = [:]
    var restored: [String] = []
    for url in try fm.contentsOfDirectory(at: data, includingPropertiesForKeys: nil)
    where Storage.isSafe(url.lastPathComponent) {
      let name = url.lastPathComponent
      let d = try Data(contentsOf: url)
      if isValidJSON(d), let s = String(data: d, encoding: .utf8) {
        out[name] = s
        continue
      }
      let aside = root.appendingPathComponent("damaged-\(Int(Date().timeIntervalSince1970))-\(name)")
      try fm.copyItem(at: url, to: aside)
      restored.append(name)
      if let good = newestBackup(of: name) {
        try write(name: name, content: good)
        out[name] = good
      }
    }
    // The page tells the user about it. Names are safe: letters, digits, dashes.
    if !restored.isEmpty { out["restored"] = "[" + restored.map { "\"\($0)\"" }.joined(separator: ",") + "]" }
    return out
  }

  private func newestBackup(of name: String) -> String? {
    let dirs = ((try? fm.contentsOfDirectory(at: backups, includingPropertiesForKeys: [.contentModificationDateKey])) ?? [])
      .sorted { modified($0) > modified($1) }
    for dir in dirs {
      if let d = try? Data(contentsOf: dir.appendingPathComponent(name)), isValidJSON(d) {
        return String(data: d, encoding: .utf8)
      }
    }
    return nil
  }

  private func modified(_ u: URL) -> Date {
    (try? u.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
  }

  func read(name: String) -> String? {
    guard Storage.isSafe(name) else { return nil }
    return try? String(contentsOf: data.appendingPathComponent(name), encoding: .utf8)
  }

  func write(name: String, content: String) throws {
    guard Storage.isSafe(name) else { throw CocoaError(.fileWriteInvalidFileName) }
    let target = data.appendingPathComponent(name)
    let tmp = data.appendingPathComponent(".\(name).tmp")
    let fd = open(tmp.path, O_WRONLY | O_CREAT | O_TRUNC, 0o600)
    guard fd >= 0 else { throw POSIXError(.init(rawValue: errno) ?? .EIO) }
    let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    try handle.write(contentsOf: Data(content.utf8))
    try handle.synchronize()
    try handle.close()
    guard rename(tmp.path, target.path) == 0 else { throw POSIXError(.init(rawValue: errno) ?? .EIO) }
  }

  func remove(name: String) throws {
    guard Storage.isSafe(name) else { return }
    let u = data.appendingPathComponent(name)
    if fm.fileExists(atPath: u.path) { try fm.removeItem(at: u) }
  }

  /// One copy per day, 14 newest are kept. Labelled copies (before a migration or a wipe) stay forever.
  func dailyBackup() {
    let f = DateFormatter()
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd"
    try? copyData(to: "daily-" + f.string(from: Date()), skipIfExists: true)
    let daily = ((try? fm.contentsOfDirectory(atPath: backups.path)) ?? []).filter { $0.hasPrefix("daily-") }.sorted()
    for old in daily.dropLast(keepDaily) { try? fm.removeItem(at: backups.appendingPathComponent(old)) }
  }

  func labelledBackup(_ label: String) throws {
    let clean = label.filter { $0.isLetter || $0.isNumber || $0 == "-" }
    try copyData(to: "\(clean)-\(Int(Date().timeIntervalSince1970 * 1000))", skipIfExists: false)
  }

  private func copyData(to name: String, skipIfExists: Bool) throws {
    let files = try fm.contentsOfDirectory(atPath: data.path).filter(Storage.isSafe)
    guard !files.isEmpty else { return }
    let dst = backups.appendingPathComponent(name, isDirectory: true)
    if fm.fileExists(atPath: dst.path) {
      if skipIfExists { return }
      throw CocoaError(.fileWriteFileExists)
    }
    let partial = backups.appendingPathComponent(".partial-\(name)", isDirectory: true)
    try? fm.removeItem(at: partial)
    try fm.createDirectory(at: partial, withIntermediateDirectories: true)
    for f in files { try fm.copyItem(at: data.appendingPathComponent(f), to: partial.appendingPathComponent(f)) }
    try fm.moveItem(at: partial, to: dst)
  }
}
