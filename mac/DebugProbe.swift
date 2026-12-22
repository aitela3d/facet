#if DEBUG
  import AppKit
  import WebKit

  /// Test-only (compiled with -D DEBUG, never shipped): runs a script in the page and saves a picture of the window.
  @MainActor enum DebugProbe {
    static func start(web: WKWebView, window: QuietWindow) {
      let env = ProcessInfo.processInfo.environment
      guard let path = env["FACET_PROBE"], let js = try? String(contentsOfFile: path, encoding: .utf8) else { return }
      Task {
        try? await Task.sleep(for: .seconds(Double(env["FACET_PROBE_DELAY"] ?? "1.5") ?? 1.5))
        // Real key events: "space:down space:up 400 …" (numbers are pauses in ms).
        for w in (env["FACET_KEYS"] ?? "").split(separator: " ") {
          if let ms = Double(w) { try? await Task.sleep(for: .milliseconds(ms)); continue }
          let p = w.split(separator: ":"), space = p[0] == "space"
          if let e = NSEvent.keyEvent(
            with: p[1] == "down" ? .keyDown : .keyUp, location: .zero, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime,
            windowNumber: window.windowNumber, context: nil, characters: space ? " " : "j", charactersIgnoringModifiers: space ? " " : "j",
            isARepeat: false, keyCode: space ? 49 : 38)
          { window.sendEvent(e) }
        }
        if env["FACET_KEYS"] != nil { print("UNHANDLED", window.unhandled) }
        do {
          let r = try await web.callAsyncJavaScript(js, arguments: [:], in: nil, contentWorld: .page)
          print("PROBE", r ?? "nil")
        } catch { print("PROBE ERROR", error) }
        if let shot = env["FACET_SHOT"], let img = try? await web.takeSnapshot(configuration: nil),
          let t = img.tiffRepresentation, let png = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:])
        {
          try? png.write(to: URL(fileURLWithPath: shot))
        }
        fflush(stdout)
        if env["FACET_PROBE_STAY"] == nil { exit(0) }
      }
    }
  }
#endif
