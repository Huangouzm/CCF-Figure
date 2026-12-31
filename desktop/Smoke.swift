import AppKit
import WebKit

// Exercise the packaged page in a non-persistent web view. No global event
// injection, clipboard access, save dialogs or writes to the user's documents.
extension FigureApp {
    func smokeFail(_ message: String) -> Never {
        FileHandle.standardError.write(Data("FAIL  \(message)\n".utf8))
        exit(EXIT_FAILURE)
    }

    func waitFor(_ condition: String) async throws {
        let attempts = CommandLine.arguments.contains("--test-panel") ? 1500 : 150
        for _ in 0..<attempts {
            if try await web.evaluateJavaScript("Boolean(\(condition))") as? Bool == true { return }
            try await Task.sleep(nanoseconds: 40_000_000)
        }
        let detail = try await web.evaluateJavaScript("""
            document.querySelector('#error')?.textContent || document.querySelector('#toast')?.textContent || document.title
            """)
        let trace = try await web.evaluateJavaScript("JSON.stringify([window.trace?.slice(-6),window.ccfTestErrors,document.querySelector('dialog[open]')?.textContent?.slice(0,180),document.querySelector('#ws-page')?.textContent?.slice(0,200)])")
        let state = try await web.evaluateJavaScript("document.querySelectorAll('#paper [data-id]').length")
        smokeFail("未满足 \(condition) · \(detail ?? "") · \(state ?? "") · \(trace ?? "") · \(window.isKeyWindow)")
    }

    func click(_ target: String, right: Bool) async throws {
        let center = try await web.evaluateJavaScript("""
            (() => {
                const r = document.querySelector('\(target)').getBoundingClientRect()
                return [r.x + r.width / 2, r.y + r.height / 2]
            })()
            """)
        guard let xy = center as? [Double], xy.count == 2 else { smokeFail("无法定位 \(target)") }
        let local = NSPoint(x: xy[0], y: web.isFlipped ? xy[1] : web.bounds.height - xy[1])
        let location = web.convert(local, to: nil)
        let events: [NSEvent.EventType] = right ? [.rightMouseDown, .rightMouseUp] : [.leftMouseDown, .leftMouseUp]
        for type in events {
            guard let event = NSEvent.mouseEvent(with: type, location: location, modifierFlags: [],
                        timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                        context: nil, eventNumber: 1, clickCount: 1, pressure: 1)
            else { smokeFail("鼠标事件创建失败") }
            window.sendEvent(event)
        }
    }

    func contextAction(at target: String, command: String) async throws {
        try await click(target, right: true)
        let button = "#contextMenu [data-context=\"\(command)\"]"
        try await waitFor("document.querySelector('\(button)')?.getClientRects().length")
        try await click(button, right: false)
    }

    func menuCommand(_ command: String) {
        for menu in NSApp.mainMenu!.items.compactMap({ $0.submenu }) {
            if let index = menu.items.firstIndex(where: { $0.representedObject as? String == command }) {
                menu.performActionForItem(at: index)
                return
            }
        }
        smokeFail("找不到菜单命令 \(command)")
    }

