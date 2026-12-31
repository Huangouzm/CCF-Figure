import AppKit
import WebKit

extension FigureApp {
    // Drive the real WebKit Promise bridge using disposable files. Only this
    // app's own native panel is accepted, with its selection checked twice.
    func testWorkspace() async throws {
        let fs = FileManager.default
        let temporary = fs.temporaryDirectory.appendingPathComponent("ccf-project-" + UUID().uuidString, isDirectory: true)
        let directory = temporary.appendingPathComponent("Fusion", isDirectory: true)
        try fs.createDirectory(at: directory, withIntermediateDirectories: true)
        defer {
            smokeDirectory = nil
            try? fs.removeItem(at: temporary)
        }
        let original = #"{"version":"1.0","name":"Native smoke","canvas":{"width":960,"height":540},"elements":[]}"#
        let first = directory.appendingPathComponent("初稿.sfig")
        let second = directory.appendingPathComponent("机制.sfig")
        let unrelated = directory.appendingPathComponent("notes.md")
        let locked = directory.appendingPathComponent("locked.sfig")
        try original.write(to: first, atomically: true, encoding: .utf8)
        try Data("{".utf8).write(to: second)
        try original.write(to: unrelated, atomically: true, encoding: .utf8)
        try original.write(to: locked, atomically: true, encoding: .utf8)
        try fs.setAttributes([.posixPermissions: 0o444], ofItemAtPath: locked.path)
        try fs.createSymbolicLink(at: directory.appendingPathComponent("link"), withDestinationURL: temporary)
        try fs.createSymbolicLink(at: directory.appendingPathComponent("linked.sfig"), withDestinationURL: first)
        smokeDirectory = temporary
        let single = try await workspace.single(first)
        let access = single["root"]!
        let bridge = """
        const ws = q => webkit.messageHandlers.workspace.postMessage(q)
        const check = (result, label) => { if (!result) throw Error(label) }
        async function reject(q){
            try { await ws(q) } catch(e) { return true }
            throw Error('unexpected success ' + q.op + ' ' + (q.path || ''))
        }
        """
        let created = try await web.callAsyncJavaScript(bridge + """
            const project = await ws({op:'pick',create:true})
            check(project?.name === '未命名项目','新建项目失败')
            check((await ws({op:'scan', root:project.root})).length === 0,'新项目不为空')
            return project.name
            """, arguments: [:], in: nil, contentWorld: .page)
        guard created as? String == "未命名项目" else { smokeFail("未能创建项目") }
        smokeDirectory = directory
        let result = try await web.callAsyncJavaScript(bridge + """
            const project = await ws({op:'pick'})
            check(project?.name === 'Fusion', '文件夹选择失败')
            const root = project.root
            check((await ws({op:'pick', reopen:root})).root === root,'重新打开失败')
            const send = (op,path,extra={}) => ws({root,op,path,...extra})
            const files = await send('scan')
            check(files.length === 3 && files.every(f => !f.dir && f.id && f.stamp && f.path.endsWith('.sfig')), '初始扫描')
            check(files.find(f=>f.path==='locked.sfig').writable===false,'只读识别失败')
            const current = await send('read','初稿.sfig')
            check(current.text === original && current.writable,'原稿只读')
            check((await ws({root:access,op:'read',path:'初稿.sfig'})).text===original, '单图授权')
            await reject({root:access,op:'scan'})
            await reject({root:access,op:'read',path:'机制.sfig'})
            await reject({op:'pick',reopen:access})
            await reject({root,op:'read',path:'linked.sfig'})
            await reject({root,op:'read',path:'notes.md'})
            await reject({root,op:'write',path:'locked.sfig',text:'X',expected:files.find(f=>f.path==='locked.sfig').stamp})
            const write = {root,op:'write',text:original,expected:null}
            for(const path of ['../etc.sfig','/tmp/out.sfig','link/out.sfig','初稿.sfig','linked.sfig','notes.md','dir/../x.sfig']) {
                await reject({...write,path})
            }
            await send('mkdir','结果')
            await send('write','project.sproj',{text:'{}',expected:null})
            const meta = await send('write','结果/图稿.sfig',{text:original,expected:null})
            await reject({root,op:'move',path:'结果/图稿.sfig',to:'初稿.sfig',expected:meta.stamp})
            const moved = await send('move','结果/图稿.sfig',{to:'.ccf/trash/图稿.sfig',expected:meta.stamp})
            check(moved.id === meta.id && (await send('scan')).find(x=>x.path==='.ccf/trash/图稿.sfig')?.id === meta.id, '回收失败')
            const restored = await send('move','.ccf/trash/图稿.sfig',{to:'结果/图稿.sfig',expected:moved.stamp})
            check(restored.id===meta.id,'恢复失败')
            const replacement = await send('write','结果/图稿.sfig',{text:original+' ',expected:restored.stamp})
            await reject({root,op:'write',path:'结果/图稿.sfig',text:'wrong',expected:restored.stamp})
            check((await send('read','结果/图稿.sfig')).text===original+' ','冲突损坏原件')
            for (let i=0;i<6;i++) await send('write','输出/figure'+i+'.svg',{base64:btoa('<svg/>'),expected:null})
            check((await send('scan')).filter(x=>x.path.endsWith('.svg')).length===6,'批量写入')
            const saved = await ws({root:access,op:'write',path:'初稿.sfig',expected:current.stamp,text:original+' '})
            return {root,stamp:saved.stamp,id:saved.id}
            """, arguments: ["original":original, "access":access], in: nil, contentWorld: .page)
        guard let data = result as? [String: String], let token = data["root"],
              try String(contentsOf: unrelated, encoding: .utf8) == original,
              try String(contentsOf: first, encoding: .utf8) == original + " ",
              !fs.fileExists(atPath: temporary.appendingPathComponent("out.sfig").path)
        else { smokeFail("工作区文件不符合预期") }
        // Simulate edits happening outside the app while the document is open.
        let renamed = directory.appendingPathComponent("重命名.sfig")
        try fs.moveItem(at: first, to: renamed)
        _ = try await web.callAsyncJavaScript(bridge + """
            const files = await ws({op:'scan',root})
            check(files.find(f=>f.id===id)?.path==='重命名.sfig','改名后身份变化')
            """, arguments: data, in: nil, contentWorld: .page)
        try Data("new content".utf8).write(to: renamed, options: .atomic)
        _ = try await web.callAsyncJavaScript(bridge + """
            await reject({op:'write',root,path:'重命名.sfig',text:'wrong',expected:stamp})
            """, arguments: data, in: nil, contentWorld: .page)
        guard try String(contentsOf: renamed, encoding: .utf8) == "new content" else { smokeFail("覆盖外部替换的图稿") }
        let relocated = temporary.appendingPathComponent("新位置", isDirectory: true)
        try fs.moveItem(at: directory, to: relocated)
        try fs.createDirectory(at: directory, withIntermediateDirectories: false)
        smokeDirectory = relocated
        _ = try await web.callAsyncJavaScript(bridge + """
            await reject({op:'scan', root})
            await reject({op:'pick', reopen:root})
            const grant = await ws({op:'pick'})
            check((await ws({op:'scan',root:grant.root})).some(f=>f.path==='project.sproj'), '重新定位')
            await ws({op:'forget',root:grant.root})
            await reject({op:'pick',reopen:grant.root})
            await reject({op:'scan',root:grant.root})
            """, arguments: ["root": token], in: nil, contentWorld: .page)
        if CommandLine.arguments.contains("--test-panel") { print("PASS  NSOpenPanel · create/pick/relocate") }
        print("PASS  workspace · create/pick/reopen/relocate/forget · WKWebView scan/read/write · conflict/read-only · trash/restore · six exports · external rename/replace · single-file grant · symlink isolation")
    }
}

