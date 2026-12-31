import AppKit
import WebKit
import UniformTypeIdentifiers

@main @MainActor final class FigureApp: NSObject, NSApplicationDelegate, NSWindowDelegate,
    WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply {
    static func main() {
        let app = NSApplication.shared
        let delegate = FigureApp()
        app.setActivationPolicy(delegate.smoke && !CommandLine.arguments.contains("--test-panel") ? .accessory : .regular)
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }

    let smoke = CommandLine.arguments.contains { ["--smoke", "--workspace-smoke", "--project-smoke", "--paper-smoke"].contains($0) }
    lazy var workspace = Workspace(temporary: smoke)
    var smokeDirectory: URL?
    var captured: (String, Data)?
    var web: WKWebView!
    var window: NSWindow!
    private var pending: [URL] = []
    private var ready = false
    private var terminating = false
    private var importing = false
    private var titleObserver: NSKeyValueObservation?
    private let page = Bundle.main.url(forResource: "index", withExtension: "html")!
    private let types: [String: UTType] = [
        "sfig": UTType(filenameExtension: "sfig") ?? UTType(exportedAs: "app.ccffigure.sfig", conformingTo: .json),
        "json": .json, "png": .png, "svg": .svg, "pdf": .pdf, "zip": .zip,
        "tex": UTType(filenameExtension: "tex") ?? .plainText,
        "slib": UTType(filenameExtension: "slib") ?? .data
    ]

    func applicationDidFinishLaunching(_ notification: Notification) {
        let screen = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1400, height: 900)
        let size = NSSize(width: min(1512, screen.width - 48), height: min(960, screen.height - 82))
        window = NSWindow(contentRect: NSRect(origin: .zero, size: size),
                          styleMask: [.closable, .resizable, .miniaturizable, .titled],
                          backing: .buffered, defer: false)
        window.title = "CCF-Figure"
        window.delegate = self
        window.isReleasedWhenClosed = false
        window.tabbingMode = .disallowed
        window.contentMinSize = NSSize(width: 820, height: 620)
        window.center()
        if !smoke { window.setFrameAutosaveName("CCFFigureEditorWindow") }
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = smoke ? .nonPersistent() : .default()
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        let scripts = configuration.userContentController
        for channel in ["ccfSave", "ccfPrint"] { scripts.add(self, name: channel) }
        scripts.addScriptMessageHandler(self, contentWorld: .page, name: "workspace")
        if smoke {
            scripts.addUserScript(WKUserScript(source: """
                window.ccfTestErrors = []
                addEventListener("error", e => window.ccfTestErrors.push(String(e.message)))
                addEventListener("unhandledrejection", e => window.ccfTestErrors.push(String(e.reason)))
                """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        scripts.addUserScript(WKUserScript(source: """
            document.addEventListener('click', event => {
                if (event.target.type === 'file') window.ccfFileTypes = event.target.accept
            }, true)
            document.addEventListener('contextmenu', event => {
                if (!event.target.closest('input, textarea, select, [contenteditable=true]')) event.preventDefault()
            })
            window.print = function () {
                const svg = document.querySelector('#sfig-print-sheet svg')
                if (!svg) return
                webkit.messageHandlers.ccfPrint.postMessage({
                    w: Number(svg.getAttribute('width')), h: Number(svg.getAttribute('height'))
                })
            }
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: configuration)
        web.uiDelegate = self
        web.navigationDelegate = self
        web.allowsBackForwardNavigationGestures = false
        web.allowsLinkPreview = false
        window.contentView = web
        installMenus()
        titleObserver = web.observe(\.title, options: [.new]) { [weak self] _, _ in
            Task { @MainActor in
                if let title = self?.web.title { self?.window.title = title }
            }
        }
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
        NSApp.activate(ignoringOtherApps: true)
        // Limit WebKit file access to the single self-contained resource.
        web.loadFileURL(page, allowingReadAccessTo: page)
        if smoke {
            DispatchQueue.main.asyncAfter(deadline: .now() + (CommandLine.arguments.contains("--test-panel") ? 180 : 55)) { self.smokeFail("测试超时") }
        }
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        NSApp.terminate(nil)
        return false
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard ready && !smoke else { return .terminateNow }
        guard !terminating && window.attachedSheet == nil else { return .terminateCancel }
        terminating = true
        Task {
            defer { terminating = false }
            do {
                let answer = try await web.callAsyncJavaScript(
                    "return window.ccfMayQuit ? await window.ccfMayQuit() : true", arguments: [:], in: nil, contentWorld: .page)
                sender.reply(toApplicationShouldTerminate: answer as? Bool == true)
            } catch {
                sender.reply(toApplicationShouldTerminate: false)
                showError("请先保存图稿后再试。\(error.localizedDescription)")
            }
        }
        return .terminateLater
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        let local = action.targetFrame?.isMainFrame == true &&
            action.request.url?.standardizedFileURL == page.standardizedFileURL
        decisionHandler(local ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        ready = true
        if smoke { runSmoke() }
        else { openNext() }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showError(error.localizedDescription)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showError(error.localizedDescription)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        ready = false
        if smoke { smokeFail("页面进程已退出") }
        webView.loadFileURL(page, allowingReadAccessTo: page)
        showError("编辑进程意外退出。请尝试从文件菜单恢复此前的本地草稿。")
    }

    private func showError(_ description: String) {
        if smoke { smokeFail(description) }
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "CCF-Figure"
        alert.informativeText = description
        alert.addButton(withTitle: "好")
        alert.beginSheetModal(for: window)
    }

    // Input controls for images, tables, themes, local fonts and source files.
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable ([URL]?) -> Void) {
        guard frame.isMainFrame, webView.url == page else { completionHandler(nil); return }
        if parameters.allowsDirectories {
            Task {
                do {
                    let picked = try await pickFolder(create: false, library: true)
                    completionHandler(picked.map { [$0.0] })
                } catch {
                    completionHandler(nil)
                    showError(error.localizedDescription)
                }
            }
            return
        }
        guard !smoke else { completionHandler(nil); return }
        webView.evaluateJavaScript("(() => { const accept = window.ccfFileTypes; window.ccfFileTypes = ''; return accept || '' })()") { value, _ in
            let panel = NSOpenPanel()
            panel.allowsMultipleSelection = parameters.allowsMultipleSelection
            panel.canChooseDirectories = false
            let accept = (value as? String ?? "").components(separatedBy: ",")
            let choices: [UTType] = accept.compactMap { item in
                if item.hasPrefix(".") { return UTType(filenameExtension: String(item.dropFirst())) }
                return UTType(mimeType: item)
            }
            if !choices.isEmpty { panel.allowedContentTypes = choices }
            panel.beginSheetModal(for: self.window) { answer in
                completionHandler(answer == .OK ? panel.urls : nil)
            }
        }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        guard !smoke else { return }
        pending.append(contentsOf: urls)
        openNext()
    }

    @objc private func chooseSource(_ sender: Any?) {
        guard ready, window.attachedSheet == nil else { return }
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [types["sfig"]!, .json]
        panel.canChooseDirectories = false
        panel.beginSheetModal(for: window) { answer in
            if answer == .OK { self.application(NSApp, open: panel.urls) }
        }
    }

    private func openNext() {
        guard ready, !importing, !pending.isEmpty else { return }
        let url = pending.removeFirst()
        importing = true
        Task {
            defer { importing = false; openNext() }
            do {
                try await openSource(url)
            } catch {
                let detail = (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String
                showError(detail ?? error.localizedDescription)
            }
        }
    }

    func openSource(_ url: URL, attach: Bool = true) async throws {
        var single = try await workspace.single(url)
        guard let contents = single.removeValue(forKey: "text") as? String else { throw WorkspaceError("读取图稿失败。") }
        // Transfer the untrusted JSON as an argument, never as script text.
        _ = try await web.callAsyncJavaScript(
            "await window.ccfOpen(source, filename, link); return true",
            arguments: ["source": contents, "filename": url.lastPathComponent, "link": attach ? single as Any : NSNull()], in: nil, contentWorld: .page)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.webView === web, web.url == page, message.frameInfo.isMainFrame,
              let body = message.body as? [String: Any] else { return }
        if message.name == "ccfPrint" {
            if !smoke { printFigure(body) }
            return
        }
        guard message.name == "ccfSave", let name = body["name"] as? String,
              name == (name as NSString).lastPathComponent, !name.contains(":"),
              let type = types[(name as NSString).pathExtension.lowercased()],
              let payload = body["data"] as? String, payload.hasPrefix("data:"),
              let comma = payload.firstIndex(of: ","), payload[..<comma].hasSuffix(";base64"),
              let bytes = Data(base64Encoded: String(payload[payload.index(after: comma)...]))
        else { showError("不能识别导出文件，请核对文件名和类型。"); return }
        if smoke {
            captured = (name, bytes)
            result(true, name: name)
            return
        }
        // Only the native panel supplies the destination. The web page passes a basename.
        let panel = NSSavePanel()
        panel.nameFieldStringValue = name
        panel.allowedContentTypes = [type]
        panel.canCreateDirectories = true
        panel.isExtensionHidden = false
        panel.beginSheetModal(for: window) { answer in
            guard answer == .OK, let url = panel.url else { self.result(false, name: name); return }
            do {
                try bytes.write(to: url, options: .atomic)
                self.result(true, name: url.lastPathComponent)
            } catch {
                self.result(false, name: name)
                self.showError(error.localizedDescription)
            }
        }
    }

    private func result(_ saved: Bool, name: String) {
        web.callAsyncJavaScript("window.ccfSaveResult(ok, filename)",
            arguments: ["ok": saved, "filename": name], in: nil, in: .page, completionHandler: nil)
    }

    private func printFigure(_ data: [String:Any]) {
        defer { web.evaluateJavaScript("window.dispatchEvent(new Event('afterprint'))") }
        guard let w = data["w"] as? Double, let h = data["h"] as? Double,
              (1 ... 19200).contains(w), (1 ... 19200).contains(h)
        else { showError("请检查打印尺寸。"); return }
        let info = NSPrintInfo.shared.copy() as! NSPrintInfo
        info.paperSize = NSSize(width: w * 0.75, height: h * 0.75)
        info.leftMargin = 0
        info.rightMargin = 0
        info.topMargin = 0
        info.bottomMargin = 0
        let operation = web.printOperation(with: info)
        operation.view?.frame = NSRect(origin: .zero, size: info.paperSize)
        operation.showsPrintPanel = true
        operation.run()
    }

    private func installMenus() {
        let bar = NSMenu()
        NSApp.mainMenu = bar
        func section(_ name: String) -> NSMenu {
            let item = bar.addItem(withTitle: name, action: nil, keyEquivalent: "")
            let submenu = NSMenu(title: name)
            item.submenu = submenu
            return submenu
        }
        func command(_ menu: NSMenu, _ title: String, _ key: String, _ name: String, shift: Bool = false) {
            let item = menu.addItem(withTitle: title, action: #selector(sendCommand(_:)), keyEquivalent: key)
            item.keyEquivalentModifierMask = shift ? [.command, .shift] : .command
            item.target = self
            item.representedObject = name
        }
        let app = section("CCF-Figure")
        app.addItem(withTitle: "关于 CCF-Figure", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "隐藏 CCF-Figure", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "退出 CCF-Figure", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let file = section("文件")
        command(file, "返回工作台", "1", "workspace")
        command(file, "打开项目文件夹…", "o", "openFolder", shift: true)
        file.addItem(.separator())
        command(file, "新建图稿", "n", "new")
        file.addItem(withTitle: "打开…", action: #selector(chooseSource(_:)), keyEquivalent: "o").target = self
        command(file, "保存图稿", "s", "save")
        command(file, "另存为…", "s", "saveAs", shift: true)
        command(file, "全部保存", "", "saveAll")
        command(file, "导出插图…", "e", "export")
        file.addItem(.separator())
        file.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let edit = section("编辑")
        command(edit, "撤销", "z", "undo")
        command(edit, "重做", "z", "redo", shift: true)
        edit.addItem(.separator())
        command(edit, "剪切", "x", "op:cut")
        command(edit, "复制", "c", "op:copy")
        command(edit, "粘贴", "v", "op:paste")
        command(edit, "全选", "a", "all")
        command(edit, "创建副本", "d", "op:duplicate")
        edit.addItem(.separator())
        command(edit, "编组", "g", "op:group")
        command(edit, "解组", "g", "op:ungroup", shift: true)
        let view = section("窗口")
        view.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        view.addItem(withTitle: "缩放窗口", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        let full = view.addItem(withTitle: "切换全屏", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        full.keyEquivalentModifierMask = [.command, .control]
    }

    @objc private func sendCommand(_ sender: NSMenuItem) {
        guard ready, let cmd = sender.representedObject as? String else { return }
        let selectors = ["op:cut":"cut:", "op:copy":"copy:", "op:paste":"paste:",
                         "all":"selectAll:", "undo":"undo:", "redo":"redo:"]
        if window.attachedSheet != nil || (NSApp.keyWindow != nil && NSApp.keyWindow !== window) {
            if let action = selectors[cmd] {
                NSApp.sendAction(NSSelectorFromString(action), to: nil, from: sender)
            }
            return
        }
        web.evaluateJavaScript("document.activeElement.matches('textarea, input, [contenteditable=true]')") { value, _ in
            if value as? Bool == true, let action = selectors[cmd] {
                NSApp.sendAction(NSSelectorFromString(action), to: nil, from: sender)
            } else {
                self.web.callAsyncJavaScript("window.ccfCommand(command)",
                    arguments: ["command": cmd], in: nil, in: .page, completionHandler: nil)
            }
        }
    }
}
