import AppKit
import WebKit
import UniformTypeIdentifiers

extension FigureApp {
    // This channel carries structured values between the packaged top frame
    // and an actor which serializes all file operations off the UI thread.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler reply: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard message.webView === web, web.url == Bundle.main.url(forResource: "index", withExtension: "html"),
              message.frameInfo.isMainFrame, message.name == "workspace", let body = message.body as? [String:Any]
        else { reply(nil, "无效的项目请求。"); return }
        let request = Workspace.Request(body)
        Task {
            do {
                switch request.op {
                case "pick":
                    if let token = body["reopen"] as? String {
                        reply(try await workspace.reopen(token), nil)
                    } else if let selection = try await pickFolder(create: body["create"] as? Bool == true) {
                        reply(try await workspace.pick(selection.0, newName: selection.1), nil)
                    } else { reply(NSNull(), nil) }
                case "saveAs":
                    guard let text = request.text, let name = body["name"] as? String,
                          name == (name as NSString).lastPathComponent,
                          (name as NSString).pathExtension.lowercased() == "sfig", !name.contains(":"),
                          text.utf8.count <= 128 * 1024 * 1024
                    else { throw WorkspaceError("请检查图稿文件名和大小。") }
                    if smoke {
                        captured = (name, Data(text.utf8))
                        reply(NSNull(), nil)
                        return
                    }
                    guard window.attachedSheet == nil else { throw WorkspaceError("请先关闭当前对话框。") }
                    let panel = NSSavePanel()
                    panel.nameFieldStringValue = name
                    panel.canCreateDirectories = true
                    panel.allowedContentTypes = [UTType(filenameExtension: "sfig") ?? .json]
                    panel.isExtensionHidden = false
                    guard await panel.beginSheetModal(for: window) == .OK, let url = panel.url
                    else { reply(NSNull(), nil); return }
                    try Data(text.utf8).write(to: url, options: .atomic)
                    var info = try await workspace.single(url)
                    info.removeValue(forKey: "text")
                    reply(info, nil)
                case "reveal":
                    guard !smoke, let url = try await workspace.run(request) as? URL
                    else { throw WorkspaceError("未找到选定的文件。") }
                    NSWorkspace.shared.activateFileViewerSelecting([url])
                    reply(true, nil)
                default:
                    reply(try await workspace.run(request), nil)
                }
            } catch {
                reply(nil, error.localizedDescription)
            }
        }
    }

    func pickFolder(create: Bool, library: Bool = false) async throws -> (URL, String?)? {
        guard window.attachedSheet == nil else { throw WorkspaceError("请先关闭当前对话框。") }
        guard !smoke || smokeDirectory != nil else { throw WorkspaceError("自测不允许读取用户目录。") }
        if let temporary = smokeDirectory, !CommandLine.arguments.contains("--test-panel") {
            return (temporary, create ? "未命名项目" : nil)
        }
        let panel = NSOpenPanel()
        panel.title = create ? "新建项目" : "打开文件夹"
        panel.prompt = create ? "创建项目" : "选择文件夹"
        panel.message = create ? "选择上级文件夹，再填写要创建的新项目名称。" : "只会管理所选目录内的图稿和项目资料。"
        if library {
            panel.title = "添加模板目录"
            panel.message = "只读取所选目录中的图集和图稿。确认导入后保存独立副本。"
        }
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = !library
        panel.allowsMultipleSelection = false
        let field = NSTextField(string: "未命名项目")
        if create {
            field.placeholderString = "项目名称"
            field.widthAnchor.constraint(equalToConstant: 250).isActive = true
            let controls = NSStackView(views: [NSTextField(labelWithString: "项目名称"), field])
            controls.edgeInsets = NSEdgeInsets(top: 8, left: 12, bottom: 8, right: 12)
            controls.frame = NSRect(origin: .zero, size: controls.fittingSize)
            panel.accessoryView = controls
            panel.isAccessoryViewDisclosed = true
        }
        if let temporary = smokeDirectory {
            panel.directoryURL = temporary
            panel.message = "自测时请直接确认已显示的临时目录（" + temporary.lastPathComponent + "），不访问个人项目。"
        }
        guard await panel.beginSheetModal(for: window) == .OK, let url = panel.url else { return nil }
        if let temporary = smokeDirectory, temporary.resolvingSymlinksInPath().path != url.resolvingSymlinksInPath().path {
            throw WorkspaceError("自测不允许读取用户目录。")
        }
        return (url, create ? field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines) : nil)
    }

    private func alert(_ message: String, cancel: Bool, field: NSTextField? = nil) async -> Bool {
        if smoke { return !cancel }
        guard window.attachedSheet == nil else { return false }
        let alert = NSAlert()
        alert.messageText = "CCF-Figure"
        alert.informativeText = message
        alert.addButton(withTitle: "确定")
        if cancel { alert.addButton(withTitle: "取消") }
        if let field {
            alert.accessoryView = field
            alert.window.initialFirstResponder = field
        }
        return await alert.beginSheetModal(for: window) == .alertFirstButtonReturn
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo) async -> Bool {
        guard frame.isMainFrame else { return false }
        return await alert(message, cancel: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo) async {
        if frame.isMainFrame { _ = await alert(message, cancel: false) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?, initiatedByFrame frame: WKFrameInfo) async -> String? {
        guard frame.isMainFrame else { return nil }
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 330, height: 26))
        field.stringValue = defaultText ?? ""
        field.selectText(nil)
        return await alert(prompt, cancel: true, field: field) ? field.stringValue : nil
    }
}
