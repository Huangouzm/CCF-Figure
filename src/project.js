import { uid, basename, parent, join, manifest, storage, filename } from './workfiles.js'
import { parse, parseJSON, serialize } from './engine/index.js'
import { relative, unzip, zip } from './archive.js'
async function contentKey(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
export const emptyProject = (name) => ({ version: 1, id: uid(), name, figures: [] })
export const visibleFile = (path) => /\.sfig$/i.test(path) && !path.split('/').some((k) => k.startsWith('.'))
export function projectFrom(text) {
  const p = parseJSON(text),
    ids = new Set(),
    paths = new Set()
  if (p?.version !== 1 || typeof p.name !== 'string' || !Array.isArray(p.figures))
    throw Error('项目清单版本或结构无效，请恢复 project.sproj 备份')
  for (const row of [p, ...p.figures]) {
    if (!row || typeof row.id !== 'string' || !/^[\w-]{1,100}$/.test(row.id) || ids.has(row.id))
      throw Error('无效或重复的项目或图稿 ID')
    ids.add(row.id)
    if (row === p) continue
    if (
      !visibleFile(relative(row.path)) ||
      typeof row.title !== 'string' ||
      (row.trash && !/^\.ccf\/trash\/[\w-]+\.sfig$/.test(relative(row.trash)))
    )
      throw Error('项目中的图稿路径或标题无效')
    if (row.tags !== undefined && (!Array.isArray(row.tags) || row.tags.some((t) => typeof t !== 'string')))
      throw Error('无效的图稿标签')
    if (row.trash || row.detached) continue
    if (paths.has(row.path)) throw Error('项目中存在重复路径 ' + row.path)
    paths.add(row.path)
  }
  return p
}
export function available(path, paths) {
  const taken = new Set([...paths].map((p) => p.normalize('NFC').toLowerCase()))
  const has = (p) => taken.has(p.normalize('NFC').toLowerCase())
  let candidate = path
  for (let i = 2; has(candidate); i++) candidate = path.replace(/\.sfig$/i, ' ' + i + '.sfig')
  return candidate
}
export function matchFiles(project, entries) {
  const rows = project.figures.filter((f) => !f.trash && !f.detached)
  const rest = new Map(entries.filter((e) => !e.dir && visibleFile(e.path)).map((e) => [e.path, e]))
  const linked = new Map(),
    issues = []
  function link(f, e) {
    if (e.stamp !== f.stamp) delete f.digest
    Object.assign(f, { path: e.path, fileId: e.id, stamp: e.stamp })
    linked.set(f.id, e)
    rest.delete(e.path)
  }
  for (const f of rows) {
    const e = rest.get(f.path)
    if (e && ((f.fileId && e.id && f.fileId === e.id) || (!f.fileId && !e.id && f.stamp === e.stamp)))
      link(f, e)
  }
  // Require an unambiguous one-to-one match, even with hard links.
  for (const f of rows) {
    if (linked.has(f.id) || !f.fileId) continue
    const hits = [...rest.values()].filter((e) => e.id === f.fileId)
    if (hits.length === 1 && rows.filter((x) => x.fileId === f.fileId).length === 1) link(f, hits[0])
  }
  for (const f of rows) {
    if (linked.has(f.id)) continue
    const e = rest.get(f.path)
    issues.push({ row: f, replacement: e })
    if (e) rest.delete(e.path)
  }
  for (const e of rest.values()) {
    const row = { id: uid(), path: e.path, title: basename(e.path).slice(0, -5) }
    project.figures.push(row)
    link(row, e)
  }
  return { linked, issues }
}
export class Project {
  constructor(folder, confirm) {
    this.folder = folder
    this.confirm = confirm
    this.queue = Promise.resolve()
    this.files = new Map()
    this.docs = new Map()
  }
  async load() {
    const list = await this.folder.scan()
    this.files = new Map(list.map((e) => [e.path, e]))
    const data = this.files.has(manifest) ? await this.folder.read(manifest) : null
    this.record = data ? projectFrom(data.text) : (this.record ?? emptyProject(this.folder.name))
    // A project copied across volumes can have all-new filesystem IDs.
    // Verify the saved content before reusing a path. A mere name is insufficient.
    for (const row of this.record.figures) {
      const entry = this.files.get(row.path)
      if (
        !entry ||
        row.trash ||
        row.detached ||
        !row.digest ||
        (entry.stamp === row.stamp && entry.id === row.fileId)
      )
        continue
      if (row.fileId && list.some((e) => e.id === row.fileId)) continue
      try {
        const actual = await this.folder.read(row.path)
        if (actual.stamp === entry.stamp && row.digest === (await contentKey(actual.text))) {
          row.fileId = entry.id
          row.stamp = entry.stamp
        }
      } catch {}
    }
    this.stamp = data?.stamp ?? null
    this.allowed = !!data
    this.committed = data?.text
    this.reconcile(list)
    return this
  }
  reconcile(list = [...this.files.values()]) {
    Object.assign(this, matchFiles(this.record, list))
    for (const row of this.record.figures) if (row.detached && !row.archived) this.issues.push({ row })
  }
  row(id) {
    const f = this.record.figures.find((f) => f.id === id)
    if (!f) throw Error('找不到这张图稿')
    return f
  }
  rows() {
    return this.record.figures
      .filter((f) => this.linked.has(f.id))
      .map((f) => {
        const e = this.linked.get(f.id)
        return { ...f, stamp: e.stamp, mtime: e.mtime, readonly: e.writable === false }
      })
  }
  async enable() {
    if (!this.allowed) {
      if (
        !(await this.confirm(
          '在「' +
            this.folder.name +
            '」中启用项目管理？将创建 project.sproj 清单，并在需要时创建 .ccf/ 目录存放历史与资源。后续自动管理，原图不会被改写。',
        ))
      )
        throw Error('已取消项目管理，仍可浏览图稿')
      this.allowed = true
    }
  }
  save() {
    const task = this.queue.then(async () => {
      await this.enable()
      for (const row of this.record.figures) {
        if (row.digest || !this.linked.has(row.id)) continue
        try {
          const file = await this.folder.read(row.path)
          if (row.stamp === file.stamp) row.digest = await contentKey(file.text)
        } catch {
          /* Offline/unreadable files keep their previous identity. */
        }
      }
      const text = JSON.stringify(this.record, null, 2)
      projectFrom(text)
      if (this.committed === text) return
      const item = await this.folder.write(manifest, text, this.stamp)
      this.stamp = item.stamp
      this.committed = text
    })
    this.queue = task.catch(() => {})
    return task
  }
  async change(fn) {
    const prev = structuredClone(this.record)
    try {
      await this.enable()
      await fn(this.record)
      await this.save()
    } catch (e) {
      this.record = prev
      this.reconcile()
      throw e
    }
  }
  cacheKey(id) {
    return 'preview:' + this.record.id + ':' + id
  }
  async read(id, force = false) {
    const f = this.row(id),
      e = this.linked.get(id)
    if (!e) throw Error('请先重新关联图稿 ' + f.path)
    const cache = this.docs.get(id)
    if (!force && cache?.stamp === e.stamp && cache.doc) return cache.doc
    const raw = await this.folder.read(f.path)
    if (raw.stamp !== e.stamp) throw Error('图稿已在外部修改，请刷新 ' + f.path)
    const doc = parse(raw.text)
    this.remember(id, e.stamp, doc)
    return doc
  }
  remember(id, stamp, doc) {
    if (this.docs.size > 36) this.docs.delete(this.docs.keys().next().value)
    this.docs.set(id, { stamp, doc })
    storage.set(this.cacheKey(id), doc).catch(() => {})
  }
  attach(f, entry, doc) {
    const { id, stamp, mtime, writable } = entry
    const e = { path: f.path, id, stamp, mtime: mtime || Date.now(), writable }
    if (doc) delete f.digest
    Object.assign(f, { fileId: id, stamp })
    this.files.set(f.path, e)
    this.linked.set(f.id, e)
    if (doc) this.remember(f.id, stamp, doc)
  }
  async ensureCurrent() {
    if (!this.stamp) return
    const last = await this.folder.read(manifest)
    if (last.stamp !== this.stamp)
      throw Error('项目清单已在其他窗口中更改。请返回工作台刷新并核对，或先另存图稿副本。')
  }
  async write(id, doc, stamp) {
    await this.ensureCurrent()
    const f = this.row(id)
    if (this.linked.get(id)?.stamp !== stamp) throw Error('图稿与已打开的版本不同，请先核对')
    const item = await this.folder.write(f.path, serialize(doc), stamp)
    this.attach(f, item, doc)
    if (this.allowed) await this.save()
    return item
  }
  async create(doc, name, dir = '', extras = {}) {
    await this.ensureCurrent()
    const path = available(join(dir, filename(name || doc.name || '未命名图稿')), this.files.keys())
    const item = await this.folder.write(path, serialize(doc), null)
    const f = { id: uid(), title: doc.name || basename(path).slice(0, -5), path, ...extras }
    this.record.figures.push(f)
    this.attach(f, item, doc)
    if (this.allowed) await this.save()
    return f.id
  }
  async move(id, to, kind = 'move') {
    await this.ensureCurrent()
    const f = this.row(id),
      from = f.trash || f.path
    const entry = this.files.get(from)
    if (!entry || (!f.trash && !this.linked.has(id))) throw Error('请先刷新或重新关联图稿')
    if (this.files.has(to)) throw Error('目标已存在，请更换文件名')
    if (kind === 'trash') await this.enable()
    if (kind !== 'trash' && !visibleFile(relative(to))) throw Error('请选择可见的图稿目录')
    await this.folder.move(from, to, entry.stamp)
    this.files.delete(from)
    const target = (await this.folder.scan()).find((e) => e.path === to)
    if (!target) throw Error('文件已移动，请刷新目录')
    this.files.set(to, target)
    if (kind === 'trash') {
      f.trash = to
      this.linked.delete(id)
    } else {
      delete f.trash
      f.path = to
      this.attach(f, target)
    }
    if (this.allowed) await this.save()
  }
  async resolve(id, candidate, keep) {
    const issue = this.issues.find((i) => i.row.id === id)
    if (!issue) throw Error('请刷新项目')
    await this.change((p) => {
      const f = this.row(id)
      if (!keep) {
        f.detached = true
        return
      }
      const path = candidate || issue.replacement?.path,
        e = this.files.get(path)
      if (!e || !visibleFile(path)) throw Error('请选择有效文件')
      const other = p.figures.find((x) => x !== f && !x.trash && !x.detached && x.path === path)
      if (other) {
        other.detached = true
        other.archived = true
      }
      delete f.detached
      delete f.digest
      Object.assign(f, { path, stamp: e.stamp, fileId: e.id })
    })
    this.reconcile()
    await this.save()
  }
}

// A private backup is deliberately separate from a shareable template or paper ZIP.
const resourceFile = (path) => /^\.ccf\/(resources|trash)\/[a-z0-9-]+\.(json|sfig)$/i.test(path)
export async function backupProject(p) {
  const files = Object.create(null)
  for (const e of await p.folder.scan()) {
    if (e.dir || (!visibleFile(e.path) && !resourceFile(e.path) && e.path !== manifest)) continue
    files[e.path] = (await p.folder.read(e.path)).text
  }
  if (!files[manifest]) files[manifest] = JSON.stringify(p.record)
  return zip(files)
}
export async function unpackBackup(blob) {
  const files = await unzip(blob)
  const decode = (x) => new TextDecoder('utf-8', { fatal: true }).decode(x)
  if (!files[manifest]) throw Error('缺少 project.sproj，请选择项目备份 ZIP')
  const project = projectFrom(decode(files[manifest]))
  const content = []
  for (const [path, data] of Object.entries(files)) {
    if (path !== manifest && !visibleFile(path) && !resourceFile(path))
      throw Error('存在不属于项目的文件 ' + path)
    const text = decode(data)
    if (visibleFile(path)) parse(text)
    content.push({ path, text })
  }
  return { project, content }
}
