import AppKit
import WebKit
import PDFKit

extension FigureApp {
    private func paperButton(_ selector: String) async throws {
        try await waitFor("document.querySelector('\(selector)')?.getClientRects().length")
        _ = try await web.evaluateJavaScript("document.querySelector('\(selector)').click(); true")
    }

    private func executePaperExport(pending: Bool) async throws {
        let modal = "dialog.pp-dialog[open]"
        let confirm = modal + " footer [data-paper=confirm]"
        try await paperButton("[data-paper=run]")
        try await paperButton(modal + " [value=" + (pending ? "pending" : "all") + "]")
        try await paperButton(confirm)
        if pending {
            try await waitFor("document.querySelector('\(modal) [data-save]')?.checked")
            try await paperButton(confirm)
        }
        try await waitFor("document.querySelector('\(modal) h2')?.textContent==='核对交付内容'")
        let jobs = try await web.evaluateJavaScript("[...document.querySelectorAll('\(modal) .pp-files b')].map(e=>e.textContent)")
        guard let planned = jobs as? [String], pending ? planned == ["figures/framework.pdf"] : planned.count == 7
        else { smokeFail("待生成文件不符 \(jobs ?? "")") }
        if try await web.evaluateJavaScript("Boolean(document.querySelector('\(modal) [data-ack]'))") as? Bool == true {
            try await paperButton(modal + " [data-ack]")
        }
        try await captureSmoke(pending ? "paper-update" : "paper-preview")
        try await paperButton(confirm)
        try await waitFor("document.querySelector('\(modal) h2')?.textContent==='导出结果'")
        let summary = try await web.evaluateJavaScript("document.querySelector('\(modal) .body').textContent")
        let totals = pending ? "成功 1 · 跳过 6 · 失败 0" : "成功 7 · 跳过 0 · 失败 0"
        guard let result = summary as? String, result.contains(totals), !result.contains("清单未保存") else {
            smokeFail("批量写入结果异常 \(summary ?? "")")
        }
        try await captureSmoke(pending ? "paper-delta" : "paper-results")
        try await paperButton(modal + " footer [data-paper=dismiss]")
        try await waitFor("document.querySelectorAll('.pp-card .pp-good').length===6")
        print("PASS  \(totals)")
    }

    private func outputFiles(_ root: URL, _ names: [String]) throws -> [String: (Data, UInt64, Date)] {
        let fs = FileManager.default
        let figures = root.appendingPathComponent("figures", isDirectory: true)
        let expected = names.map { $0 + ".pdf" }
        guard Set(try fs.contentsOfDirectory(atPath: figures.path)) == Set(expected) else { smokeFail("PDF 文件不全") }
        let tex = try String(contentsOf: root.appendingPathComponent("figures.tex"), encoding: .utf8)
        guard tex.contains("\\begin{figure*}"), tex.contains("\\begin{figure}"), tex.contains("10\\% noise \\& sparse masks")
        else { smokeFail("排版环境或图注转义不符") }
        var result = [String: (Data, UInt64, Date)]()
        for name in names {
            guard tex.contains("{figures/" + name + ".pdf}"), tex.contains("\\label{fig:" + name + "}") else {
                smokeFail("排版缺少 \(name)")
            }
        }
        for relative in expected.map({ "figures/" + $0 }) + ["figures.tex"] {
            let file = root.appendingPathComponent(relative)
            let bytes = try Data(contentsOf: file)
            let info = try fs.attributesOfItem(atPath: file.path)
            guard let id = info[.systemFileNumber] as? NSNumber, let time = info[.modificationDate] as? Date else {
                smokeFail("无法核对落盘时间和文件标识")
            }
            result[relative] = (bytes, id.uint64Value, time)
            if relative.hasSuffix(".pdf") {
                let mm: Double = relative == "figures/framework.pdf" ? 178 : 85
                guard let pdf = PDFDocument(data: bytes), pdf.pageCount == 1, let page = pdf.page(at:0),
                      abs(page.bounds(for:.mediaBox).width * 25.4/72 - mm) < 0.2,
                      let text = page.string, text.count > 5 else { smokeFail("PDF 尺寸、页数或文本不符 \(relative)") }
            }
        }
        return result
    }

