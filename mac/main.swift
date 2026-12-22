import AppKit
import UniformTypeIdentifiers
import WebKit

/// Keys nobody handles must not beep: during a training session the space bar is pressed all the time.
final class QuietWindow: NSWindow {
  #if DEBUG
    var unhandled = 0
    override func noResponder(for eventSelector: Selector) { unhandled += 1 }
  #else
    override func noResponder(for eventSelector: Selector) {}
  #endif
}

/// The page fills the whole window, so without this strip there would be nothing to hold the window by.
final class DragStrip: NSView {
  static let height: CGFloat = 24  // any higher and it would cover the switches of the timer
  weak var web: WKWebView?
  override var mouseDownCanMoveWindow: Bool { false }  // moved by hand below, so that a double click is seen too
  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
  override func scrollWheel(with event: NSEvent) { web?.scrollWheel(with: event) }
  override func mouseDown(with event: NSEvent) {
    guard let window else { return }
    if event.clickCount == 2 { window.titleDoubleClicked() } else { window.performDrag(with: event) }
  }
}

extension NSWindow {
  /// What a double click on a title does is chosen in the system settings.
  func titleDoubleClicked() {
    if styleMask.contains(.fullScreen) { return }
    switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") {
    case "None": break
    case "Minimize": performMiniaturize(nil)
    default: performZoom(nil)
    }
  }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate,
  WKScriptMessageHandlerWithReply
{
  private var window: QuietWindow!
  private var web: WKWebView!
  private var storage: Storage!
  private var quitting = false
  private var termination: DispatchSourceSignal?
  private let home = URL(string: "facet://app/facet/index.html")!

  func applicationDidFinishLaunching(_ note: Notification) {
    // The install script asks the app to close with a signal; that must be the same as "Quit".
    signal(SIGTERM, SIG_IGN)
    termination = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
    termination?.setEventHandler { NSApp.terminate(nil) }
    termination?.resume()
    do { storage = try Storage() } catch {
      let a = NSAlert(error: error)
      a.runModal()
      NSApp.terminate(nil)
      return
    }
    storage.dailyBackup()

    let prefs = storage.read(name: "prefs.json") ?? "null"
    let config = WKWebViewConfiguration()
    config.setURLSchemeHandler(
      SchemeHandler(root: Bundle.main.resourceURL!.appendingPathComponent("web", isDirectory: true)), forURLScheme: "facet")
    config.websiteDataStore = .nonPersistent()
    config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "facet")
    // JSON is a valid JS expression; this gives the page its theme before the first paint.
    let safe = prefs.replacingOccurrences(of: "\u{2028}", with: "").replacingOccurrences(of: "\u{2029}", with: "")
    config.userContentController.addUserScript(
      WKUserScript(source: "window.__facetPrefs = \(safe);", injectionTime: .atDocumentStart, forMainFrameOnly: true))

    let first = NSRect(x: 0, y: 0, width: 1180, height: 780)
    web = WKWebView(frame: first, configuration: config)
    web.navigationDelegate = self
    web.uiDelegate = self
    web.allowsMagnification = false
    web.allowsBackForwardNavigationGestures = false
    web.underPageBackgroundColor = .clear
    #if DEBUG
      web.isInspectable = true
    #endif

    window = QuietWindow(
      contentRect: first, styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
      backing: .buffered, defer: false)
    window.title = "Facet"
    window.titleVisibility = .hidden
    window.titlebarAppearsTransparent = true
    window.contentMinSize = NSSize(width: 960, height: 640)
    window.isReleasedWhenClosed = false
    let content = NSView(frame: first)
    let strip = DragStrip(frame: NSRect(x: 0, y: first.height - DragStrip.height, width: first.width, height: DragStrip.height))
    strip.web = web
    web.autoresizingMask = [.width, .height]
    strip.autoresizingMask = [.width, .minYMargin]
    content.addSubview(web)
    content.addSubview(strip)
    window.contentView = content
    window.delegate = self
    window.tabbingMode = .disallowed
    window.center()
    window.setFrameAutosaveName("FacetMain")
    let saved = (try? JSONSerialization.jsonObject(with: Data(prefs.utf8))) as? [String: Any]
    applyTheme(saved?["theme"] as? String ?? "system")
    buildMenu(UserDefaults.standard.dictionary(forKey: "menu") as? [String: String] ?? [:])
    window.makeKeyAndOrderFront(nil)
    window.makeFirstResponder(web)
    NSApp.activate()
    web.load(URLRequest(url: home))
    #if DEBUG
      DebugProbe.start(web: web, window: window)
    #endif
  }

  // MARK: Lifecycle

  func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { true }
  func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

  /// Gives the page a moment to send what is waiting for sync. If something could not be written to the disk, asks first.
  func applicationShouldTerminate(_ app: NSApplication) -> NSApplication.TerminateReply {
    guard let web, !quitting else { return .terminateNow }
    quitting = true
    window.orderOut(nil)
    var replied = false
    let finish = { (saved: Bool) in
      if replied { return }
      replied = true
      if saved || self.confirmLosing() { app.reply(toApplicationShouldTerminate: true); return }
      self.quitting = false
      self.window.makeKeyAndOrderFront(nil)
      app.reply(toApplicationShouldTerminate: false)
    }
    web.callAsyncJavaScript("return window.__facetFlush ? await window.__facetFlush() : true", in: nil, in: .page) { result in
      if case .success(let v) = result, let saved = v as? Bool { finish(saved) } else { finish(true) }
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 5) { finish(true) }
    return .terminateLater
  }

  private func confirmLosing() -> Bool {
    let labels = UserDefaults.standard.dictionary(forKey: "menu") as? [String: String] ?? [:]
    let a = NSAlert()
    a.alertStyle = .critical
    a.messageText = labels["lossTitle"] ?? "Последние изменения не записаны на диск"
    a.informativeText = labels["lossText"] ?? "Если закрыть Facet сейчас, они пропадут. Освободи место на диске и подожди несколько секунд."
    a.addButton(withTitle: labels["lossStay"] ?? "Не закрывать")
    a.addButton(withTitle: labels["lossQuit"] ?? "Всё равно закрыть")
    return a.runModal() == .alertSecondButtonReturn
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.load(URLRequest(url: home)) }

  // MARK: Navigation: only the app itself inside, web links go to the browser

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
    guard let url = action.request.url else { return .cancel }
    if url.scheme == "facet" { return .allow }
    openOutside(url)
    return .cancel
  }

  func webView(
    _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
    windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    if let url = action.request.url { openOutside(url) }
    return nil
  }

  private func openOutside(_ url: URL) { if url.scheme == "https" { NSWorkspace.shared.open(url) } }

  func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo) async
    -> [URL]?
  {
    let p = NSOpenPanel()
    p.allowedContentTypes = [.json]
    return await p.beginSheetModal(for: window) == .OK ? p.urls : nil
  }

  // MARK: Bridge

  func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
    guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.protocol == "facet",
      let body = message.body as? [String: Any], let op = body["op"] as? String
    else { return (nil, "bad message") }
    do {
      switch op {
      case "load": return (try storage.loadAll(), nil)
      case "write":
        // An ordered list of [name, content]: the order matters for crash safety.
        guard let files = body["files"] as? [[String]], files.allSatisfy({ $0.count == 2 }) else { return (nil, "bad files") }
        for f in files { try storage.write(name: f[0], content: f[1]) }
        return (true, nil)
      case "remove":
        for name in body["names"] as? [String] ?? [] { try storage.remove(name: name) }
        return (true, nil)
      case "backup":
        try storage.labelledBackup(body["label"] as? String ?? "copy")
        return (true, nil)
      case "keyGet":
        // macOS may ask the user first; the window must stay alive meanwhile.
        let key = try await Task.detached { try Keychain.get() }.value
        return (key ?? NSNull(), nil)
      case "keySet": return (Keychain.set(body["value"] as? String ?? ""), nil)
      case "keyDelete":
        Keychain.delete()
        return (true, nil)
      case "theme":
        applyTheme(body["theme"] as? String ?? "system")
        return (true, nil)
      case "drag":
        // Empty places at the top of the page and in the side bar hold the window too.
        if let e = NSApp.currentEvent, e.type == .leftMouseDown || e.type == .leftMouseDragged, NSEvent.pressedMouseButtons & 1 == 1 {
          window.performDrag(with: e)
        }
        return (true, nil)
      case "zoom":
        window.titleDoubleClicked()
        return (true, nil)
      case "menu":
        if let labels = body["labels"] as? [String: String] {
          UserDefaults.standard.set(labels, forKey: "menu")
          buildMenu(labels)
        }
        return (true, nil)
      case "save": return (try await save(name: body["name"] as? String ?? "facet", content: body["content"] as? String ?? ""), nil)
      default: return (nil, "unknown op")
      }
    } catch is Keychain.Denied { return (nil, "keychain")
    } catch { return (nil, error.localizedDescription) }
  }

  private func save(name: String, content: String) async throws -> Bool {
    let p = NSSavePanel()
    p.nameFieldStringValue = name
    guard await p.beginSheetModal(for: window) == .OK, let url = p.url else { return false }
    try Data(content.utf8).write(to: url, options: .atomic)
    return true
  }

  private func applyTheme(_ theme: String) {
    NSApp.appearance = theme == "light" ? NSAppearance(named: .aqua) : theme == "dark" ? NSAppearance(named: .darkAqua) : nil
    window.backgroundColor = NSColor(name: nil) { a in
      a.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
        ? NSColor(srgbRed: 0x16 / 255, green: 0x16 / 255, blue: 0x18 / 255, alpha: 1)
        : NSColor(srgbRed: 0xF6 / 255, green: 0xF5 / 255, blue: 0xF3 / 255, alpha: 1)
    }
  }

  // MARK: Menu. Titles come from the web dictionaries; Russian is the built-in default.

  private func buildMenu(_ labels: [String: String]) {
    let ru = [
      "about": "О приложении Facet", "settings": "Настройки…", "hide": "Скрыть Facet", "hideOthers": "Скрыть остальные",
      "showAll": "Показать все", "quit": "Завершить Facet", "file": "Файл", "close": "Закрыть", "edit": "Правка",
      "undo": "Отменить", "redo": "Повторить", "cut": "Вырезать", "copy": "Скопировать", "paste": "Вставить",
      "selectAll": "Выбрать все", "view": "Вид", "fullScreen": "Полный экран", "window": "Окно", "minimize": "Свернуть",
      "zoom": "Увеличить", "timer": "Таймер", "train": "Тренировка", "algs": "Формулы", "stats": "Статистика",
      "learn": "Обучение",
    ]
    func t(_ k: String) -> String { labels[k] ?? ru[k] ?? k }
    let bar = NSMenu()
    func add(_ title: String, _ items: [NSMenuItem]) -> NSMenu {
      let holder = NSMenuItem()
      let m = NSMenu(title: title)
      items.forEach(m.addItem)
      holder.submenu = m
      bar.addItem(holder)
      return m
    }
    func item(_ k: String, _ a: Selector?, _ key: String = "", _ mods: NSEvent.ModifierFlags = .command) -> NSMenuItem {
      let i = NSMenuItem(title: t(k), action: a, keyEquivalent: key)
      i.keyEquivalentModifierMask = mods
      return i
    }
    func go(_ k: String, _ route: String, _ key: String) -> NSMenuItem {
      let i = item(k, #selector(openRoute(_:)), key)
      i.target = self
      i.representedObject = route
      return i
    }
    _ = add("Facet", [
      item("about", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), .separator(), go("settings", "settings", ","), .separator(),
      item("hide", #selector(NSApplication.hide(_:)), "h"),
      item("hideOthers", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]),
      item("showAll", #selector(NSApplication.unhideAllApplications(_:))), .separator(),
      item("quit", #selector(NSApplication.terminate(_:)), "q"),
    ])
    _ = add(t("file"), [item("close", #selector(NSWindow.performClose(_:)), "w")])
    _ = add(t("edit"), [
      item("undo", Selector(("undo:")), "z"), item("redo", Selector(("redo:")), "z", [.command, .shift]), .separator(),
      item("cut", #selector(NSText.cut(_:)), "x"), item("copy", #selector(NSText.copy(_:)), "c"),
      item("paste", #selector(NSText.paste(_:)), "v"), item("selectAll", #selector(NSText.selectAll(_:)), "a"),
    ])
    _ = add(t("view"), [
      go("timer", "timer", "1"), go("train", "train", "2"), go("algs", "algs", "3"), go("stats", "stats", "4"),
      go("learn", "learn", "5"), .separator(),
      item("fullScreen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control]),
    ])
    NSApp.windowsMenu = add(t("window"), [
      item("minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), item("zoom", #selector(NSWindow.performZoom(_:))),
    ])
    NSApp.mainMenu = bar
  }

  @objc private func openRoute(_ sender: NSMenuItem) {
    guard let r = sender.representedObject as? String else { return }
    web.evaluateJavaScript("location.hash = '#/\(r)'")
  }
}

MainActor.assumeIsolated {
  let app = NSApplication.shared
  let delegate = AppDelegate()
  app.delegate = delegate
  app.setActivationPolicy(.regular)
  withExtendedLifetime(delegate) { app.run() }
}