extension FigureApp {
    func captureSmoke(_ name: String) async throws {
        guard CommandLine.arguments.contains("--snapshot") else { return }
        try await Task.sleep(for: .milliseconds(160))
        let snapshot = try await web.takeSnapshot(configuration: nil)
        guard let tiff = snapshot.tiffRepresentation,
              let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:])
        else { smokeFail("工作区预览失败") }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + "-" + name + ".png")
        try png.write(to: url, options: .withoutOverwriting)
        print("SNAPSHOT  \(url.path)")
    }

    func testProjectWindow() async throws {
        let fs = FileManager.default
        let temporary = fs.temporaryDirectory.appendingPathComponent("ccf-window-" + UUID().uuidString, isDirectory: true)
        let directory = temporary.appendingPathComponent("Fusion", isDirectory: true)
        try fs.createDirectory(at: directory, withIntermediateDirectories: true)
        defer {
            smokeDirectory = nil
            try? fs.removeItem(at: temporary)
        }
        smokeDirectory = directory
        try await waitFor("document.hasFocus() && document.querySelector('#ws-page .ws-quick') && document.querySelector('#ws-page [data-pic] img')?.naturalWidth")
        try await captureSmoke("home")
        let old = #"{"version":"1.0","name":"Encoder","canvas":{"width":520,"height":180},"elements":[{"id":"q","type":"block","text":"Query","x":32,"y":60},{"id":"a","type":"block","text":"Attention","x":335,"y":60},{"id":"link","type":"arrow","from":"q","to":"a"}]}"#
        let caption = directory.appendingPathComponent("说明.md")
        let file = directory.appendingPathComponent("Encoder.sfig")
        try Data(old.utf8).write(to: file)
        try Data("OK".utf8).write(to: caption)
        try Data("{".utf8).write(to: directory.appendingPathComponent("损坏样例.sfig"))
        try fs.createDirectory(at: directory.appendingPathComponent("versions"), withIntermediateDirectories: false)
        let manifest = directory.appendingPathComponent("project.sproj")
        menuCommand("openFolder")
        try await waitFor("document.querySelector('#ws-top')?.textContent.includes('Fusion') && document.querySelector('#ws-page [data-pic] img')?.naturalWidth && document.querySelector('#ws-page .unreadable')")
        guard !fs.fileExists(atPath: manifest.path) && !fs.fileExists(atPath: directory.appendingPathComponent(".ccf").path),
              try String(contentsOf: file, encoding:.utf8) == old else { smokeFail("浏览目录改写了文件") }
        try await captureSmoke("project")
        let visible = "#ws-files .ws-card:has(small[title=\"Encoder.sfig\"])"
        try await click(visible, right: true)
        try await waitFor("document.querySelector('.ws-popup')?.textContent.includes('收藏图稿')")
        _ = try await web.evaluateJavaScript("[...document.querySelectorAll('.ws-popup button')].find(b=>b.textContent==='收藏图稿').click(); true")
        try await waitFor("document.querySelector('.ws-dialog')?.textContent.includes('project.sproj')")
        try await click(".ws-dialog [data-choice=\"0\"]", right: false)
        try await waitFor("document.querySelector('#ws-files').textContent.includes('★')")
        guard fs.fileExists(atPath:manifest.path), try String(contentsOf: file, encoding: .utf8)==old
        else { smokeFail("首次管理目录时写入不符合预期") }
        let renamed = directory.appendingPathComponent("Framework.sfig")
        try fs.moveItem(at: file, to: renamed)
        try await click("#ws-page [data-go=refresh]", right: false)
        let card = "#ws-files .ws-card:has(small[title=\"Framework.sfig\"])"
        try await waitFor("document.querySelector('\(card)')?.textContent.includes('★') && !document.querySelector('.ws-alert')")
        try await click(card, right: false)
        let count = "document.querySelectorAll('#paper [data-id]').length"
        try await waitFor("\(count)===3 && !document.body.classList.contains('in-desk')")
        try await contextAction(at: "#paper [data-id=q]", command: "op:duplicate")
        try await waitFor("\(count)===4")
        shortcut("s", code: 1)
        try await waitFor("document.querySelector('#toast').textContent.includes('已写入') && !document.querySelector('#tabstrip .is-current').textContent.includes('•')")
        guard let active = try JSONSerialization.jsonObject(with: Data(contentsOf: renamed)) as? [String:Any],
              let elements = active["elements"] as? [[String:Any]], elements.count == 4,
              try String(contentsOf:manifest,encoding:.utf8).contains("Framework.sfig")
        else { smokeFail("未写回原文件或未关联新路径") }
        try await click("#tabstrip [data-go=back]", right: false)
        try await waitFor("document.body.classList.contains('in-desk')")
        // Exercise the same entry point as macOS when it forwards a Finder double-click.
        let standalone = temporary.appendingPathComponent("Independent.sfig")
        try Data(old.utf8).write(to:standalone)
        try await openSource(standalone)
        try await waitFor("\(count)===3 && !document.body.classList.contains('in-desk')")
        try await contextAction(at: "#paper [data-id=q]", command: "op:duplicate")
        try await waitFor("\(count)===4")
        shortcut("s", code: 1)
        try await waitFor("document.querySelector('#toast').textContent.includes('已保存') && !document.querySelector('#tabstrip .is-current').textContent.includes('•')")
        guard let independent = try JSONSerialization.jsonObject(with: Data(contentsOf: standalone)) as? [String:Any],
              let content = independent["elements"] as? [[String:Any]], content.count == 4
        else { smokeFail("单图未按 Finder 打开路径保存") }
        try Data(old.utf8).write(to: standalone, options: .atomic)
        try await contextAction(at: "#paper [data-id=a]", command: "op:duplicate")
        try await waitFor("\(count)===5")
        shortcut("s", code: 1)
        try await waitFor("document.querySelector('dialog[open] .ws-pair img')?.naturalWidth")
        try await captureSmoke("save-conflict")
        try await click("dialog[open] footer [data-go=cancel]", right: false)
        try await waitFor("!document.querySelector('dialog[open]') && \(count)===5")
        guard try String(contentsOf: standalone, encoding: .utf8) == old,
              try String(contentsOf: caption, encoding: .utf8) == "OK" else { smokeFail("外部文件被覆盖") }
        _ = try await web.evaluateJavaScript("window.ccfMayQuit().then(x=>window.testQuit=x); true")
        try await waitFor("document.querySelector('dialog[open]')?.textContent.includes('退出')")
        try await click("dialog[open] footer [data-go=cancel]", right: false)
        try await waitFor("window.testQuit===false && \(count)===5")
        if CommandLine.arguments.contains("--many") {
            try await manyFigures(temporary: temporary, sample: old)
        }
        print("PASS  Mac workbench · folder preview · damaged isolate · first-write confirm · external rename/refresh · native file open · ⌘S disk roundtrip · conflict compare/cancel · quit protection")
    }
}

