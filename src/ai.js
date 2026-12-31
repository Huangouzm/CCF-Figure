import { parseJSON, layout, validate } from './engine/index.js'

const permitted = [
  'name',
  'text',
  'style',
  'x',
  'y',
  'w',
  'h',
  'rotation',
  'points',
  'fromAnchor',
  'toAnchor',
  'head',
  'd',
]
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
function exact(obj, keys, path) {
  if (!plain(obj)) throw Error(path + ' 请提供对象')
  for (const key of Object.keys(obj))
    if (!keys.includes(key)) throw Error(path + '.' + key + ' 不允许修改此字段')
}
function scope(doc, ids) {
  const entries = layout(doc),
    allowed = new Set(),
    picked = new Set(ids)
  for (const [id, r] of entries) {
    if ((picked.has(id) || allowed.has(r.parent?.id)) && !r.locked && !r.hidden) allowed.add(id)
  }
  if (!allowed.size) throw Error('请先选择可见、未锁定的图元')
  return { entries, allowed }
}
export function context(doc, ids) {
  const { entries, allowed } = scope(doc, ids)
  const elements = [...allowed].map((id) => {
    const { node, parent, bounds, style } = entries.get(id)
    const { children, meta, src, styleRef, ...safe } = node
    return { ...safe, parent: parent?.id || null, bounds, style }
  })
  return [
    '请仅修改下列 SFig 选区中给出的 id。坐标是相对直接父组的像素值，bounds 为只读世界坐标，style 为合并后的样式。只返回改动字段，style 按键合并。',
    '只输出 JSON，结构示例 {"version":"1.0","changes":[{"id":"目标ID","set":{"text":"新文字"}}]}。允许字段 ' +
      permitted.filter((k) => k !== 'head' || elements.some((n) => n.type === 'arrow')).join('、') +
      '。禁止改变类型、层级、连接对象、数据和未列出的图元。',
    JSON.stringify({ version: doc.version, canvas: doc.canvas, elements }, null, 2),
  ].join('\n')
}
export function preview(doc, ids, source) {
  const message = parseJSON(source)
  exact(message, ['version', 'changes'], '$')
  if (message.version !== '1.0') throw Error('$.version 应为 "1.0"')
  if (!Array.isArray(message.changes) || !message.changes.length || message.changes.length > 20000)
    throw Error('$.changes 请输入非空数组')
  const result = structuredClone(doc)
  const { entries, allowed } = scope(result, ids)
  const changes = [],
    seen = new Set()
  const inaccessible = (n) => !allowed.has(n.id) || n.children?.some(inaccessible)
  for (const [i, change] of message.changes.entries()) {
    const path = '$.changes[' + i + ']'
    exact(change, ['id', 'set'], path)
    const { id, set } = change
    if (!allowed.has(id)) throw Error(path + '.id 越界或已锁定，请检查选区 ' + id)
    if (seen.has(id)) throw Error(path + '.id 重复，请合并同一图元的变更')
    seen.add(id)
    exact(set, permitted, path + '.set')
    if (!Object.keys(set).length) throw Error(path + '.set 不能为空')
    const n = entries.get(id).node
    if (n.children && n.children.some(inaccessible))
      throw Error('组内存在隐藏或锁定图层，请单独选择可编辑图元')
    for (const [k, v] of Object.entries(set)) {
      if (k === 'style' && !plain(v)) throw Error(path + '.set.style 应为对象')
      const after = k === 'style' ? { ...n.style, ...v } : v
      if (JSON.stringify(after) !== JSON.stringify(n[k])) changes.push({ id, key: k, before: n[k], after })
      n[k] = after
    }
  }
  if (!changes.length) throw Error('没有字段发生变化')
  validate(result)
  const before = layout(doc),
    after = layout(result)
  for (const [id, r] of before) {
    if (allowed.has(id) || r.node.type === 'arrow') continue
    if (r.matrix.some((v, i) => Math.abs(v - after.get(id).matrix[i]) > 1e-7))
      throw Error('修改会改变选区外的布局，请先固定父组宽高或调整选区')
  }
  return { doc: result, changes }
}
