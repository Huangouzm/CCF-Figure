import { layout, parse, validate } from './engine/index.js'
import { copySelection, operate } from './operations.js'
import { catalog, component } from './science.js'

export const uid = () => crypto.randomUUID()
const colors = ['fill', 'stroke', 'color']
const ok = (condition, message) => {
  if (!condition) throw Error(message)
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const hex = /^#[0-9a-f]{6}$/i
const validName = (name) =>
  typeof name === 'string' &&
  name === name.trim() &&
  !!name &&
  /^[\p{L}\p{N}_ \-.]{1,64}$/u.test(name) &&
  !Object.hasOwn(Object.prototype, name)
const defaults = {
  fontFamily: 'Arial, sans-serif',
  fontSize: 16,
  titleFont: 'Arial, sans-serif',
  titleSize: 22,
  color: '#1e293b',
  strokeWidth: 1.5,
  radius: 6,
  head: true,
  arrowColor: '#334155',
}
export const initialTheme = () => ({
  name: '论文基础样式',
  active: 'single',
  roles: { Query: '#3268d5', Candidate: '#e97736' },
  single: { ...defaults },
  double: { ...defaults, fontSize: 20, titleSize: 28, strokeWidth: 2 },
})
export function checkTheme(theme) {
  ok(
    theme &&
      ['single', 'double'].includes(theme.active) &&
      typeof theme.name === 'string' &&
      theme.name.trim() &&
      theme.name.length <= 96,
    '请检查主题名称和栏宽',
  )
  ok(
    Object.keys(theme).every((k) => ['single', 'double', 'name', 'active', 'roles'].includes(k)),
    '请检查导入的主题字段',
  )
  for (const key of ['single', 'double']) {
    const p = theme[key]
    ok(
      p &&
        Object.keys(p).every((k) => Object.hasOwn(defaults, k)) &&
        Object.keys(defaults).every((k) => typeof p[k] === typeof defaults[k]),
      '请填写完整的单、双栏样式',
    )
    ok(hex.test(p.arrowColor) && hex.test(p.color), '请使用六位十六进制颜色')
    validate({
      version: '1.0',
      canvas: { width: 10, height: 10 },
      elements: [],
      theme: { fontFamily: p.fontFamily, fontSize: p.fontSize, strokeWidth: p.strokeWidth, radius: p.radius },
      styles: { title: { fontFamily: p.titleFont, fontSize: p.titleSize } },
    })
  }
  ok(theme.roles && typeof theme.roles === 'object' && !Array.isArray(theme.roles), '请提供颜色角色')
  for (const [role, value] of Object.entries(theme.roles)) {
    ok(
      validName(role) && typeof value === 'string' && hex.test(value),
      '角色名限 1–64 个中英文、数字、空格、点、横线或下划线，颜色使用六位十六进制',
    )
  }
  return theme
}
export const getTheme = (project) => checkTheme(structuredClone(project?.resources?.theme || initialTheme()))
const isTitle = (n) =>
  n.meta?.ccfText === 'title' ||
  (n.meta?.ccfText !== 'body' &&
    /(^|[\s._-])(title|heading|标题)([\s._-]|$)/i.test(n.id + ' ' + (n.name || '')))
export function extractTheme(doc, source = initialTheme()) {
  const theme = structuredClone(source),
    p = theme[theme.active]
  const entries = [...layout(doc).values()].filter((e) => !e.hidden)
  function frequent(list, key, fallback) {
    const stats = new Map()
    for (const e of list) {
      const value = key === 'head' ? e.node.head !== false : e.style[key]
      if (colors.includes(key) && !hex.test(value)) continue
      stats.set(value, (stats.get(value) || 0) + 1)
    }
    return [...stats].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback
  }
  const text = entries.filter((e) => ['block', 'text'].includes(e.node.type))
  const title = text.filter((e) => isTitle(e.node)),
    body = text.filter((e) => !isTitle(e.node))
  const edges = entries.filter((e) => e.node.type === 'arrow')
  for (const key of ['fontFamily', 'fontSize', 'color']) p[key] = frequent(body, key, p[key])
  p.titleFont = frequent(title, 'fontFamily', p.fontFamily)
  p.titleSize = frequent(title, 'fontSize', p.titleSize)
  p.strokeWidth = frequent(
    entries.filter(
      (e) =>
        !['group', 'text', 'image'].includes(e.node.type) &&
        e.style.stroke !== 'none' &&
        e.style.strokeWidth > 0,
    ),
    'strokeWidth',
    p.strokeWidth,
  )
  p.radius = frequent(
    entries.filter((e) => ['block', 'rect'].includes(e.node.type)),
    'radius',
    p.radius,
  )
  p.head = frequent(edges, 'head', p.head)
  p.arrowColor = frequent(edges, 'stroke', p.arrowColor)
  for (const { node } of entries)
    for (const key of colors) {
      const binding = node.meta?.ccfRole?.[key]
      if (
        binding &&
        validName(binding.name) &&
        hex.test(binding.value) &&
        binding.value === node.style?.[key]
      )
        theme.roles[binding.name] = binding.value
    }
  theme.name = (doc.name || '提取的样式').slice(0, 96)
  return checkTheme(theme)
}

// A materialized value travels with the figure. If an author edits that field
// afterwards, it is a local override, even when two roles share a color.
function eligible(map, e) {
  if (e.locked || e.hidden || ['group', 'image'].includes(e.node.type)) return false
  for (let n = e.node; n; n = n && map.get(n.id).parent) {
    if (['heatmap', 'attention', 'formula'].includes(n.meta?.component?.kind)) return false
  }
  return true
}
function paintable(e, key) {
  if (key === 'color') return ['text', 'block'].includes(e.node.type)
  if (key === 'stroke') return e.node.type !== 'text' && e.style.strokeWidth > 0
  return key === 'fill' && !e.style.gradient && !['text', 'arrow'].includes(e.node.type)
}
export function bindRole(doc, ids, key, name, value) {
  ok(colors.includes(key), '请选择填充、描边或文字')
  if (name) ok(validName(name) && hex.test(value), '请先在项目主题里保存角色色')
  const next = structuredClone(doc),
    map = layout(next)
  let count = 0
  const visit = (e) => {
    if (!e) return
    if (e.node.children) {
      e.children.forEach(visit)
      return
    }
    if (!eligible(map, e)) return
    const n = e.node
    if (!name) {
      if (!n.meta?.ccfRole?.[key]) return
      delete n.meta.ccfRole[key]
      if (!Object.keys(n.meta.ccfRole).length) delete n.meta.ccfRole
    } else {
      if (!paintable(e, key)) return
      n.style = { ...n.style, [key]: value }
      n.meta = { ...n.meta, ccfRole: { ...n.meta?.ccfRole, [key]: { name, value } } }
    }
    count++
  }
  ids.forEach((id) => visit(map.get(id)))
  ok(count, '当前选区没有可绑定的此类属性，请换一个图元或颜色通道')
  return validate(next)
}
export function planTheme(doc, theme, mode = 'roles', role = '') {
  checkTheme(theme)
  const next = structuredClone(doc),
    map = layout(next),
    changed = [],
    p = theme[theme.active]
  for (const e of map.values()) {
    if (!eligible(map, e)) continue
    const n = e.node,
      values = {}
    for (const key of colors) {
      const r = n.meta?.ccfRole?.[key]
      if (
        !r ||
        typeof r.value !== 'string' ||
        !validName(r.name) ||
        !paintable(e, key) ||
        !Object.hasOwn(theme.roles, r.name) ||
        (role && r.name !== role)
      )
        continue
      const value = theme.roles[r.name]
      if (n.style?.[key] !== r.value || value === r.value) continue
      values[key] = value
      r.value = value
    }
    let head = false
    const applied = { ...n.meta?.ccfTheme }
    if (mode !== 'roles') {
      function apply(key, v) {
        if (e.style[key] === v || n.meta?.ccfRole?.[key]) return
        // Preserve explicit local and inherited settings by default.
        if (mode !== 'replace' && (applied[key] === undefined || applied[key] !== n.style?.[key])) {
          for (let a = n; a; a = map.get(a.id).parent) {
            if (a.style?.[key] !== undefined || (a.styleRef && doc.styles[a.styleRef][key] !== undefined))
              return
          }
        }
        values[key] = v
        applied[key] = v
      }
      if (['text', 'block'].includes(n.type)) {
        apply('fontFamily', isTitle(n) ? p.titleFont : p.fontFamily)
        apply('fontSize', isTitle(n) ? p.titleSize : p.fontSize)
        apply('color', p.color)
      }
      if (['rect', 'block'].includes(n.type)) apply('radius', p.radius)
      if (n.type !== 'text' && e.style.stroke !== 'none' && e.style.strokeWidth > 0)
        apply('strokeWidth', p.strokeWidth)
      if (n.type === 'arrow') {
        if (e.style.stroke !== 'none') apply('stroke', p.arrowColor)
        if (
          (n.head ?? true) !== p.head &&
          (n.head === undefined || n.head === applied.head || mode === 'replace')
        ) {
          n.head = p.head
          applied.head = p.head
          head = true
        }
      }
    }
    if (mode !== 'roles' && Object.keys(applied).length) n.meta = { ...n.meta, ccfTheme: applied }
    if (Object.keys(values).length) n.style = { ...n.style, ...values }
    if (head || Object.keys(values).length) changed.push(n.id)
  }
  return { doc: validate(next), changed }
}
export function themedCopy(doc, project) {
  if (!project?.resources?.theme) return structuredClone(doc)
  const theme = getTheme(project),
    p = theme[theme.active]
  const next = planTheme(doc, theme, 'styles').doc
  if (!doc.elements.length) {
    next.theme = {
      ...doc.theme,
      fontFamily: p.fontFamily,
      fontSize: p.fontSize,
      color: p.color,
      radius: p.radius,
      strokeWidth: p.strokeWidth,
    }
  }
  return validate(next)
}

const snapshotPattern = /^\.ccf\/resources\/[a-z0-9-]+\.json$/i
export async function writeAsset(ctx, value) {
  const text = JSON.stringify(value)
  ok(text.length <= 32 * 1024 * 1024, '资源过大，请拆分到 32 Mi 字符以内')
  const snapshot = '.ccf/resources/' + uid() + '.json'
  await ctx.file.write(snapshot, text)
  return { snapshot, bytes: new TextEncoder().encode(text).length }
}
export async function readAsset(ctx, entry) {
  ok(snapshotPattern.test(entry?.snapshot), '资源路径不合法')
  return ctx.file.read(entry.snapshot)
}
export async function readSnapshot(ctx, entry) {
  return parse(await readAsset(ctx, entry))
}
export async function prune(ctx, entries) {
  const live = new Set(),
    { versions = [], library = [], references = [], batch } = ctx.project.resources || {}
  for (const item of [...versions, ...library, ...references]) live.add(item.snapshot)
  for (const item of batch?.rows || []) {
    live.add(item.before.snapshot)
    live.add(item.after.snapshot)
  }
  for (const { snapshot } of entries)
    if (!live.has(snapshot) && snapshotPattern.test(snapshot)) {
      try {
        await ctx.file.remove(snapshot)
      } catch {
        ctx.toast('旧快照未能移入回收站，请检查目录权限')
      }
    }
}
export async function updateResources(ctx, changes) {
  const project = ctx.project,
    previous = project.resources
  project.resources = { ...previous, ...changes }
  try {
    await ctx.save()
  } catch (e) {
    project.resources = previous
    throw e
  }
}
export function trimVersions(versions, keep) {
  ok(Number.isInteger(keep) && keep >= 0 && keep <= 500, '自动历史保留数应为 0 至 500 的整数')
  const counts = new Map()
  return versions.filter((v) => {
    if (!v.auto) return true
    const count = (counts.get(v.figureId) || 0) + 1
    counts.set(v.figureId, count)
    return count <= keep
  })
}
export async function setVersions(ctx, items, keep = ctx.project.resources?.keep ?? 10) {
  const versions = trimVersions(items, keep),
    retained = new Set(versions.map((v) => v.id))
  const expired = (ctx.project.resources?.versions || []).filter((v) => !retained.has(v.id))
  await updateResources(ctx, { versions, keep })
  await prune(ctx, expired)
}
export async function saveSnapshot(ctx, figureId, doc, name, auto = false) {
  ok(figureId && typeof name === 'string' && name.trim(), '请先保存图稿并填写版本名')
  if (auto && ctx.project.resources?.keep === 0) return
  const asset = await writeAsset(ctx, validate(doc))
  const item = { ...asset, id: uid(), figureId, name: name.trim().slice(0, 128), time: Date.now(), auto }
  try {
    await setVersions(ctx, [item, ...(ctx.project.resources?.versions || [])])
  } catch (e) {
    await prune(ctx, [asset])
    throw e
  }
  return item
}
export function cloneVersions(project, fromId, toId) {
  const items = project.resources?.versions
  if (!items || fromId === toId) return
  project.resources.versions = [
    ...items.filter((v) => v.figureId === fromId).map((v) => ({ ...v, id: uid(), figureId: toId })),
    ...items,
  ]
}
export async function restoreVersion(ctx, entry) {
  const f = ctx.figures().find((f) => f.id === entry.figureId)
  ok(f && !f.readonly, '原图不可写，请从历史版本创建副本')
  ok(!f.dirty, '请先保存编辑器中的修改，或从历史版本创建副本')
  const stamp = f.stamp
  const [doc, old] = await Promise.all([readSnapshot(ctx, entry), ctx.read(f.id, true)])
  if (same(doc, old)) return false
  await saveSnapshot(ctx, f.id, old, '恢复前 · ' + new Date().toLocaleString())
  await ctx.write(f.id, doc, stamp)
  return true
}

function conflict(f) {
  return !f ? '已失联' : f.readonly ? '只读' : f.dirty ? '有未保存的修改' : ''
}
export async function previewBatch(ctx, theme, mode = 'roles', role = '') {
  checkTheme(theme)
  const rows = []
  for (const f of ctx.figures()) {
    try {
      const stamp = f.stamp
      const before = await ctx.read(f.id, true)
      const { doc: after, changed } = planTheme(before, theme, mode, role)
      if (changed.length)
        rows.push({ id: f.id, path: f.path, stamp, before, after, changed, error: conflict(f) })
    } catch (e) {
      rows.push({ id: f.id, path: f.path, error: e.message, changed: [] })
    }
  }
  return rows
}
async function preflight(ctx, rows) {
  const errors = []
  for (const row of rows) {
    try {
      const f = ctx.figures().find((f) => f.id === row.id)
      const reason = row.error || conflict(f)
      if (reason) throw Error(reason)
      if (row.stamp !== f.stamp || !same(row.before, await ctx.read(row.id, true)))
        throw Error('文件在预览后变化，请重新预览')
    } catch (e) {
      errors.push((row.path || row.id) + ' · ' + e.message)
    }
  }
  ok(!errors.length, '整批暂停，请处理冲突或手动排除后再试。' + errors.join('，'))
}
const assetsOf = (batch) => (batch?.rows || []).flatMap((r) => [r.before, r.after])
// When a process exits between writes, keep the proposed pair for every
// figure. Recovery never replaces a figure that differs from BOTH snapshots.
export async function undoBatch(ctx) {
  const batch = ctx.project.resources?.batch
  ok(batch?.rows?.length, '暂无可撤回的操作')
  const restore = []
  for (const row of batch.rows) {
    const f = ctx.figures().find((f) => f.id === row.id)
    ok(f, '暂停撤回，请先重新关联 ' + row.path)
    const stamp = f.stamp
    const current = await ctx.read(row.id, true)
    const before = await readSnapshot(ctx, row.before)
    if (same(before, current)) continue
    ok(!conflict(f), '暂停撤回，请先处理 ' + row.path + ' ' + conflict(f))
    const after = await readSnapshot(ctx, row.after)
    ok(same(current, after), '图稿在批次后已修改，请先保存副本并恢复到批次后的版本。' + row.path)
    restore.push({ id: row.id, stamp, before })
  }
  for (const row of restore) await ctx.write(row.id, row.before, row.stamp)
  const laterTheme = batch.applied && !batch.pending && !same(ctx.project.resources.theme, batch.applied)
  await updateResources(ctx, { batch: null, ...(laterTheme ? {} : { theme: batch.previous || null }) })
  await prune(ctx, assetsOf(batch))
  return restore.length
}
export async function commitBatch(ctx, theme, rows) {
  checkTheme(theme)
  const previous = ctx.project.resources?.theme,
    old = ctx.project.resources?.batch
  ok(!old?.pending, '请先恢复上次未完成的变更')
  ok(rows.length, '至少选择一张图稿')
  await preflight(ctx, rows)
  const batch = { time: Date.now(), previous: previous || null, applied: theme, pending: true, rows: [] }
  const assets = []
  try {
    for (const row of rows) {
      const before = await writeAsset(ctx, validate(row.before))
      assets.push(before)
      const after = await writeAsset(ctx, validate(row.after))
      assets.push(after)
      batch.rows.push({ id: row.id, path: row.path, before, after })
    }
    await preflight(ctx, rows)
    await updateResources(ctx, { batch })
  } catch (e) {
    await prune(ctx, assets)
    throw e
  }
  try {
    for (const row of rows) await ctx.write(row.id, row.after, row.stamp)
    await updateResources(ctx, { theme, batch: { ...batch, pending: false } })
  } catch (e) {
    try {
      await undoBatch(ctx)
      if (old) await updateResources(ctx, { batch: old })
    } catch (f) {
      throw Error(
        '批量操作中断，请保留项目快照，解决冲突后点「恢复中断的变更」。' + e.message + ' · ' + f.message,
      )
    }
    throw Error('操作中断，本批次已回退。' + e.message)
  }
  await prune(ctx, assetsOf(old))
}

export function partFrom(doc, ids) {
  const part = copySelection(doc, ids)
  ok(part.elements.length, '请选择图元或一对带连接线的端点')
  const bounds = [...layout(part).values()].map((e) => e.bounds)
  const x = Math.min(...bounds.map((e) => e.x)),
    y = Math.min(...bounds.map((e) => e.y))
  const width = Math.max(...bounds.map((e) => e.x + e.w)) - x,
    height = Math.max(...bounds.map((e) => e.y + e.h)) - y
  const shifted = part.elements.map((n) => {
    if (n.type === 'arrow')
      return n.points ? { ...n, points: n.points.map(([a, b]) => [a - x + 12, b - y + 12]) } : n
    return { ...n, x: (n.x || 0) - x + 12, y: (n.y || 0) - y + 12 }
  })
  return validate({ ...part, canvas: { width: width + 24, height: height + 24 }, elements: shifted })
}
export function insertPart(doc, part, sourceId) {
  const { width: w, height: h } = doc.canvas
  const dx = (w - part.canvas.width) / 2,
    dy = (h - part.canvas.height) / 2
  const copy = structuredClone(validate(part))
  for (const n of copy.elements) n.meta = { ...n.meta, ccfResource: sourceId }
  return operate(doc, [], 'paste', { ...copy, dx, dy })
}
export function templateCopy(doc, title, replaceData = false, replaceText = false) {
  const next = structuredClone(doc)
  next.name = title
  if (!replaceData && !replaceText) return validate(next)
  // Only substitute structured data that can be regenerated. Hand-drawn
  // curves, raster images and other unstructured objects need author review.
  function clean(n) {
    const c = n.meta?.component
    if (replaceData && c?.params?.data !== undefined) {
      ok(
        Object.hasOwn(catalog, c.kind) && catalog[c.kind].defaults.data,
        '未知数据组件 ' + n.id + '，请先手动处理',
      )
      const stock = component(c.kind, { width: c.params.width, height: c.params.height }, n.id)
      return { ...n, name: stock.name, children: stock.children, meta: stock.meta }
    }
    if (replaceText && typeof n.text === 'string') n.text = isTitle(n) ? title : 'Sample'
    if (replaceText && n.name) n.name = n.type
    if (n.children) n.children = n.children.map(clean)
    return n
  }
  next.elements = next.elements.map(clean)
  return validate(next)
}
export function inventory(doc) {
  const items = { charts: [], images: [], words: 0 }
  for (const { node: n } of layout(doc).values()) {
    if (n.type === 'image') items.images.push(n.id)
    if (n.text) items.words++
    const p = n.meta?.component?.params
    if (p?.data !== undefined) items.charts.push(n.id + ' · ' + (p.demo ? '示意' : '输入数据'))
  }
  return items
}
export function paletteOf(rgba, limit = 8) {
  const buckets = new Map()
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue
    const rgb = [rgba[i], rgba[i + 1], rgba[i + 2]]
    const key = rgb.map((n) => n >> 5).join('/')
    const stats = buckets.get(key) || { count: 0, sum: [0, 0, 0] }
    rgb.forEach((v, i) => {
      stats.sum[i] += v
    })
    stats.count++
    buckets.set(key, stats)
  }
  return [...buckets.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map(
      ({ sum, count }) =>
        '#' +
        sum
          .map((v) =>
            Math.round(v / count)
              .toString(16)
              .padStart(2, '0'),
          )
          .join(''),
    )
}

export function setTheme(project, theme) {
  project.resources = { ...project.resources, theme: checkTheme(theme) }
}