extension FigureApp {
    // Small diagrams make this a gallery/navigation measurement, not a benchmark
    // of rendering hundreds of complex diagrams simultaneously.
    func manyFigures(temporary: URL, sample: String) async throws {
        let folder = temporary.appendingPathComponent("Gallery 240", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: false)
        for i in 0..<240 {
            let name = String(format: "Encoder-%03d", i)
            try Data(sample.replacingOccurrences(of: "Encoder", with: name).replacingOccurrences(of: "Query", with: "Query \(i)").utf8)
              .write(to: folder.appendingPathComponent(name + ".sfig"))
        }
        smokeDirectory = folder
        let start = ProcessInfo.processInfo.systemUptime
        menuCommand("openFolder")
        try await waitFor("document.querySelectorAll('#ws-files .ws-card').length===240 && document.querySelector('#ws-files .ws-card:first-child img')?.naturalWidth")
        let ready = ProcessInfo.processInfo.systemUptime
        let loaded = try await web.callAsyncJavaScript("""
            const page = document.querySelector('#ws-page')
            const count = document.querySelectorAll('#ws-files .ws-card img').length
            page.scrollTop = page.scrollHeight
            await new Promise(complete => requestAnimationFrame(()=>requestAnimationFrame(complete)))
            if (!page.scrollTop) throw Error('工作台列表未滚动 '+[count,page.clientHeight,page.scrollHeight,page.getBoundingClientRect().height,document.querySelector('#ws-main').clientHeight,innerHeight])
            return count
            """, arguments: [:], in: nil, contentWorld: .page)
        try await waitFor("document.querySelector('#ws-files .ws-card:last-child img')?.naturalWidth")
        let scrolled = ProcessInfo.processInfo.systemUptime
        _ = try await web.evaluateJavaScript("""
            const search = document.querySelector('#ws-page input[type=search]')
            search.value = 'Encoder-173'
            search.dispatchEvent(new Event('input',{bubbles:true}))
            true
            """)
        try await waitFor("document.querySelectorAll('#ws-files .ws-card').length===1 && document.querySelector('#ws-files small').title==='Encoder-173.sfig' && document.querySelector('#ws-files img')?.naturalWidth")
        let filtered = ProcessInfo.processInfo.systemUptime
        print("PASS  240 small figures · \(loaded ?? 0) previews before scroll · gallery to first preview \(Int(1000*(ready-start))) ms · scroll to last preview \(Int(1000*(scrolled-ready))) ms · search to thumbnail \(Int(1000*(filtered-scrolled))) ms")
    }
}
