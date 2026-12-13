import AppKit
import WebKit

final class StudioWindow: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKDownloadDelegate {
    private let base = URL(string: "http://localhost:8765/")!
    private var window: NSWindow!
    private var webView: WKWebView!
    private var server: Process?

    func applicationDidFinishLaunching(_ notice: Notification) {
        guard let executable = Bundle.main.url(forAuxiliaryExecutable: "boiler-room-studio") else { return }
        let server = Process()
        server.executableURL = executable
        server.arguments = ["--no-open"]
        do { try server.run(); self.server = server }
        catch { present(error.localizedDescription); return }

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1400, height: 900),
                          styleMask: [.titled, .resizable, .closable, .miniaturizable], backing: .buffered, defer: false)
        window.minSize = NSSize(width: 460, height: 400)
        window.title = "BOILER ROOM STUDIO 3.3.1"
        window.collectionBehavior = [.fullScreenPrimary]
        window.contentView = webView
        installMenu()
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApplication.shared.activate(ignoringOtherApps: true)
        waitForLocalServer(attempt: 0)
    }

    private func waitForLocalServer(attempt: Int) {
        let check = base.appendingPathComponent("__boiler_room_studio")
        URLSession.shared.dataTask(with: check) { [weak self] data, _, _ in
            DispatchQueue.main.async {
                guard let self else { return }
                if let data, String(data: data, encoding: .utf8)?.contains("BOILER ROOM STUDIO 3.3.1") == true {
                    self.webView.load(URLRequest(url: self.base))
                } else if attempt < 25 {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { self.waitForLocalServer(attempt: attempt + 1) }
                } else {
                    self.present("Локальная сборка не запустилась. Завершите ранее запущенную версию, если она заняла порт 8765.")
                }
            }
        }.resume()
    }

    private func present(_ message: String) {
        let alert = NSAlert()
        alert.messageText = "BOILER ROOM STUDIO"
        alert.informativeText = message
        alert.runModal()
    }

    private func installMenu() {
        let bar = NSMenu()
        let app = NSMenuItem(); let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Выйти из BOILER ROOM STUDIO", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        app.submenu = appMenu; bar.addItem(app)
        let editItem = NSMenuItem(); let edit = NSMenu(title: "Правка")
        for (name, action, key) in [("Вырезать", "cut:", "x"), ("Копировать", "copy:", "c"),
                                    ("Вставить", "paste:", "v"), ("Выделить всё", "selectAll:", "a")] {
            edit.addItem(withTitle: name, action: Selector(action), keyEquivalent: key)
        }
        editItem.submenu = edit; bar.addItem(editItem)
        let viewItem = NSMenuItem(); let view = NSMenu(title: "Вид")
        let full = view.addItem(withTitle: "Полноэкранный режим", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        full.keyEquivalentModifierMask = [.command, .control]
        viewItem.submenu = view; bar.addItem(viewItem); NSApplication.shared.mainMenu = bar
    }

    private func local(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme == "blob" || url.scheme == "data" ||
            (url.scheme == "http" && url.host == "localhost" && url.port == 8765)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if !local(action.request.url) { decisionHandler(.cancel); return }
        decisionHandler(action.shouldPerformDownload ? .download : .allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(response.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = suggestedFilename
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.url : nil) }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notice: Notification) {
        if let server, server.isRunning { server.terminate() }
    }
}
let app = NSApplication.shared
let delegate = StudioWindow()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
