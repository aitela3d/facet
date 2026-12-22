import Foundation
import UniformTypeIdentifiers
import WebKit

/// Serves the bundled web build as facet://app/facet/… so that modules and workers behave as on a normal site.
final class SchemeHandler: NSObject, WKURLSchemeHandler {
  private let root: URL
  init(root: URL) { self.root = root.standardizedFileURL }

  private static let mime = [
    "html": "text/html", "js": "text/javascript", "css": "text/css", "json": "application/json",
    "svg": "image/svg+xml", "png": "image/png", "wasm": "application/wasm",
    "webmanifest": "application/manifest+json", "txt": "text/plain",
  ]

  func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
    guard let url = task.request.url else { return }
    var path = url.path
    if path.hasPrefix("/facet") { path = String(path.dropFirst("/facet".count)) }
    if path.isEmpty || path == "/" { path = "/index.html" }
    let file = root.appendingPathComponent(path).standardizedFileURL
    let inside = file.path.hasPrefix(root.path + "/")
    let body = inside ? try? Data(contentsOf: file) : nil
    let type = SchemeHandler.mime[file.pathExtension] ?? "application/octet-stream"
    let isText = type.hasPrefix("text") || type.contains("json") || type.contains("svg")
    let headers = [
      "Content-Type": isText ? "\(type); charset=utf-8" : type,
      "Content-Length": String(body?.count ?? 0),
      "Cache-Control": "no-cache",
    ]
    let res = HTTPURLResponse(url: url, statusCode: body == nil ? 404 : 200, httpVersion: "HTTP/1.1", headerFields: headers)!
    task.didReceive(res)
    task.didReceive(body ?? Data())
    task.didFinish()
  }

  func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}
}