    func testPaperWindow() async throws {
        let fs = FileManager.default
        let tmp = fs.temporaryDirectory.appendingPathComponent("ccf-paper-" + UUID().uuidString, isDirectory: true)
        let project = tmp.appendingPathComponent("Fusion", isDirectory: true)
        let output = tmp.appendingPathComponent("Submission", isDirectory: true)
        try fs.createDirectory(at: project, withIntermediateDirectories: true)
        try fs.createDirectory(at: output, withIntermediateDirectories: false)
        defer {
            smokeDirectory = nil
            try? fs.removeItem(at: tmp)
        }
        // Read only the six packaged examples, through the normal UI. Never
        // accept paths or test input from a user's project or home directory.
        let names = ["framework", "mechanism", "motivation", "network", "forecast", "ablation"]
        try await waitFor("document.hasFocus() && document.querySelectorAll('#ws-page .ws-card').length>=6")
        try await waitFor("[...document.querySelectorAll('#ws-nav button')].map(b=>b.getAttribute('aria-label')).join('|')==='首页|我的项目|典型图库|个人模板库|我的收藏|回收站|设置'")
        print("PASS  WebKit default sidebar · seven entries, project and personal template labels")
        try await paperButton("#ws-nav [data-go=\"nav:personal\"]")
        try await waitFor("document.querySelector('#ws-grid .ws-none') != null")
        try await paperButton("#ws-nav [data-go=\"nav:gallery\"]")
        let transformer = "#ws-grid article:has([data-go=\"star:transformer-2017\"])"
        try await paperButton(transformer)
        try await waitFor("document.querySelectorAll('#ws-grid .ws-card img').length===2")
        try await captureSmoke("transformer")
        print("PASS  WebKit fresh installation · two built-in Transformer templates and empty personal gallery")
        try await paperButton("#ws-nav [data-go=\"nav:home\"]")
        for (i, name) in names.enumerated() {
            captured = nil
            try await paperButton("#ws-page [data-go=\"example:\(i)\"]")
            try await waitFor("!document.body.classList.contains('in-desk')")
            menuCommand("saveAs")
            for _ in 0..<60 {
                if captured != nil { break }
                try await Task.sleep(for:.milliseconds(25))
            }
            guard let (_, source) = captured else { smokeFail("无法读取样例 \(name)") }
            try source.write(to:project.appendingPathComponent(name + ".sfig"))
            try await paperButton("#tabstrip [data-go=back]")
        }
        smokeDirectory = project
        try await paperButton("#ws-nav [data-go=\"nav:personal\"]")
        try await click("#ws-page [data-go=libFolder]", right: false)
        try await waitFor("document.querySelectorAll('.ws-dialog[open] .ws-line').length===6")
        try await captureSmoke("library-folder")
        try await paperButton(".ws-dialog[open] [data-choice=\"0\"]")
        try await waitFor("document.querySelectorAll('#ws-grid .ws-card').length===6")
        try await paperButton("#ws-nav [data-go=\"nav:gallery\"]")
        try await paperButton(transformer)
        try await waitFor("document.querySelectorAll('#ws-grid .ws-card').length===2")
        print("PASS  WebKit directory input · six independent library previews")
        // Exercise the retained paper workflow only in this temporary test window.
        _ = try await web.evaluateJavaScript("window.ccfShowExtensionNav = true")
        menuCommand("openFolder")
        try await waitFor("document.querySelectorAll('#ws-files .ws-card').length===6")
        try await paperButton("#ws-nav [data-go=\"nav:paper\"]")
        try await paperButton("[data-paper=add]")
        try await paperButton(".pp-dialog[open] [data-all]")
        let confirm = ".pp-dialog[open] [data-paper=confirm]"
        try await paperButton(confirm)
        try await paperButton(".ws-dialog[open] [data-choice=\"0\"]")
        try await waitFor("document.querySelectorAll('.pp-card').length===6 && !document.querySelector('dialog[open]')")
        let framework = ".pp-card:has(small[title=\"framework.sfig\"])"
        try await paperButton(framework + " [data-paper=edit]")
        _ = try await web.evaluateJavaScript("""
            document.querySelector('.pp-dialog[open] [name=columns]').value='double'
            document.querySelector('.pp-dialog[open] [name=caption]').value='Illustration with 10% noise & sparse masks'
            true
            """)
        try await paperButton(confirm)
        try await waitFor("document.querySelector('\(framework)').textContent.includes('178 mm') && !document.querySelector('dialog[open]')")
        smokeDirectory = output
        try await paperButton("[data-paper=choose]")
        try await waitFor("document.querySelector('.pp-destname').textContent.includes('Submission') && !document.querySelector('[aria-busy=true]')")
        try await captureSmoke("paper")
        try await executePaperExport(pending:false)
        let first = try outputFiles(output, names)
        try await paperButton(framework + " .pp-thumb")
        try await waitFor("!document.body.classList.contains('in-desk') && document.querySelector('#paper [data-id=text_tokenizer]')")
        try await contextAction(at: "#paper [data-id=text_tokenizer]", command: "editText")
        try await waitFor("document.activeElement.matches('#dialog textarea')")
        _ = try await web.evaluateJavaScript("document.querySelector('#dialog textarea').value='Token Split'; true")
        try await paperButton("#dialog [data-act=ok]")
        try await waitFor("document.querySelector('#paper [data-id=text_tokenizer]').textContent.includes('Token Split')")
        try await paperButton("#tabstrip [data-go=back]")
        try await waitFor("document.querySelector('\(framework)')?.textContent.includes('未保存')")
        try await paperButton("[data-paper=last]")
        try await waitFor("document.querySelector('.pp-destname').textContent.includes('Submission') && !document.querySelector('[aria-busy=true]')")
        try await executePaperExport(pending:true)
        let second = try outputFiles(output, names)
        for (key, (bytes, id, time)) in first {
            guard let updated = second[key] else { smokeFail("导出物丢失 \(key)") }
            if key == "figures/framework.pdf" {
                guard updated.0 != bytes, updated.1 != id, let text = PDFDocument(data:updated.0)?.string,
                      text.filter({ !$0.isWhitespace }).contains("TokenSplit") else { smokeFail("框架图未替换文本") }
            } else if updated.0 != bytes || updated.1 != id || updated.2 != time {
                smokeFail("无关文件被改写 \(key)")
            }
        }
        let saved = try String(contentsOf:project.appendingPathComponent("framework.sfig"), encoding: .utf8)
        guard saved.contains("Token Split") else { smokeFail("增量导出没有保存修改后的图稿") }
        if CommandLine.arguments.contains("--snapshot") {
            let proof = fs.temporaryDirectory.appendingPathComponent("CCF-Paper-" + UUID().uuidString)
            try fs.copyItem(at: output, to: proof)
            print("OUTPUT  \(proof.path)")
        }
        print("PASS  WKWebView · six example PDFs reopened with PDFKit · 85/178 mm · escaped LaTeX labels · pending edit saved · only framework.pdf replaced · five PDF files & figures.tex retain bytes, inode and mtime")
    }
}
