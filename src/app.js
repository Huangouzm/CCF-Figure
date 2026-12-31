import { studio } from './studio.js'
import { installMenu, canvasMenu, objectMenu } from './context-menu.js'
import { exportDialog } from './export.js'
import { scienceDialog, canEdit } from './science-dialog.js'
import { themeDialog } from './theme.js'
import { aiDialog } from './ai-dialog.js'
import { operate, normalize, copySelection } from './operations.js'
import { inspector, extent, row, section } from './properties.js'
import { newId, rect, shape, snapOffsets, targets, ticks } from './drawing.js'
import { parseJSON, parse, serialize, layout, render, transformPoint, inverse } from './engine/index.js'
import { Editor } from './history.js'
import { $, esc, icon, btn, toast, field, choice, modal, num } from './ui.js'

let snap = true,
  ruler = false,
  grid = false,
  guides = [],
  clipboard = null,
  linkStart = null,
  lastSaved
const samples = SAMPLES
const references = samples.filter((s) => s.ref || s.doc.meta?.paper)
let desk
let editor = new Editor(samples[0].doc)
const blank = () => ({
  version: '1.0',
  name: '未命名图稿',
  canvas: { width: 1200, height: 700, background: '#ffffff' },
  elements: [],
})
const title = () => editor.doc.name || '未命名图稿'
const names = {
  group: '分组',
  rect: '矩形',
  ellipse: '椭圆',
  text: '文字',
  block: '模块',
  polyline: '折线',
  polygon: '多边形',
  arrow: '箭头',
  path: '路径',
  image: '图片',
}
const divider = '<div class="line"></div>'
const tools = [
  ['select', '选择 V'],
  ['hand', '平移 H / 空格'],
  [],
  ['rect', '矩形 R'],
  ['ellipse', '椭圆 O'],
  ['polygon', '三角形'],
  ['block', '带文字模块 B'],
  ['text', '文本 T'],
  [],
  ['arrow', '连接箭头 A'],
  ['polyline', '折线'],
  ['path', '贝塞尔曲线 P'],
  ['free', '自由绘制'],
  ['image', '插入图片'],
]
const opened = new Set()
function resetLayers() {
  opened.clear()
  const first = editor.doc.elements.find((n) => n.meta?.section === true)
  if (first) opened.add(first.id)
}
resetLayers()
let map,
  tool = 'select',
  scale = 1,
  ox = 0,
  oy = 0,
  drag,
  space = false,
  comparison = samples[0].key
const mark = `<svg class="mark" viewBox="0 0 32 32" fill="none"><rect x="1" y="1" width="30" height="30" rx="9" fill="#5946dd"/><path fill="white" d="m7 12 9-5 9 5-9 5z"/><path d="m7 16.5 9 5 9-5M7 21l9 5 9-5" stroke="white" stroke-width="2" stroke-linejoin="round"/></svg>`
$('#app').innerHTML = `
<header id="top"><div class="brand row">${mark}<span>CCF-Figure</span></div>${divider}
<button id="fileBtn" data-act="menu" aria-label="文件与样例"><span id="filename"></span>${icon('down', 14)}</button>
<small id="saved" class="row">${icon('local', 14)} 本地编辑</small>
<div class="push"></div>
${btn('undo', '撤销 ⌘Z')}${btn('redo', '重做 ⇧⌘Z')}${divider}
${btn('open', '打开 .sfig', 'open', '打开', 'compact')}
${btn('source', '粘贴或修改 JSON', 'code', '源文件', 'compact')}
${btn('ai', '复制给 AI 或预览选区修改', 'ai', 'AI 协作', 'compact')}
${btn('save', '保存 .sfig ⌘S', 'save', '保存', 'outline compact')}
${btn('export', '导出插图', 'export', '导出', 'primary')}</header>
<div id="menu" hidden></div>
<aside id="layers"><div class="panel-head">${icon('layers')}<h3>图层</h3><div class="push"></div>${btn('new', '新建空白图稿', 'plus')}</div>
<label id="searchBox" class="field">${icon('search', 15)}<input type="search" id="layerSearch" aria-label="查找图层" placeholder="搜索图层" title="查找图层、文字或 ID" autocomplete="off" spellcheck="false"></label>
<div id="tree" class="scroll"></div><div class="panel-foot">${btn('examples', '打开示例图库', 'blocks', '示例图库')}<div class="push"></div>${btn('help', '快捷键', 'keys')}</div></aside>
<main id="work" tabindex="0" class="dots"><div id="axes"></div><div id="boardName"></div><div id="paper"></div><div id="overlay"></div>
<div class="float" id="tools">${tools.map(([key, label]) => (key ? btn('tool:' + key, label, key, '', key === 'select' ? 'active' : '') : divider)).join('')}${divider}${btn('science', '公式、科研组件与数据图表', 'blocks', '科研组件', 'compact')}</div>
<div class="float" id="view">${btn('leftPanel', '切换图层面板')}${btn('grid', '切换网格')}${btn('snap', '智能吸附')}${btn('compare', '参考图对照', 'compare', '对照', 'compact')}</div>
<div class="float" id="zoom">${btn('minus', '缩小')}<button id="percent" title="100%" data-act="actual"></button>${btn('plus', '放大')}${btn('fit', '适应画布 F')}${divider}${btn('rightPanel', '切换属性面板')}</div></main>
<aside id="inspect"><div class="panel-head">${icon('tune')}<h3>属性</h3><div class="push"></div><small id="kind"></small></div><div class="scroll" id="fields"></div></aside>
<datalist id="fonts"><option>Arial</option><option>Times New Roman</option><option>Helvetica</option><option>Georgia</option><option>Courier New</option><option>PingFang SC</option></datalist>
<input id="imageFile" type="file" accept="image/jpeg,image/png" hidden>
<input id="openFile" type="file" accept=".sfig,.json" hidden>`
const work = $('#work'),
  paper = $('#paper'),
  overlay = $('#overlay')
