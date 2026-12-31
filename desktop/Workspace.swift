import Darwin
import Foundation

struct WorkspaceError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

// Only the panel and Finder callbacks can mint a capability. Nothing in a project
// manifest is interpreted as an absolute path or passed to open() as one.
actor Workspace {
    typealias Entry = [String: any Sendable]

    struct Request: Sendable {
        let op: String
        let root, path, destination, expected, text, base64: String?
        let createOnly: Bool

        init(_ body: [String: Any]) {
            op = body["op"] as? String ?? ""
            root = body["root"] as? String
            path = body["path"] as? String
            destination = body["to"] as? String
            expected = body["expected"] as? String
            createOnly = body["expected"] is NSNull
            text = body["text"] as? String
            base64 = body["base64"] as? String
        }
    }

    private struct Grant: Codable {
        let directory: URL
        let identity: String
        let file: String?
    }

    private let preferences: UserDefaults?
    private var grants = [String: Grant]()
    private let limit = 128 * 1024 * 1024
    private let key = "directoryGrants.v1"
    private let extensions = ["sfig", "sproj", "slib", "pdf", "png", "svg", "tex", "zip"]
    private let conflict = WorkspaceError("文件已更改、移走或重名。请刷新后比较差异，或另存为新文件。")

    init(temporary: Bool) {
        preferences = temporary ? nil : .standard
        if let data = preferences?.data(forKey: key),
           let saved = try? JSONDecoder().decode([String: Grant].self, from: data) {
            grants = saved
        }
    }

    private func persist() {
        if let preferences, let data = try? JSONEncoder().encode(grants) {
            preferences.set(data, forKey: key)
        }
    }

    private func systemError(_ target: String) -> WorkspaceError {
        let message = String(cString: strerror(errno))
        return WorkspaceError("\(target) 无法访问。请检查文件、磁盘权限和可用空间。\(message)")
    }

    private func identity(_ info: stat) -> String {
        let birth = info.st_birthtimespec
        return "\(info.st_dev)-\(info.st_ino)-\(birth.tv_sec)-\(birth.tv_nsec)"
    }

    private func stamp(_ info: stat) -> String {
        let m = info.st_mtimespec, c = info.st_ctimespec
        return "\(identity(info)):\(info.st_size):\(m.tv_sec):\(m.tv_nsec):\(c.tv_sec):\(c.tv_nsec)"
    }

    private func metadata(_ fd: Int32) throws -> stat {
        var info = stat()
        guard fstat(fd, &info) == 0 else { throw systemError("文件") }
        return info
    }

    private func lookup(_ parent: Int32, _ name: String) throws -> stat? {
        var info = stat()
        if fstatat(parent, name, &info, AT_SYMLINK_NOFOLLOW) == 0 { return info }
        if errno == ENOENT { return nil }
        throw systemError(name)
    }

    private func entry(_ info: stat, _ path: String, _ parent: Int32, _ name: String) -> Entry {
        let m = info.st_mtimespec
        return ["id": identity(info), "stamp": stamp(info), "dir": info.st_mode & S_IFMT == S_IFDIR,
                "path": path, "size": info.st_size, "mtime": m.tv_sec * 1000 + m.tv_nsec / 1_000_000,
                "writable": faccessat(parent, name, W_OK, AT_SYMLINK_NOFOLLOW) == 0 &&
                    faccessat(parent, ".", W_OK, 0) == 0]
    }

    private func component(_ name: String) -> Bool {
        !name.isEmpty && name != "." && name != ".." && name.utf8.count <= 255 &&
        name.rangeOfCharacter(from: CharacterSet(charactersIn: "/:\\").union(.controlCharacters)) == nil
    }

    private func segments(_ path: String) throws -> [String] {
        let parts = path.components(separatedBy: "/")
        guard parts.count <= 64, parts.allSatisfy(component) else {
            throw WorkspaceError("请使用项目内的相对路径，且不要包含空段、上级目录或特殊分隔符。")
        }
        return parts
    }

    private func allowed(_ path: String) -> Bool {
        path.hasPrefix(".ccf/") || path == ".sproj" || extensions.contains((path as NSString).pathExtension.lowercased())
    }

    private func rootDescriptor(_ grant: Grant) throws -> Int32 {
        let fd = open(grant.directory.path, O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW_ANY)
        guard fd >= 0 else { throw WorkspaceError("原目录已离线、移动或无权访问。请连接磁盘或重新选择文件夹。") }
        guard let info = try? metadata(fd), identity(info) == grant.identity else {
            close(fd)
            throw WorkspaceError("原目录已被替换，请重新选择文件夹。")
        }
        return fd
    }

    private func resolve(_ root: String?) throws -> Grant {
        guard let root, let grant = grants[root] else { throw WorkspaceError("需要重新选择并授权文件夹或图稿。") }
        return grant
    }

    private func authorize(_ directory: URL, file: String? = nil) throws -> String {
        guard directory.isFileURL else { throw WorkspaceError("请选择本地目录。") }
        // Foundation aliases /private/var back to /var. Keep the actual
        // canonical path for O_NOFOLLOW_ANY, including macOS temporary roots.
        guard let resolved = realpath(directory.path, nil) else { throw systemError(directory.lastPathComponent) }
        defer { free(resolved) }
        let url = URL(fileURLWithPath: String(cString: resolved), isDirectory: true)
        let fd = open(url.path, O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW_ANY)
        guard fd >= 0 else { throw systemError(url.lastPathComponent) }
        defer { close(fd) }
        let id = try identity(metadata(fd))
        if let old = grants.first(where: { $0.value.directory == url && $0.value.identity == id && $0.value.file == file }) {
            return old.key
        }
        let token = UUID().uuidString
        grants[token] = Grant(directory: url, identity: id, file: file)
        persist()
        return token
    }

    func pick(_ directory: URL, newName: String? = nil) throws -> Entry {
        var url = directory
        if let newName {
            guard component(newName), !newName.hasPrefix("."), !newName.trimmingCharacters(in: .whitespaces).isEmpty
            else { throw WorkspaceError("请使用非隐藏的项目名，不含斜杠或冒号。") }
            url = directory.appendingPathComponent(newName, isDirectory: true)
            guard Darwin.mkdir(url.path, 0o755) == 0 else {
                if errno == EEXIST { throw WorkspaceError("该项目名已存在，请更换名称或直接打开已有文件夹。") }
                throw systemError(newName)
            }
        }
        return try reopen(authorize(url))
    }

    func reopen(_ token: String) throws -> Entry {
        let grant = try resolve(token)
        guard grant.file == nil else { throw WorkspaceError("单图权限不能打开整个文件夹。") }
        close(try rootDescriptor(grant))
        return ["root": token, "name": grant.directory.lastPathComponent, "path": grant.directory.path]
    }

    func single(_ url: URL) throws -> Entry {
        let name = url.lastPathComponent
        guard url.isFileURL, ["sfig", "json"].contains(url.pathExtension.lowercased()), component(name)
        else { throw WorkspaceError("请选择本地 .sfig 或 .json 文件。") }
        let token = try authorize(url.deletingLastPathComponent(), file: name)
        let grant = try resolve(token)
        let fd = try rootDescriptor(grant)
        defer { close(fd) }
        var data = try read(fd, name, path: name)
        data["root"] = token
        return data
    }

    // Open each directory separately. A renamed/symlinked child never turns a
    // later relative operation into an unrestricted path outside the project.
    private func withParent<T>(_ root: Int32, _ parts: [String], create: Bool = false,
                               _ action: (Int32, String) throws -> T) throws -> T {
        var fd = root
        defer { if fd != root { close(fd) } }
        for part in parts.dropLast() {
            if create, mkdirat(fd, part, 0o755) != 0, errno != EEXIST { throw systemError(part) }
            let child = openat(fd, part, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
            guard child >= 0 else { throw systemError(part) }
            if fd != root { close(fd) }
            fd = child
        }
        return try action(fd, parts.last!)
    }

    private func scan(_ fd: Int32, prefix: String, depth: Int, into entries: inout [Entry]) throws {
        guard depth < 64 else { throw WorkspaceError("子目录层级超过 64 层，请选择更具体的项目文件夹。") }
        let copy = dup(fd)
        guard copy >= 0 else { throw systemError(prefix) }
        guard let stream = fdopendir(copy) else { close(copy); throw systemError(prefix) }
        defer { closedir(stream) }
        while true {
            errno = 0
            guard let item = readdir(stream) else {
                if errno != 0 { throw systemError(prefix) }
                break
            }
            let name = withUnsafeBytes(of: &item.pointee.d_name) { raw in
                String(decoding: raw.prefix(Int(item.pointee.d_namlen)), as: UTF8.self)
            }
            if !component(name) || (name.hasPrefix(".") && name != ".ccf" && name != ".sproj") { continue }
            let path = prefix + name
            guard let info = try lookup(fd, name) else { continue }
            let kind = info.st_mode & S_IFMT
            if kind == S_IFDIR {
                if ["app", "bundle", "framework", "photoslibrary", "xcodeproj"].contains((name as NSString).pathExtension.lowercased()) { continue }
                let child = openat(fd, name, O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC)
                if child < 0 {
                    if errno == ENOENT { continue }
                    throw systemError(path)
                }
                defer { close(child) }
                entries.append(entry(info, path, fd, name))
                try scan(child, prefix: path + "/", depth: depth + 1, into: &entries)
            } else if kind == S_IFREG && allowed(path) {
                entries.append(entry(info, path, fd, name))
            }
        }
    }

    private func read(_ fd: Int32, _ name: String, path: String) throws -> Entry {
        let file = openat(fd, name, O_RDONLY | O_NONBLOCK | O_NOFOLLOW | O_CLOEXEC)
        guard file >= 0 else { throw systemError(path) }
        let handle = FileHandle(fileDescriptor: file, closeOnDealloc: true)
        defer { try? handle.close() }
        let before = try metadata(file)
        guard before.st_mode & S_IFMT == S_IFREG, before.st_size <= limit else {
            throw WorkspaceError("仅支持 128 MiB 以内的普通文件。")
        }
        let bytes = try handle.read(upToCount: limit + 1) ?? Data()
        guard bytes.count == before.st_size, let after = try lookup(fd, name), stamp(before) == stamp(after)
        else { throw conflict }
        guard let text = String(data: bytes, encoding: .utf8) else { throw WorkspaceError("文件编码须为 UTF-8。") }
        var result = entry(after, path, fd, name)
        result["text"] = text
        return result
    }

    private func check(_ parent: Int32, _ name: String, _ request: Request) throws -> stat? {
        guard let info = try lookup(parent, name) else {
            if request.createOnly && request.op == "write" { return nil }
            throw conflict
        }
        guard info.st_mode & S_IFMT == S_IFREG, stamp(info) == request.expected else { throw conflict }
        guard faccessat(parent, name, W_OK, AT_SYMLINK_NOFOLLOW) == 0 else { throw WorkspaceError("文件只读，请另存或检查权限。") }
        return info
    }

    private func write(_ parent: Int32, _ name: String, path: String, request: Request) throws -> Entry {
        let old = try check(parent, name, request)
        let bytes: Data
        if let text = request.text { bytes = Data(text.utf8) }
        else if let base64 = request.base64, let binary = Data(base64Encoded: base64) { bytes = binary }
        else { throw WorkspaceError("文件内容无效。") }
        if bytes.count > limit && request.text != nil { throw WorkspaceError("源文件超过 128 MiB。") }
        let temporary = ".ccf-" + UUID().uuidString + ".tmp"
        let temp = openat(parent, temporary, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC, 0o600)
        guard temp >= 0 else { throw systemError(path) }
        defer { unlinkat(parent, temporary, 0) }
        let handle = FileHandle(fileDescriptor: temp, closeOnDealloc: true)
        try handle.write(contentsOf: bytes)
        if let old, fchmod(temp, old.st_mode & 0o777) != 0 { throw systemError(path) }
        try handle.synchronize()
        try handle.close()
        _ = try check(parent, name, request)
        let flags: UInt32 = old == nil ? UInt32(RENAME_EXCL) : 0
        guard renameatx_np(parent, temporary, parent, name, flags) == 0 else { throw systemError(path) }
        guard let info = try lookup(parent, name) else { throw conflict }
        return entry(info, path, parent, name)
    }

    func run(_ request: Request) throws -> any Sendable {
        let grant = try resolve(request.root)
        if request.op == "forget" {
            grants.removeValue(forKey: request.root!)
            persist()
            return true
        }
        if let file = grant.file {
            guard ["read", "write", "reveal"].contains(request.op), file == request.path,
                  !request.createOnly else { throw WorkspaceError("只允许访问所选图稿。") }
        }
        let root = try rootDescriptor(grant)
        defer { close(root) }
        if request.op == "scan" {
            var result = [Entry]()
            try scan(root, prefix: "", depth: 0, into: &result)
            return result
        }
        let path = request.path ?? ""
        if request.op == "reveal", path.isEmpty { return grant.directory }
        let parts = try segments(path)
        if request.op != "mkdir" && request.op != "reveal" && grant.file == nil && !allowed(path) {
            throw WorkspaceError("仅允许访问图稿、项目资源和导出文件。")
        }
        return try withParent(root, parts, create: request.op == "write" && request.createOnly) { fd, name -> any Sendable in
            switch request.op {
            case "read": return try read(fd, name, path: path)
            case "write": return try write(fd, name, path: path, request: request)
            case "mkdir":
                guard mkdirat(fd, name, 0o755) == 0 else { throw systemError(path) }
                return true
            case "move":
                let target = request.destination ?? ""
                let destination = try segments(target)
                guard allowed(target) else { throw WorkspaceError("请保留文件类型。") }
                _ = try check(fd, name, request)
                return try withParent(root, destination, create: true) { out, filename in
                    guard renameatx_np(fd, name, out, filename, UInt32(RENAME_EXCL)) == 0 else { throw systemError(target) }
                    guard let info = try lookup(out, filename) else { throw conflict }
                    return entry(info, target, out, filename)
                }
            case "reveal":
                guard let info = try lookup(fd, name), info.st_mode & S_IFMT != S_IFLNK else { throw conflict }
                return grant.directory.appendingPathComponent(path)
            default: throw WorkspaceError("未知目录操作。")
            }
        }
    }
}