    func shortcut(_ key: String, code: UInt16) {
        guard let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [.command],
                    timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                    context: nil, characters: key, charactersIgnoringModifiers: key, isARepeat: false, keyCode: code),
              NSApp.mainMenu?.performKeyEquivalent(with: event) == true
        else { smokeFail("菜单快捷键 ⌘\(key) 不可用") }
    }

    func openTemporary(_ data: Data) async throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".sfig")
        try data.write(to: url, options: .withoutOverwriting)
        defer { try? FileManager.default.removeItem(at: url) }
        try await openSource(url, attach: false)
    }

    func saved(_ format: String) async throws -> Data {
        captured = nil
        if format == "sfig" {
            shortcut("s", code: 1)
        } else {
            menuCommand("export")
            try await waitFor("document.querySelector('#dialog[open] [data-field=format]')")
            _ = try await web.evaluateJavaScript("""
                {
                    const f = document.querySelector('#dialog [data-field=format]')
                    f.value = '\(format)'
                    f.dispatchEvent(new Event('input', {bubbles:true}))
                    document.querySelector('#dialog [data-act=ok]').click()
                }
                true
                """)
        }
        for _ in 0..<100 {
            if let (filename, data) = captured {
                guard filename == "Native smoke.\(format)", !data.isEmpty else { smokeFail("文件信息错误 \(filename)") }
                return data
            }
            try await Task.sleep(nanoseconds: 40_000_000)
        }
        let detail = try await web.evaluateJavaScript("document.querySelector('#error')?.textContent || document.title")
        smokeFail("\(format) 未收到文件 · \(detail ?? "")")
    }

    func runSmoke() {
        Task {
            do {
                if CommandLine.arguments.contains("--paper-smoke") {
                    try await testPaperWindow()
                    exit(EXIT_SUCCESS)
                }
                if CommandLine.arguments.contains("--project-smoke") {
                    try await testProjectWindow()
                    exit(EXIT_SUCCESS)
                }
                try await testWorkspace()
                if CommandLine.arguments.contains("--workspace-smoke") { exit(EXIT_SUCCESS) }
                _ = try await web.callAsyncJavaScript("await window.ccfStartEditor?.(); return true", arguments: [:], in: nil, contentWorld: .page)
                let count = "document.querySelectorAll('#paper [data-id]').length"
                try await waitFor("\(count) > 0 && window.ccfOpen && window.ccfCommand && window.ccfSaveResult")
                let initial = try await web.evaluateJavaScript("document.querySelector('#filename').textContent")
                guard initial as? String == "Fusion" else { smokeFail("初始样例错误") }
                try await waitFor("document.hasFocus() && document.fonts.status === 'loaded'")
                try await click("#paper [data-id=text_tokenizer]", right: true)
                try await waitFor("document.querySelector('#contextMenu [data-context=editText]')?.getClientRects().length")
                // Capture only the bundled illustration and this app's local menu.
                try await captureSmoke("context")
                let blank = #"{"version":"1.0","name":"Native smoke","canvas":{"width":960,"height":540},"elements":[]}"#
                try await openTemporary(Data(blank.utf8))
                try await waitFor("\(count) === 0")
                _ = try await web.evaluateJavaScript("""
                    window.trace = [];
                    for (const action of ['mousedown','mouseup','click','contextmenu','focusin'])
                      document.addEventListener(action,e=>trace.push(action+' '+(e.target.closest('button')?.dataset.context||e.target.id||e.target.tagName)),true)
                    true
                    """)
                try await waitFor("document.hasFocus()")
                try await contextAction(at: "#paper", command: "insert:block")
                try await waitFor("\(count) === 1")
                try await contextAction(at: "#paper [data-id]", command: "op:duplicate")
                try await waitFor("\(count) === 2")
                menuCommand("undo")
                try await waitFor("\(count) === 1")
                menuCommand("redo")
                try await waitFor("\(count) === 2")
                menuCommand("undo")
                try await waitFor("\(count) === 1")
                let source = try await saved("sfig")
                guard let doc = try JSONSerialization.jsonObject(with: source) as? [String:Any],
                      let nodes = doc["elements"] as? [[String:Any]], nodes.count == 1,
                      nodes[0]["type"] as? String == "block"
                else { smokeFail("源文件内容不符") }
                menuCommand("new")
                try await waitFor("\(count) === 0")
                try await openTemporary(source)
                try await waitFor("\(count) === 1")
                do {
                    try await openTemporary(Data("{".utf8))
                    smokeFail("错误文档被意外接受")
                } catch let error as WKError where error.code == .javaScriptExceptionOccurred {
                    try await waitFor("\(count) === 1")
                }
                let svg = try await saved("svg")
                guard String(decoding: svg, as: UTF8.self).contains("<svg") else { smokeFail("SVG 无效") }
                let png = try await saved("png")
                guard let bitmap = NSBitmapImageRep(data: png), bitmap.pixelsWide > 0 else { smokeFail("PNG 无效") }
                let pdf = try await saved("pdf")
                guard let provider = CGDataProvider(data: pdf as CFData), CGPDFDocument(provider)?.numberOfPages == 1
                else { smokeFail("PDF 无效") }
                try await contextAction(at: "#paper [data-id]", command: "editText")
                try await waitFor("document.activeElement.matches('#dialog textarea')")
                _ = try await web.evaluateJavaScript("""
                    window.beforeInput = document.activeElement.value
                    document.execCommand('insertText', false, 'Editing')
                    """)
                try await waitFor("document.activeElement.value === 'Editing'")
                shortcut("z", code: 6)
                try await waitFor("document.activeElement.value === window.beforeInput && \(count) === 1")
                print("PASS  WKWebView · \(initial ?? "") · rightMouseDown insert/duplicate/editText · NSMenu undo/redo · ⌘Z text · ⌘S · reopen · reject malformed")
                print("PASS  save bridge · SFig \(source.count) B · SVG \(svg.count) B · PNG \(png.count) B · PDF \(pdf.count) B")
                exit(EXIT_SUCCESS)
            } catch {
                smokeFail(String(describing: error) + " " + (error as NSError).userInfo.description)
            }
        }
    }
}