if (innerWidth <= 780) $('#app').classList.add('noLeft', 'noRight')
const action = (k) => document.querySelector(`#app [data-act="${k}"]`)
const selected = () => editor.selected.map((id) => map.get(id)).filter(Boolean)
const safe = (fn) => {
  try {
    const result = fn()
    if (result?.catch) result.catch((e) => toast(e.message || String(e), true))
    return result
  } catch (e) {
    toast(e.message, true)
    refresh()
  }
}
function refresh() {
  map = layout(editor.doc)
  editor.selected = editor.selected.filter((id) => map.has(id))
  $('#filename').textContent = title()
  document.title = title() + ' · CCF-Figure'
  $('#boardName').innerHTML =
    icon('area', 13) + ' 画板  ·  ' + editor.doc.canvas.width + ' × ' + editor.doc.canvas.height
  action('undo').disabled = !editor.past.length
  action('redo').disabled = !editor.future.length
  action('grid').classList.toggle('active', grid)
  action('snap').classList.toggle('active', snap)
  desk?.tabs.changed()
  autoSave()
  draw(editor.doc)
  panels()
}
function draw(doc) {
  paper.innerHTML = render(doc)
  paper.style.width = doc.canvas.width + 'px'
  paper.style.height = doc.canvas.height + 'px'
  position()
}
function position() {
  desk?.tabs.remember()
  paper.style.transform = `translate(${ox}px,${oy}px) scale(${scale})`
  $('#boardName').style.cssText = `left:${ox}px;top:${oy - 24}px`
  $('#percent').textContent = Math.round(scale * 100) + '%'
  const step = 20 * scale
  work.style.setProperty('--grid-step', Math.max(20, Math.ceil(8 / step) * 20) + 'px')
  work.style.backgroundSize = step >= 8 ? step + 'px ' + step + 'px' : '16px 16px'
  work.style.backgroundPosition = ox - step / 2 + 'px ' + (oy - step / 2) + 'px'
  $('#axes').innerHTML =
    (ruler ? ticks('x', ox, scale, work.clientWidth) + ticks('y', oy, scale, work.clientHeight) : '') +
    guides.map((g) => guideLine(g)).join('')
  frame()
}
function fit() {
  const { width, height } = editor.doc.canvas
  scale = Math.min((work.clientWidth - 72) / width, (work.clientHeight - 200) / height, 4)
  scale = Math.max(0.001, scale)
  ox = (work.clientWidth - width * scale) / 2
  oy = (work.clientHeight - height * scale) / 2 + 6
  position()
}
function zoom(target, x = work.clientWidth / 2, y = work.clientHeight / 2) {
  const k = Math.max(0.001, Math.min(target, 32))
  ox = x - ((x - ox) * k) / scale
  oy = y - ((y - oy) * k) / scale
  scale = k
  position()
}
function boxCss({ x, y, w, h }) {
  return `left:${ox + x * scale}px;top:${oy + y * scale}px;width:${Math.max(1, w * scale)}px;height:${Math.max(1, h * scale)}px`
}
function guideLine({ axis, pos }, temp = false) {
  return `<div class="guide ${axis} ${temp ? 'temp' : ''}" style="${axis === 'x' ? 'left:' + (ox + pos * scale) : 'top:' + (oy + pos * scale)}px"></div>`
}
function cubic(n) {
  if (n.type !== 'path') return
  const m = n.d.match(
    /^M\s*([-.\d]+) +([-.\d]+) *C\s*([-.\d]+) +([-.\d]+) +([-.\d]+) +([-.\d]+) +([-.\d]+) +([-.\d]+)$/,
  )
  return m?.slice(1).map(Number)
}
function frame() {
  document.body.classList.toggle('has-selection', editor.selected.length > 0)
  const list = selected().filter((r) => !r.hidden)
  if (!list.length) {
    overlay.innerHTML = ''
    return
  }
  const box = extent(list)
  let body =
    list.length > 1
      ? list.map((r) => `<div class="frame multi" style="${boxCss(r.bounds)}"></div>`).join('')
      : ''
  const resizable = list.some((r) => !r.locked && r.node.type !== 'arrow')
  body += `<div class="frame" style="${boxCss(box)}">${resizable ? '<i data-handle="scale" style="left:100%;top:100%"></i><i class="rotate" data-handle="rotate" style="left:50%;top:-19px"></i>' : ''}</div>`
  if (list.length === 1 && !list[0].locked) {
    const r = list[0],
      n = r.node,
      c = cubic(n)
    let pts = n.points?.map((p) => transformPoint(r.matrix, p))
    if (c)
      pts = [2, 4].map((i) =>
        transformPoint(r.matrix, [
          (c[i] * n.w) / (n.viewWidth || n.w),
          (c[i + 1] * n.h) / (n.viewHeight || n.h),
        ]),
      )
    if (pts && pts.length <= 200)
      pts.forEach(
        ([x, y], i) =>
          (body += `<i class="point" data-handle="point" data-point="${i}" style="left:${ox + x * scale}px;top:${oy + y * scale}px"></i>`),
      )
  }
  overlay.innerHTML = body
}
const endpoint = (id) => {
  const n = map.get(id)?.node
  return n?.name || n?.text || id
}
const label = (n) =>
  n.name || n.text || (n.type === 'arrow' ? endpoint(n.from) + ' → ' + endpoint(n.to) : n.id)
