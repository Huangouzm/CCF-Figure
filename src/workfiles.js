import { relative } from './archive.js'
export const uid = () => crypto.randomUUID()
export const basename = (p) => p.split('/').at(-1)
export const parent = (p) => p.split('/').slice(0, -1).join('/')
export const join = (d, f) => relative(d ? d + '/' + f : f)
export const safeName = (s) =>
  relative(
    s
      .trim()
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
      .slice(0, 170),
  )
export const filename = (s) => safeName(s.replace(/\.sfig$/i, '')) + '.sfig'
export const manifest = 'project.sproj'
export const bridge = globalThis.webkit?.messageHandlers?.workspace
export const supported = !!(bridge || globalThis.showDirectoryPicker)
let db
const fallback = new Map()
async function transaction(key, mode, value) {
  if (!globalThis.indexedDB) {
    if (mode === 'get') return fallback.get(key)
    fallback.set(key, value)
    return
  }
  db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('CCF-Figure.Projects', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('local')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  const connection = await db
  return new Promise((resolve, reject) => {
    const tx = connection.transaction('local', mode === 'get' ? 'readonly' : 'readwrite')
    const store = tx.objectStore('local')
    const r =
      mode === 'get' ? store.get(key) : value === undefined ? store.delete(key) : store.put(value, key)
    tx.oncomplete = () => resolve(r.result)
    tx.onabort = () => reject(tx.error || Error('本机存储失败，请另存备份'))
  })
}
export const storage = { get: (k) => transaction(k, 'get'), set: (k, v) => transaction(k, 'put', v) }
function asBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
export function native(root, name, path) {
  const call = (op, data = {}) => bridge.postMessage({ op, root, ...data })
  return {
    token: root,
    name,
    path,
    scan: () => call('scan'),
    read: (path) => call('read', { path: relative(path) }),
    write: async (path, data, expected = null) =>
      call('write', {
        path: relative(path),
        expected,
        ...(typeof data === 'string' ? { text: data } : { base64: await asBase64(data) }),
      }),
    mkdir: (path) => call('mkdir', { path: relative(path) }),
    move: (path, to, expected) => call('move', { path: relative(path), to: relative(to), expected }),
    reveal: (path) => call('reveal', { path: relative(path) }),
    forget: () => call('forget'),
  }
}
function checkStamp(current, expected) {
  if ((current?.stamp ?? null) !== expected) throw Error('磁盘内容已变化或存在重名文件，请刷新核对')
}
export function virtual(name, token = 'local-' + uid()) {
  const key = 'sandbox:' + token
  const entries = async () => (await storage.get(key)) || {}
  let pending = Promise.resolve()
  function update(change) {
    const work = pending.then(async () => {
      const all = await entries(),
        result = change(all)
      await storage.set(key, all)
      return result
    })
    pending = work.catch(() => {})
    return work
  }
  return {
    name,
    token,
    virtual: true,
    scan: async () =>
      Object.entries(await entries()).map(([path, { id, dir = false, mtime, stamp }]) => ({
        path,
        id,
        dir,
        mtime,
        stamp,
      })),
    read: async (path) => {
      const data = (await entries())[relative(path)]
      if (!data || data.dir) throw Error('文件不可用 ' + path)
      return data
    },
    write: (path, text, expected = null) =>
      update((all) => {
        checkStamp(all[relative(path)], expected)
        return (all[path] = { text, id: all[path]?.id || uid(), stamp: uid(), mtime: Date.now() })
      }),
    mkdir: (path) =>
      update((all) => {
        checkStamp(all[relative(path)], null)
        all[path] = { dir: true, id: uid(), stamp: uid(), mtime: Date.now() }
      }),
    move: (path, to, expected) =>
      update((all) => {
        checkStamp(all[relative(path)], expected)
        checkStamp(all[relative(to)], null)
        all[to] = all[path]
        delete all[path]
      }),
  }
}
const stat = (file) => ({
  mtime: file.lastModified,
  size: file.size,
  stamp: file.lastModified + '-' + file.size,
})
async function locate(root, path, create = false) {
  let dir = root
  for (const k of relative(path).split('/').slice(0, -1)) dir = await dir.getDirectoryHandle(k, { create })
  return dir
}
function webFolder(handle, token) {
  async function get(path) {
    try {
      return await (await locate(handle, path)).getFileHandle(basename(path))
    } catch (e) {
      if (e.name !== 'NotFoundError') throw e
    }
  }
  async function info(h) {
    const file = await h.getFile()
    return { ...stat(file), id: await h.getUniqueId?.() }
  }
  async function scan(dir = handle, prefix = '') {
    const result = []
    for await (const h of dir.values()) {
      if (h.name.startsWith('.') && h.name !== '.ccf') continue
      const path = join(prefix, h.name)
      if (h.kind === 'directory') {
        result.push({ path, dir: true })
        result.push(...(await scan(h, path)))
      } else if (/\.(sfig|sproj|tex|pdf|svg|png|slib)$/i.test(path) || path.startsWith('.ccf/')) {
        result.push({ path, ...(await info(h)) })
      }
    }
    return result
  }
  const api = {
    name: handle.name,
    token,
    scan,
    async read(path) {
      const h = await get(path)
      if (!h) throw Error('文件不存在 ' + path)
      const f = await h.getFile()
      if (f.size > 128 * 1024 * 1024) throw Error('文件超过 128 MiB')
      return {
        ...stat(f),
        text: new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer()),
        id: await h.getUniqueId?.(),
      }
    },
    async write(path, data, expected = null) {
      const old = await get(path)
      checkStamp(old ? await info(old) : null, expected)
      const dir = await locate(handle, path, true)
      const h = old || (await dir.getFileHandle(basename(path), { create: true }))
      const w = await h.createWritable()
      try {
        await w.write(data)
        await w.close()
      } catch (e) {
        await w.abort().catch(() => {})
        throw e
      }
      return info(h)
    },
    async mkdir(path) {
      const d = await locate(handle, path)
      await d.getDirectoryHandle(basename(path), { create: true })
    },
    async move(path, to, expected) {
      const before = await api.read(path)
      checkStamp(before, expected)
      await api.write(to, before.text)
      checkStamp(await api.read(path), expected)
      await (await locate(handle, path)).removeEntry(basename(path))
    },
    forget: () => storage.set('dir:' + token, undefined),
  }
  return api
}
export async function pickDirectory(token, create = false) {
  try {
    if (bridge) {
      const meta = await bridge.postMessage({ op: 'pick', create, ...(token ? { reopen: token } : {}) })
      if (meta) return native(meta.root, meta.name, meta.path)
      return null
    }
    if (!globalThis.showDirectoryPicker) throw Error('浏览器不支持目录访问，请导入副本')
    const opts = { mode: 'readwrite' }
    let h = token ? await storage.get('dir:' + token) : await globalThis.showDirectoryPicker(opts)
    if (!h) throw Error('原授权已失效，请重新选择文件夹')
    if ((await h.queryPermission(opts)) !== 'granted' && (await h.requestPermission(opts)) !== 'granted')
      throw Error('请重新授权文件夹')
    if (!token) {
      for (const t of (await storage.get('handles')) || []) {
        const other = await storage.get('dir:' + t)
        if (other && (await other.isSameEntry(h))) {
          token = t
          break
        }
      }
    }
    if (!token) {
      token = uid()
      await storage.set('dir:' + token, h)
      await storage.set('handles', [token, ...((await storage.get('handles')) || [])])
    }
    return webFolder(h, token)
  } catch (e) {
    if (e.name === 'AbortError') return null
    throw e
  }
}