const search = $('#layerSearch')
search.oninput = () => {
  layers()
  $('#tree').scrollTop = 0
  if (!search.value) revealLayer()
}
function revealLayer() {
  $('#tree .chosen')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
function layers() {
  const chosen = new Set(editor.selected)
  const query = search.value.trim().toLowerCase()
  const row = (n, d = 0) => {
    const group = n.type === 'group' && !query,
      open = opened.has(n.id)
    return `<div data-layer="${n.id}" style="padding-left:${Math.min(d * 13, 90) + 2}px" class="layer ${chosen.has(n.id) ? 'chosen' : ''} ${map.get(n.id).hidden ? 'hidden' : ''}" title="${esc(label(n) + ' · ' + n.id)}">
    ${group ? btn('toggle:' + n.id, open ? '折叠' : '展开', open ? 'down' : 'next') : '<i></i>'}${icon(n.type, 15)}
    <span class="layer-name">${esc(label(n))}${query ? '<small class="ellipsis">' + esc(n.id) + '</small>' : ''}</span>${btn('lock:' + n.id, n.locked ? '解锁' : '锁定', n.locked ? 'lock' : 'unlock', '', n.locked ? '' : 'action')}${btn('hide:' + n.id, n.hidden ? '显示' : '隐藏', n.hidden ? 'hide' : 'show', '', n.hidden ? '' : 'action')}</div>${
      group && open
        ? n.children
            .slice()
            .reverse()
            .map((c) => row(c, d + 1))
            .join('')
        : ''
    }`
  }
  if (query) {
    $('#tree').innerHTML =
      [...map.values()]
        .reverse()
        .filter(({ node }) =>
          [node.id, node.name, node.text].some((value) => value?.toLowerCase().includes(query)),
        )
        .map(({ node }) => row(node))
        .join('') || '<section class="muted">未找到匹配的图层</section>'
    return
  }
  $('#tree').innerHTML =
    editor.doc.elements
      .slice()
      .reverse()
      .map((n) => row(n))
      .join('') || '<section class="muted">空白画板</section>'
}
function inspect() {
  const list = selected()
  $('#kind').textContent = list.length
    ? list.length === 1
      ? names[list[0].node.type]
      : list.length + ' 个图元'
    : '画板'
  const actions =
    list.length === 1 && canEdit(list[0].node)
      ? section('科研组件', btn('editScience', '编辑参数或数据', 'tune', '编辑参数与数据', 'outline wide'))
      : ''
  return actions + inspector(editor.doc, map, list, names)
}
function panels() {
  layers()
  $('#fields').innerHTML = inspect()
  frame()
}
function select(ids) {
  desk?.tabs.remember()
  editor.selected = normalize(editor.doc, ids)
  for (const id of ids) {
    let p = map.get(id)?.parent
    while (p) {
      opened.add(p.id)
      p = map.get(p.id)?.parent
    }
  }
  panels()
  revealLayer()
  $('#fields').scrollTop = 0
}
function change(fn, ids) {
  if (editor.edit(fn, ids)) refresh()
}
function pick(id, add) {
  const ids = editor.selected
  select(add ? (ids.includes(id) ? ids.filter((i) => i !== id) : ids.concat(id)) : [id])
}
const lockedChild = (node) => node.children?.some((n) => n.locked || lockedChild(n))
function pinAncestors(idx, r) {
  for (let p = r.parent; p; p = idx.get(p.id).parent) {
    if (p.rotation) {
      const original = idx.get(p.id)
      p.w ??= original.w
      p.h ??= original.h
    }
  }
}
function science(node) {
  scienceDialog(
    (kind) => newId(map, kind),
    (g) => {
      if (node) {
        editNodes((n) => {
          const { meta, x, y, name } = n
          const keepName = name !== meta.component.params?.title
          Object.assign(n, g, { meta: { ...meta, component: g.meta.component } })
          if (x != null) n.x = x
          if (y != null) n.y = y
          if (keepName && name) n.name = name
        })
      } else {
        g.x = num((editor.doc.canvas.width - g.w) / 2)
        g.y = num((editor.doc.canvas.height - g.h) / 2)
        add(g)
      }
    },
    node,
  )
}
function editNodes(fn) {
  change((d) => {
    const idx = layout(d)
    for (const id of editor.selected) {
      const r = idx.get(id)
      if (r.locked || lockedChild(r.node)) throw Error('请先解锁图层或组内已锁定的图元')
      pinAncestors(idx, r)
      fn(r.node, r, d)
    }
  })
}
function flag(id, key) {
  change((d) => {
    const n = layout(d).get(id).node
    n[key] = !n[key]
  })
}
function setField(key, value) {
  const list = selected(),
    r = list[0]
  if (!r) {
    change((d) => {
      if (key === 'name') d.name = value
      else d.canvas[key] = value
    })
    if (key === 'width' || key === 'height') fit()
    return
  }
  if (key === 'points') value = parseJSON(value)
  if (key === 'style.fontWeight' && Number(value)) value = Number(value)
  if (key === 'style.dash')
    value = value.trim()
      ? value
          .trim()
          .split(/[, \s]+/)
          .map(Number)
      : []
  const many = list.length > 1,
    b = extent(list)
  if (many && ['x', 'y'].includes(key))
    return operation('move', { dx: key === 'x' ? value - b.x : 0, dy: key === 'y' ? value - b.y : 0 })
  if (many && key === 'rotation') return operation('rotate', value)
  if (
    (many || r.node.type === 'group' || r.node.points || r.node.type === 'path') &&
    (key === 'w' || key === 'h')
  ) {
    const base = many ? b : r
    if (!base[key]) throw Error('零尺寸路径请修改顶点坐标')
    return operation('scale', { sx: key === 'w' ? value / base.w : 1, sy: key === 'h' ? value / base.h : 1 })
  }
  editNodes((n, e) => {
    if (key === 'styleRef' && !value) delete n.styleRef
    else if (key === 'gradient') {
      if (value)
        (n.style ??= {}).gradient = {
          from: e.style.fill === 'none' ? '#eeeeff' : e.style.fill,
          to: '#8876fc',
          angle: 45,
        }
      else if (n.style) delete n.style.gradient
    } else if (key.startsWith('gradient.'))
      (n.style ??= {}).gradient = { ...e.style.gradient, [key.split('.')[1]]: value }
    else if (key.startsWith('style.')) (n.style ??= {})[key.slice(6)] = value
    else n[key] = value
  })
}
let fieldFailed = false
$('#fields').addEventListener('change', (e) => {
  const t = e.target,
    k = t.dataset.field
  if (!k) return
  try {
    setField(k, t.type === 'number' ? t.valueAsNumber : t.type === 'checkbox' ? t.checked : t.value)
  } catch (error) {
    fieldFailed = true
    toast(error.message, true)
    refresh()
  }
})
function operation(op, arg) {
  if (['copy', 'cut', 'duplicate'].includes(op)) {
    clipboard = copySelection(editor.doc, editor.selected)
    if (!clipboard.elements.length) throw Error('请选择图元，单独的连线需要一并选择端点')
    if (op === 'copy') return toast('已复制选区')
    op = op === 'cut' ? 'delete' : 'paste'
  }
  if (op === 'paste' && !arg && !clipboard) throw Error('请先复制选区')
  const result = operate(editor.doc, editor.selected, op, arg || clipboard)
  if (editor.commit(result.doc, result.ids)) refresh()
  else if (selected().some((r) => r.locked || lockedChild(r.node)))
    toast('请先解锁图层或组内已锁定的图元', true)
  if (result.message) toast(result.message)
}
function addBend() {
  const points = selected()[0].localPoints
  const [a, b] = points.slice(-2)
  editNodes((n) => (n.points ??= []).push([num((a[0] + b[0]) / 2), num((a[1] + b[1]) / 2)]))
}
function makeStyle() {
  modal(
    '保存为命名样式',
    field('样式名', 'ref', 'style' + (1 + Object.keys(editor.doc.styles || {}).length), 'text') +
      '<small>保存首个选中图元的有效样式，并应用到当前选区。已有同名样式会同步更新。</small>',
    '保存',
    () => {
      const ref = $('#dialog input').value,
        style = selected()[0].style
      editNodes((n, r, d) => {
        d.styles = { ...d.styles, [ref]: style }
        n.styleRef = ref
        delete n.style
      })
    },
  )
}
function editGuides() {
  const values = (axis) =>
    guides
      .filter((g) => g.axis === axis)
      .map((g) => g.pos)
      .join(', ')
  modal(
    '画板辅助线',
    '<p class="muted">输入坐标，用逗号分隔。清空可移除。辅助线仅限本次视图。</p>' +
      field('垂直 X', 'gx', values('x'), 'text') +
      field('水平 Y', 'gy', values('y'), 'text'),
    '应用',
    () => {
      guides = ['x', 'y'].flatMap((axis) =>
        $('#dialog [data-field=g' + axis + ']')
          .value.split(/[,，\s]+/)
          .filter(Boolean)
          .map((v) => {
            if (!Number.isFinite(Number(v))) throw Error('请填写有效数字')
            return { axis, pos: Number(v) }
          }),
      )
      position()
    },
  )
}
const draftKey = 'ccf.sfig.draft',
  backupKey = 'ccf.sfig.previous',
  shelfKey = 'ccf.sfig.shelf'
let priorDraft
function autoSave() {
  if (lastSaved === editor.doc) return
  const initial = !lastSaved
  lastSaved = editor.doc
  if (desk?.tabs.active?.project) {
    $('#saved').textContent = '项目 · ' + desk.tabs.active.path.split('/').at(-1)
    return
  }
  try {
    if (initial) {
      priorDraft = localStorage.getItem(draftKey)
      if (priorDraft || localStorage.getItem(backupKey))
        $('#saved').innerHTML = btn('draft', '恢复草稿', 'draft', '恢复上次草稿')
      return
    }
    if (priorDraft && priorDraft !== JSON.stringify(editor.doc)) localStorage.setItem(backupKey, priorDraft)
    priorDraft = null
    localStorage.setItem(draftKey, JSON.stringify(editor.doc))
    $('#saved').innerHTML = icon('done', 14) + ' 已存本地草稿'
  } catch {
    $('#saved').textContent = '草稿未存'
    toast('本地存储不可用或已满，请保存 .sfig', true)
  }
}
function recover() {
  const copies = [draftKey, backupKey].map((k) => localStorage.getItem(k)).filter(Boolean)
  if (!copies.length) return toast('暂无本地草稿')
  modal(
    '恢复本地草稿',
    choice(
      '版本',
      'draftIndex',
      '0',
      copies.map((_, i) => [String(i), i ? '此前会话' : '最近草稿']),
    ) + '<div class="preview" id="draftPreview"></div>',
    '恢复',
    () => loadDoc(parse(copies[+$('#dialog select').value])),
  )
  const select = $('#dialog select')
  select.onchange = () => {
    try {
      const doc = parse(copies[+select.value])
      $('#draftPreview').innerHTML = esc(doc.name || '未命名图稿') + render(doc)
      $('#error').textContent = ''
    } catch (e) {
      $('#draftPreview').innerHTML = ''
      $('#error').textContent = e.message
    }
  }
  select.onchange()
}
const shelf = () => JSON.parse(localStorage.getItem(shelfKey) || '[]')
function bookmark() {
  const part = copySelection(editor.doc, editor.selected)
  if (!part.elements.length) throw Error('请选择包含图形的选区')
  modal('存入我的组件', field('名称', 'label', label(selected()[0].node), 'text'), '存入', () => {
    localStorage.setItem(shelfKey, JSON.stringify([...shelf(), { name: $('#dialog input').value, part }]))
  })
}
function library() {
  const items = shelf()
  modal(
    '我的组件',
    items
      .map(
        ({ name }, i) =>
          `<div class="row"><span class="push ellipsis">${esc(name)}</span><button class="outline" data-add="${i}">插入</button><button data-remove="${i}">移除</button></div>`,
      )
      .join('') || '<p>选中模块或分组，在右侧属性底部「存入我的组件」后即可跨图稿使用。</p>',
  )
  $('#dialog')
    .querySelectorAll('[data-add]')
    .forEach(
      (b) =>
        (b.onclick = () =>
          safe(() => {
            const part = items[+b.dataset.add].part,
              bounds = extent([...layout(part).values()])
            operation('paste', {
              ...part,
              dx: (editor.doc.canvas.width - bounds.w) / 2 - bounds.x,
              dy: (editor.doc.canvas.height - bounds.h) / 2 - bounds.y,
            })
            $('#dialog').close()
          })),
    )
  $('#dialog')
    .querySelectorAll('[data-remove]')
    .forEach(
      (b) =>
        (b.onclick = () => {
          items.splice(+b.dataset.remove, 1)
          localStorage.setItem(shelfKey, JSON.stringify(items))
          library()
        }),
    )
}
function loadDoc(doc) {
  editor.commit(doc, [])
  search.value = ''
  $('#tree').scrollTop = 0
  editor.selected = []
  guides = []
  commands.tool('select')
  comparison = references.find((s) => s.doc.name === doc.name)?.key || comparison
  drag = null
  resetLayers()
  refresh()
  fit()
}
async function loadFile(f) {
  if (!f) return
  try {
    if (f.size > 128 * 1024 * 1024) throw Error('文件过大，请检查所选文件')
    desk.tabs.add(parse(new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer())))
    toast('已打开 ' + f.name)
  } catch (err) {
    toast(err.message, true)
  }
}
function source() {
  modal(
    'SFig 源文件',
    `<p class="muted">粘贴完整 JSON。通过校验后更新画布，可撤销。</p><textarea id="json" class="code" style="height:55vh" spellcheck="false">${esc(serialize(editor.doc))}</textarea>`,
    '应用到画布',
    () => {
      const next = parse($('#json').value)
      const same =
        next.canvas.width === editor.doc.canvas.width && next.canvas.height === editor.doc.canvas.height
      if (same) {
        editor.commit(next, [])
        refresh()
      } else loadDoc(next)
      toast('已通过校验')
    },
    780,
  )
  $('#json').select()
}
function compare() {
  modal(
    '参考图对照',
    choice(
      '参考图',
      'reference',
      comparison,
      references.map((s) => [s.key, s.doc.name || s.key]),
    ) +
      `<div class="compare"><div><span id="refLabel"></span><img id="refImage"></div><div>当前画布 · 矢量预览${render(editor.doc)}</div></div>`,
    null,
    null,
    1450,
  )
  const select = $('#dialog select')
  select.onchange = () => {
    comparison = select.value
    const sample = references.find((s) => s.key === comparison)
    $('#refLabel').textContent = sample.ref ? '参考 PNG' : '内置模板 · 原始布局'
    $('#refImage').src =
      sample.ref || 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(render(sample.doc))
  }
  select.onchange()
}
function sampleList() {
  return samples.map((s, i) => btn('sample:' + i, s.doc.name || s.key, 'file', s.doc.name || s.key)).join('')
}
function menu() {
  const el = $('#menu')
  el.innerHTML =
    btn('new', '新建空白图稿', 'new', '新建空白图稿') +
    btn('open', '打开本地文件', 'open', '打开本地文件') +
    btn('save', '保存 .sfig', 'save', '保存 .sfig') +
    btn('source', '编辑 JSON', 'code', '编辑 JSON') +
    btn('draft', '恢复草稿', 'draft', '恢复本地草稿') +
    btn('library', '我的组件', 'component', '我的组件') +
    '<hr><section class="muted" style="padding:5px 11px">打开示例</section>' +
    sampleList()
  el.hidden = !el.hidden
  el.style.left = Math.min(innerWidth - 270, $('#fileBtn').getBoundingClientRect().left) + 'px'
}
const commands = {
  op: operation,
  snap: () => {
    snap = !snap
    action('snap').classList.toggle('active', snap)
  },
  ruler: () => {
    ruler = !ruler
    position()
    toast(ruler ? '标尺已启用' : '标尺已隐藏')
  },
  guides: editGuides,
  library,
  bookmark,
  makeStyle,
  draft: recover,
  resetStyle: () => editNodes((n) => delete n.style),
  lock: (id) => flag(id, 'locked'),
  hide: (id) => flag(id, 'hidden'),
  bend: addBend,
  menu,
  new: () => desk.tabs.add(blank(), { saved: null }),
  workspace: () => desk.navigate(),
  openFolder: () => desk.pick(),
  saveAll: () => desk.tabs.saveAll(),
  saveAs: () => desk.tabs.save(undefined, true),
  open: () => $('#openFile').click(),
  save: () => desk.tabs.save(),
  source,
  compare,
  examples: () => modal('示例图库', `<div class="list">${sampleList()}</div>`),
  sample: (i) => {
    $('#dialog').close()
    desk.tabs.add(samples[i].doc)
  },
  export: () => exportDialog(editor.doc, editor.selected),
  science: () => science(),
  editScience: () => science(selected()[0].node),
  ai: () =>
    aiDialog(editor.doc, editor.selected, (next) => {
      if (editor.commit(next)) refresh()
    }),
  theme: () =>
    themeDialog(editor.doc, (next) => {
      if (editor.commit(next)) refresh()
    }),
  toggle: (id) => {
    if (opened.has(id)) opened.delete(id)
    else opened.add(id)
    layers()
  },
  undo: () => historyStep(false),
  redo: () => historyStep(true),
  plus: () => zoom(scale * 1.2),
  minus: () => zoom(scale / 1.2),
  actual: () => zoom(1),
  fit,
  grid: () => {
    grid = !grid
    work.classList.toggle('withGrid', grid)
    action('grid').classList.toggle('active', grid)
    toast(grid ? '画板网格 · 20 px，导出时隐藏' : '已隐藏画板网格')
  },
  leftPanel: () => togglePanel('Left'),
  rightPanel: () => togglePanel('Right'),
  help: () =>
    modal(
      '快捷键',
      '<p>V 选择　 H 或空格平移　 F 适应画布</p><p>⌘ / Ctrl + Z 撤销　 ⇧ + ⌘ / Ctrl + Z 重做　 ⌘ / Ctrl + S 保存</p><p>右键点击画布、图元或图层打开菜单。单击选中组，双击或按住 ⌘ / Ctrl 选择组内图元。滚轮缩放，空白处拖动框选，Shift 加选，按空格拖动平移。</p><p>R 矩形　O 椭圆　B 模块　T 文字　A 箭头　P 贝塞尔<br>⌘ / Ctrl + G 编组　加 Shift 解组　⌘ / Ctrl + D 复制副本<br>⌘ / Ctrl + C / X / V 复制、剪切和粘贴　⌘ / Ctrl + A 全选<br>[ ] 调整图层　方向键微调（Shift ×10）　Delete 删除　Esc 取消<br>拖动时按 Alt 暂停吸附。</p>',
    ),
  tool: (k) => {
    linkStart = null
    if (k === 'image') return $('#imageFile').click()
    if (k === 'arrow') toast('依次点击起点、终点，支持跨组连接')
    if (k === 'path') toast('拖动绘制曲线，再拖动橙色控制点调节')
    tool = k
    work.classList.toggle('pan', k === 'hand')
    work.classList.toggle('drawing', !['select', 'hand'].includes(k))
    $('#tools')
      .querySelectorAll('button')
      .forEach((b) => b.classList.toggle('active', b.dataset.act === 'tool:' + k))
  },
}
function historyStep(redo) {
  drag = null
  linkStart = null
  const before = editor.doc.canvas
  if (editor.step(redo)) {
    refresh()
    if (before.width !== editor.doc.canvas.width || before.height !== editor.doc.canvas.height) fit()
  }
}
function togglePanel(side) {
  const app = $('#app')
  if (innerWidth <= 780) app.classList.add(side === 'Left' ? 'noRight' : 'noLeft')
  app.classList.toggle('no' + side)
  fit()
}
const contextMenu = installMenu()
function dispatch(key) {
  const [cmd, ...args] = key.split(':')
  if (Object.hasOwn(commands, cmd)) safe(() => commands[cmd](args.join(':')))
}
function menuFor(e) {
  if (e.target.closest('.float, input, textarea, select')) return
  e.preventDefault()
  if (drag) return
  fieldFailed = false
  document.activeElement?.blur()
  if (fieldFailed) return
  const tree = e.currentTarget === $('#tree')
  const point = world(e).map(num)
  const leaf = !tree && hit(e, true, true)
  const id = tree
    ? e.target.closest('[data-layer]')?.dataset.layer
    : e.target.closest('[data-handle]')
      ? editor.selected[0]
      : hit(e, false, true)
  if (!id) select([])
  else if (!editor.selected.includes(id)) select([id])
  const entries = selected()
  const title = !entries.length
    ? tree
      ? '画板'
      : `画板   ·   X ${point[0]}   Y ${point[1]}`
    : entries.length === 1
      ? label(entries[0].node)
      : `已选 ${entries.length} 个图元`
  const copied = !!clipboard?.elements.length
  const directText = entries.length === 1 && typeof entries[0].node.text === 'string'
  const childText =
    entries.length === 1 && entries[0].node.type === 'group' && typeof map.get(leaf)?.node.text === 'string'
  const textId = directText ? id : childText ? leaf : null
  const options = entries.length
    ? objectMenu(entries, { canEdit, lockedChild, copied, tree, leaf, textId })
    : canvasMenu({
        copied,
        grid,
        history: editor.past.length,
        future: editor.future.length,
        populated: map.size,
        tree,
      })
  contextMenu.open(e, title, options, (key) =>
    safe(() => {
      if (key.startsWith('insert:')) {
        const kind = key.split(':')[1]
        return add(shape(kind, newId(map, kind), point, point))
      }
      if (key === 'pasteHere') {
        const bounds = extent([...layout(clipboard).values()])
        return operation('paste', { ...clipboard, dx: point[0] - bounds.x, dy: point[1] - bounds.y })
      }
      if (key === 'toggleHead') return setField('head', entries[0].node.head === false)
      if (key === 'enter') return select([leaf])
      if (key === 'parent') return select([entries[0].parent.id])
      if (key === 'editText' || key === 'rename') {
        const text = key === 'editText'
        const node = text ? map.get(textId).node : entries[0].node
        const k = text ? 'text' : 'name'
        modal(
          text ? '编辑文字' : '重命名图层',
          text
            ? `<textarea aria-label="文字" rows="4" data-field="text">${esc(node.text)}</textarea>`
            : field('名称', 'name', node.name || label(node), 'text'),
          '应用',
          () => {
            if (node.id !== editor.selected[0]) select([node.id])
            setField(k, $('#dialog [data-field]').value)
          },
          440,
        )
        $('#dialog [data-field]').select()
        return
      }
      if (key === 'toggleLock' || key === 'toggleHide') {
        const k = key === 'toggleLock' ? 'locked' : 'hidden'
        const value = !entries.every((r) => r.node[k])
        return change((doc) => {
          const idx = layout(doc)
          for (const { node } of entries) idx.get(node.id).node[k] = value
        })
      }
      if (key === 'exportSelected') return exportDialog(editor.doc, editor.selected, 'selection')
      dispatch(key)
    }),
  )
}
work.oncontextmenu = menuFor
$('#tree').oncontextmenu = menuFor
window.ccfOpen = (source, filename, bound) => {
  const doc = parse(source)
  contextMenu.close()
  $('#menu').hidden = true
  $('#dialog').close()
  document.activeElement?.blur()
  desk.tabs.add(doc, { bound, path: filename, stamp: bound?.stamp })
  toast('已打开 ' + filename)
}
window.ccfCommand = (key) => {
  if (document.querySelector('dialog[open]')) return
  if (
    document.body.classList.contains('in-desk') &&
    !['new', 'open', 'openFolder', 'saveAll', 'workspace'].includes(key)
  )
    return
  contextMenu.close()
  $('#menu').hidden = true
  if (document.activeElement?.closest('#fields')) {
    fieldFailed = false
    document.activeElement.blur()
    if (fieldFailed) return
  }
  dispatch(key === 'delete' ? 'op:delete' : key)
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'),
    k = b?.dataset.act || ''
  if (k !== 'menu') $('#menu').hidden = true
  if (b && !b.closest('#desk,.ws-dialog')) {
    return dispatch(k)
  }
  const layer = e.target.closest('[data-layer]')
  if (layer) pick(layer.dataset.layer, e.shiftKey || e.metaKey || e.ctrlKey)
})
$('#openFile').onchange = async (e) => {
  const f = e.target.files[0]
  e.target.value = ''
  await loadFile(f)
}
work.ondragover = (e) => {
  if (e.dataTransfer.types.includes('Files')) e.preventDefault()
}
work.ondrop = (e) => {
  e.preventDefault()
  const f = e.dataTransfer.files[0]
  if (f && /\.(sfig|json)$/i.test(f.name)) loadFile(f)
  else toast('拖放 .sfig 或 JSON 打开图稿，图片请用工具栏插入')
}
function world(e) {
  const rect = work.getBoundingClientRect()
  return [(e.clientX - rect.left - ox) / scale, (e.clientY - rect.top - oy) / scale]
}
function hit(e, deep = false, includeLocked = false) {
  const id = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-id]')?.dataset.id
  let r = map.get(id)
  if (r?.node.meta?.background === true && !editor.selected.includes(id)) return null
  if (!deep) {
    while (r?.parent && !editor.selected.includes(r.node.id)) {
      if (r.parent.meta?.section === true && !editor.selected.includes(r.parent.id)) break
      r = map.get(r.parent.id)
    }
  }
  return r && (includeLocked || !r.locked) ? r.node.id : null
}
work.onwheel = (e) => {
  if (e.target.closest('.float')) return
  e.preventDefault()
  const rect = work.getBoundingClientRect()
  zoom(
    scale * Math.exp(-Math.sign(e.deltaY) * Math.min(0.3, Math.abs(e.deltaY) * 0.003)),
    e.clientX - rect.left,
    e.clientY - rect.top,
  )
}
work.ondblclick = (e) => {
  if (e.target.closest('.float')) return
  const id = hit(e, true)
  if (id) {
    select([id])
    $('#fields textarea[data-field=text]')?.select()
  }
}
function add(node) {
  change((d) => d.elements.push(node), [node.id])
  commands.tool('select')
  if (typeof node.text === 'string') $('#fields textarea[data-field=text]')?.select()
}
$('#imageFile').onchange = async (e) => {
  const f = e.target.files[0]
  e.target.value = ''
  if (!f) return
  try {
    if (f.size > 17e6 || !['image/png', 'image/jpeg'].includes(f.type))
      throw Error('请选择小于 17 MB 的 PNG 或 JPEG')
    const src = await new Promise((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(r.result)
      r.onerror = reject
      r.readAsDataURL(f)
    })
    const img = new Image()
    img.src = src
    await img.decode()
    const { width, height } = editor.doc.canvas,
      ratio = Math.min(1, (width * 0.6) / img.width, (height * 0.6) / img.height)
    const w = num(img.width * ratio),
      h = num(img.height * ratio)
    add({
      id: newId(map, 'image'),
      type: 'image',
      src,
      name: f.name,
      w,
      h,
      x: (width - w) / 2,
      y: (height - h) / 2,
    })
  } catch (err) {
    toast('图片导入失败 ' + err.message, true)
  }
}
function connect(id) {
  if (!id || map.get(id).node.type === 'arrow') return toast('请点击要连接的图形')
  if (!linkStart) {
    linkStart = id
    select([id])
    toast('请选择终点')
    return
  }
  if (id === linkStart) return toast('请选择另一个图形')
  add({ type: 'arrow', id: newId(map, 'arrow'), from: linkStart, to: id })
}
work.onpointerdown = (e) => {
  if (e.target.closest('.float') || e.button === 2 || (e.ctrlKey && /Mac/.test(navigator.platform))) return
  work.focus({ preventScroll: true })
  const start = world(e),
    handle = e.target.dataset.handle
  const id = hit(e, e.ctrlKey || e.metaKey || tool === 'arrow')
  let kind = space || tool === 'hand' || e.button === 1 ? 'pan' : handle || tool
  if (kind === 'arrow') return safe(() => connect(id))
  if (kind === 'select') {
    if (id) {
      if (e.shiftKey || !editor.selected.includes(id)) pick(id, e.shiftKey)
      if (!editor.selected.includes(id)) return
      kind = 'move'
    } else {
      if (!e.shiftKey) select([])
      kind = 'marquee'
    }
  }
  work.setPointerCapture(e.pointerId)
  drag = {
    kind,
    x: e.clientX,
    y: e.clientY,
    ox,
    oy,
    start,
    box: extent(selected()),
    samples: [start],
    point: +e.target.dataset.point,
    initial: map,
    targets: kind === 'move' ? targets(map, editor.selected, editor.doc.canvas, guides) : null,
  }
}
function preview(e) {
  const { x, y, start, box: b, kind, initial } = drag
  const pos = world(e),
    dx = e.clientX - x,
    dy = e.clientY - y
  if (kind === 'pan') {
    ox = drag.ox + dx
    oy = drag.oy + dy
    position()
    return
  }
  if (Math.hypot(dx, dy) < 2 && !drag.dirty) return
  drag.dirty = true
  let result,
    lines = []
  const transform = (op, arg) => operate(editor.doc, editor.selected, op, arg).doc
  if (kind === 'move') {
    const offsets =
      snap && !e.altKey
        ? snapOffsets(b, dx / scale, dy / scale, drag.targets, scale, grid)
        : { dx: num(dx / scale), dy: num(dy / scale) }
    lines = offsets.guides || []
    result = transform('move', offsets)
  } else if (kind === 'scale') {
    let sx = b.w ? Math.max(0.02, 1 + dx / scale / b.w) : 1,
      sy = b.h ? Math.max(0.02, 1 + dy / scale / b.h) : 1
    if (e.shiftKey) sx = sy = Math.max(sx, sy)
    result = transform('scale', { sx, sy })
  } else if (kind === 'rotate') {
    const angle = ([x, y]) => Math.atan2(y - b.y - b.h / 2, x - b.x - b.w / 2)
    const change = ((angle(pos) - angle(start)) * 180) / Math.PI
    result = transform('rotate', e.shiftKey ? Math.round(change / 15) * 15 : num(change))
  } else if (kind === 'point') {
    const id = editor.selected[0],
      r = initial.get(id),
      pt = transformPoint(inverse(r.matrix), pos).map(num)
    result = structuredClone(editor.doc)
    const idx = layout(result)
    pinAncestors(idx, idx.get(id))
    const n = idx.get(id).node,
      c = cubic(n)
    if (c) {
      const i = 2 + drag.point * 2
      c[i] = num((pt[0] * (n.viewWidth || n.w)) / n.w)
      c[i + 1] = num((pt[1] * (n.viewHeight || n.h)) / n.h)
      n.d = `M${c[0]} ${c[1]} C${c.slice(2).join(' ')}`
    } else n.points[drag.point] = pt
  } else {
    if (kind === 'free' && drag.samples.length < 20000) drag.samples.push(pos)
    if (kind === 'marquee')
      overlay.innerHTML = `<div class="marquee" style="${boxCss(rect(start, pos))}"></div>`
    else {
      const node = shape(kind, 'preview', start, pos, drag.samples)
      overlay.innerHTML = `<div style="position:absolute;opacity:.7;transform-origin:0 0;transform:translate(${ox}px,${oy}px) scale(${scale})">${render({ version: '1.0', canvas: editor.doc.canvas, elements: [node] }, { transparent: true })}</div>`
    }
    return
  }
  map = layout(result)
  drag.doc = result
  draw(result)
  if (lines.length) overlay.insertAdjacentHTML('beforeend', lines.map((g) => guideLine(g, true)).join(''))
}
work.onpointermove = (e) => {
  if (!drag) return
  try {
    preview(e)
  } catch (err) {
    drag = null
    refresh()
    toast(err.message, true)
  }
}
work.onpointerup = (e) => {
  if (!drag) return
  const d = drag
  drag = null
  safe(() => {
    if (d.doc) {
      editor.commit(d.doc)
      refresh()
      return
    }
    if (d.kind === 'marquee') {
      const b = rect(d.start, world(e))
      if (d.dirty)
        select([
          ...editor.selected,
          ...editor.doc.elements
            .flatMap((n) =>
              n.meta?.section === true && n.children
                ? n.children.filter((c) => c.meta?.background !== true)
                : [n],
            )
            .filter((n) => {
              const { hidden, locked, bounds: p } = map.get(n.id)
              return (
                !hidden &&
                !locked &&
                p.x >= b.x &&
                p.y >= b.y &&
                p.x + p.w <= b.x + b.w &&
                p.y + p.h <= b.y + b.h
              )
            })
            .map((n) => n.id),
        ])
      frame()
    } else if (!['pan', 'move', 'rotate', 'scale', 'point'].includes(d.kind)) {
      add(shape(d.kind, newId(map, d.kind === 'free' ? 'line' : d.kind), d.start, world(e), d.samples))
    }
  })
}
work.onpointercancel = () => {
  drag = null
  refresh()
}
document.addEventListener('keydown', (e) => {
  if (document.body.classList.contains('in-desk') || document.querySelector('dialog[open]') || e.altKey)
    return
  if (e.target.closest('input,textarea,select')) {
    if (e.target.closest('#fields') && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      fieldFailed = false
      e.target.blur()
      if (!fieldFailed) commands.save()
    }
    return
  }
  const k = e.key.toLowerCase(),
    ctrl = e.ctrlKey || e.metaKey
  const cmd = ctrl
    ? {
        s: 'save',
        y: 'redo',
        z: e.shiftKey ? 'redo' : 'undo',
        o: 'open',
        a: 'all',
        c: 'op:copy',
        v: 'op:paste',
        x: 'op:cut',
        d: 'op:duplicate',
        g: e.shiftKey ? 'op:ungroup' : 'op:group',
      }[k]
    : {
        v: 'tool:select',
        h: 'tool:hand',
        r: 'tool:rect',
        b: 'tool:block',
        o: 'tool:ellipse',
        a: 'tool:arrow',
        p: 'tool:path',
        t: 'tool:text',
        f: 'fit',
        '+': 'plus',
        '-': 'minus',
        delete: 'op:delete',
        backspace: 'op:delete',
        '[': 'op:below',
        ']': 'op:up',
      }[k]
  if (cmd) {
    e.preventDefault()
    dispatch(cmd)
  } else if (k.startsWith('arrow') && editor.selected.length) {
    e.preventDefault()
    const step = e.shiftKey ? 10 : 1
    safe(() =>
      operation('move', {
        dx: k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0,
        dy: k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0,
      }),
    )
  } else if (k === ' ') {
    e.preventDefault()
    space = true
  } else if (k === 'escape') {
    drag = null
    $('#menu').hidden = true
    commands.tool('select')
    editor.selected = []
    refresh()
  }
})
commands.all = () => select(editor.doc.elements.filter((n) => !n.hidden && !n.locked).map((n) => n.id))
document.addEventListener('keyup', (e) => {
  if (e.key === ' ') space = false
})
window.onblur = () => {
  space = false
}
window.onresize = () => {
  if (document.body.classList.contains('in-desk')) return
  if (innerWidth <= 780) $('#app').classList.add('noLeft', 'noRight')
  fit()
}
refresh()
fit()

const selectionHandle = document.createElement('div')
selectionHandle.id = 'sendSelection'
selectionHandle.draggable = true
selectionHandle.textContent = '拖动选区到右图 →'
selectionHandle.ondragstart = (e) => {
  e.dataTransfer.setData('application/x-sfig', 'selection')
  e.dataTransfer.effectAllowed = 'copy'
}
selectionHandle.onpointerdown = (e) => e.stopPropagation()
work.append(selectionHandle)
desk = studio({
  samples,
  blank,
  mark,
  fit,
  capture: () => ({ scale, ox, oy, guides, snap, grid, ruler, search: search.value, opened: [...opened] }),
  commit: (doc, ids) => {
    if (editor.commit(doc, ids)) refresh()
  },
  bind(next, state, node) {
    const first = next.doc === samples[0].doc && lastSaved === samples[0].doc
    editor = next
    drag = null
    space = false
    commands.tool('select')
    search.value = state?.search || ''
    guides = state?.guides || []
    grid = !!state?.grid
    snap = state?.snap ?? true
    ruler = !!state?.ruler
    work.classList.toggle('withGrid', grid)
    resetLayers()
    if (state?.opened) {
      opened.clear()
      state.opened.forEach((id) => opened.add(id))
    }
    comparison = references.find((s) => s.doc.name === next.doc.name)?.key || samples[0].key
    if (!first && lastSaved === editor.doc) lastSaved = null
    refresh()
    if (state) {
      ;({ scale, ox, oy } = state)
      position()
    } else fit()
    if (node && map.has(node)) select([node])
  },
})
window.ccfStartEditor = () => {
  desk.tabs.add(samples[0].doc)
  return true
}
