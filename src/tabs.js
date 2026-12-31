import { Editor } from './history.js'
import { validate, serialize, parse } from './engine/index.js'
import { operate, copySelection } from './operations.js'
import { storage, bridge, native, uid, filename } from './workfiles.js'
import { button, glyph, ask, popup, confirm, act, warn, htmlPic } from './studio-ui.js'
import { download, toast, esc, $ } from './ui.js'
import { extensions } from './addons.js'

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)
export function tabs(view, studio) {
  const list = []
  let active,
    side,
    delay,
    restoring = false,
    sessionStarted = false
  const bar = document.createElement('div')
  bar.id = 'tabstrip'
  document.body.prepend(bar)
  const other = document.createElement('div')
  other.id = 'other'
  $('#work').after(other)
  const pinned = document.createElement('div')
  pinned.id = 'pinned'
  document.body.append(pinned)
  const dirty = (t) => !same(t.saved, t.editor.doc)
  const name = (t) => t.editor.doc.name || t.path || '未命名图稿'
  const find = (p, id) => list.find((t) => t.project === p && t.id === id)
  function remember() {
    if (restoring || !studio.settings.restore || (!list.length && !active && !sessionStarted)) return
    clearTimeout(delay)
    delay = setTimeout(() => {
      if (active) active.view = view.capture()
      const entries = list.map((t) => ({
        id: t.id,
        path: t.path,
        pid: t.project?.record.id,
        token: t.project?.folder.token,
        standalone: t.bound?.root,
        stamp: t.stamp,
        doc: t.editor.doc,
        selected: t.editor.selected,
        view: t.view,
        dirty: dirty(t),
      }))
      storage.set('tabs', { entries, index: list.indexOf(active), side: list.indexOf(side) }).catch(warn)
    }, 150)
  }
  function paintSide() {
    $('#app').classList.toggle('dual', !!side)
    other.innerHTML = side
      ? '<div class="row">' +
        button('swap', 'ArrowLeft', name(side), 'ws-title', '切换编辑') +
        '<div class="push"></div>' +
        button('closeSide', 'X', '', '', '关闭分屏') +
        '</div><button class="ws-peer" data-go="swap" title="切换编辑">' +
        htmlPic(side.editor.doc) +
        '</button><small>点击切换编辑 · 可拖入左图选区</small>'
      : ''
  }
  function paintTabs() {
    const rail = bar.querySelector('.ws-tabs')
    const pos = rail?.scrollLeft || 0
    bar.innerHTML =
      button('back', 'House', '工作台') +
      '<div class="ws-tabs">' +
      list
        .map(
          (t, i) =>
            '<div class="ws-tab ' +
            (active === t ? 'is-current' : '') +
            '" title="' +
            esc(t.path || name(t)) +
            '">' +
            button('tab:' + i, 'FileText', (dirty(t) ? '• ' : '') + name(t)) +
            button('close:' + i, 'X', '', '', '关闭标签') +
            '</div>',
        )
        .join('') +
      '</div>' +
      button('add', 'Plus', '', '', '新建图稿') +
      button('split', 'Columns2', '分屏', side ? 'active' : '', '左右分屏') +
      (active?.project && extensions.actions ? button('resources', 'Layers', '项目资源') : '') +
      button('more', 'Ellipsis', '', '', '文件操作')
    bar.querySelector('.ws-tabs').scrollLeft = pos
  }
  function activate(t, node) {
    if (active) active.view = view.capture()
    if (side === t) side = active
    active = t
    if (t.project) studio.select(t.project)
    document.body.classList.remove('in-desk')
    paintSide()
    paintTabs()
    bar.querySelector('.is-current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    pinned.style.cssText = t.anchor ? 'left:' + t.anchor.x + 'px;top:' + t.anchor.y + 'px;right:auto' : ''
    pinned.innerHTML = t.ref
      ? '<div class="ws-grab">' +
        glyph('Grip', 14) +
        ' 对照参考图</div>' +
        button('unpin', 'X', '', '', '取消对照') +
        '<img alt="对照参考图">'
      : ''
    if (t.ref) pinned.querySelector('img').src = t.ref
    view.bind(t.editor, t.view, node)
    if (side && !t.view) view.fit()
    remember()
  }
  function add(doc, meta = {}) {
    const t = { editor: new Editor(doc), id: uid(), saved: doc, ...meta }
    sessionStarted = true
    list.push(t)
    activate(t)
    return t
  }
  async function open(p, id, node) {
    const old = find(p, id)
    if (old) return activate(old, node)
    const f = p.row(id)
    const doc = await p.read(id, true)
    const t = add(doc, { id, project: p, path: f.path, stamp: f.stamp })
    studio.touch(p, id)
    if (node) activate(t, node)
  }
  function saved(t, doc, stamp) {
    t.saved = doc
    t.stamp = stamp
    if (t.project) t.path = t.project.row(t.id).path
    paintTabs()
    remember()
  }
  async function save(t = active, as = false) {
    if (!t) return
    const doc = t.editor.doc,
      text = serialize(doc)
    try {
      if (!as && t.project) {
        const p = t.project
        if (p.allowed && extensions.snapshot && dirty(t) && t.saved)
          await extensions.snapshot(
            studio.context(p),
            t.id,
            t.saved,
            '保存前 · ' + new Date().toLocaleString(),
            true,
          )
        const item = await p.write(t.id, doc, t.stamp)
        saved(t, doc, item.stamp)
        toast(p.folder.virtual ? '已保存到本机项目副本' : '已写入 ' + t.path)
        return true
      }
      if (!as && t.bound) {
        const item = await native(t.bound.root).write(t.path, text, t.stamp)
        saved(t, doc, item.stamp)
        toast('已保存 ' + t.path)
        return true
      }
      if (bridge) {
        const result = await bridge.postMessage({ op: 'saveAs', name: filename(name(t)), text })
        if (!result) return false
        Object.assign(t, { project: null, id: uid(), bound: result, path: result.path })
        saved(t, doc, result.stamp)
        return true
      }
      download(filename(name(t)), text)
      toast('已生成下载文件，请核对保存位置')
      if (!t.project) saved(t, doc, null)
      return true
    } catch (e) {
      if (as) throw e
      $('#toast').classList.remove('visible')
      let preview = ''
      try {
        const raw = t.project ? await t.project.folder.read(t.path) : await native(t.bound.root).read(t.path)
        preview =
          '<div class="ws-pair"><div>磁盘文件' +
          htmlPic(parse(raw.text)) +
          '</div><div>当前编辑' +
          htmlPic(doc) +
          '</div></div>'
      } catch {}
      if (
        await ask(
          '未能保存 · 原稿与草稿已保留',
          '<p>' + esc(e.message || e) + '</p>' + preview,
          ['另存为副本'],
          null,
          650,
        )
      )
        return save(t, true)
      return false
    }
  }
  async function saveAll() {
    const todo = list.filter(dirty)
    for (const t of todo) if (!(await save(t))) return false
    return true
  }
  async function close(t) {
    if (dirty(t)) {
      const r = await ask('关闭「' + name(t) + '」？', '<p>此图仍有未保存的修改。</p>', [
        '保存并关闭',
        '放弃修改',
      ])
      if (!r || (!r.index && !(await save(t)))) return
    }
    list.splice(list.indexOf(t), 1)
    if (t === side) side = null
    if (t === active) {
      active = null
      if (list.length) {
        const next = side || list.at(-1)
        side = null
        activate(next)
      } else studio.navigate()
    }
    paintSide()
    paintTabs()
    remember()
  }
  function split(first, second) {
    if (first) activate(first)
    side = second && second !== active ? second : null
    paintTabs()
    paintSide()
    view.fit()
    remember()
  }
  async function restore() {
    const data = await storage.get('tabs')
    if (!data?.entries?.length) return toast('未找到上次会话')
    restoring = true
    try {
      const result = []
      for (const e of data.entries) {
        const doc = validate(e.doc)
        const p = e.pid && studio.projects.get(e.token)
        const linked = p?.record.id === e.pid && p?.linked.get(e.id)?.stamp === e.stamp && p?.linked.has(e.id)
        const t =
          (linked && find(p, e.id)) ||
          add(doc, {
            id: linked ? e.id : uid(),
            project: linked ? p : null,
            path: e.path,
            stamp: e.stamp,
            saved: e.dirty ? null : doc,
            bound: e.standalone ? { root: e.standalone } : null,
          })
        t.editor.selected = (e.selected || []).filter((x) => typeof x === 'string')
        t.view = e.view
        result.push(t)
      }
      side = result[data.side]
      activate(result[data.index] || result.at(-1))
      if (data.entries.some((e, i) => e.pid && !result[i].project))
        toast('部分项目尚未打开或磁盘已变化，恢复为独立副本')
    } finally {
      restoring = false
    }
  }
  function changed() {
    if (active) {
      paintTabs()
      remember()
    }
  }
  const showMenu = (el, ops) => popup(el, ops)
  bar.onclick = act(async (e) => {
    const b = e.target.closest('button')
    if (!b) return
    const [k, i] = b.dataset.go.split(':')
    if (k === 'tab') activate(list[i])
    if (k === 'close') await close(list[i])
    if (k === 'back') studio.navigate()
    if (k === 'add') add(view.blank(), { saved: null })
    if (k === 'split') {
      if (side) return split()
      if (list.length < 2) return toast('先打开另一张图稿，再选择分屏')
      const options = list.filter((t) => t !== active)
      if (options.length === 1) return split(active, options[0])
      showMenu(
        b,
        options.map((t) => [name(t), () => split(active, t), 'FileText']),
      )
    }
    if (k === 'resources')
      showMenu(
        b,
        extensions.actions(studio.context(active.project)).map((x) => [x.label, x.run, 'Layers']),
      )
    if (k === 'more')
      showMenu(b, [
        ['另存为…', () => save(active, true), 'Download'],
        ['全部保存', saveAll, 'Files'],
        ['保存到项目…', () => studio.saveToProject(active.editor.doc), 'FolderInput'],
        ['打开图集', () => studio.navigate('gallery'), 'Library'],
      ])
  })
  other.onclick = (e) => {
    if (e.target.closest('[data-go=closeSide]')) split()
    else if (side) activate(side)
  }
  pinned.onpointerdown = (e) => {
    if (!e.target.closest('.ws-grab')) return
    pinned.setPointerCapture(e.pointerId)
    const left = e.clientX - pinned.offsetLeft,
      top = e.clientY - pinned.offsetTop
    pinned.onpointermove = (move) => {
      const x = Math.max(0, Math.min(innerWidth - pinned.offsetWidth, move.clientX - left))
      const y = Math.max(42, Math.min(innerHeight - pinned.offsetHeight, move.clientY - top))
      active.anchor = { x, y }
      Object.assign(pinned.style, { left: x + 'px', top: y + 'px', right: 'auto' })
    }
    pinned.onlostpointercapture = () => {
      pinned.onpointermove = null
    }
  }
  pinned.onclick = (e) => {
    if (e.target.closest('button')) {
      active.ref = null
      pinned.innerHTML = ''
    }
  }
  other.ondragover = (e) => {
    if (e.dataTransfer.types.includes('application/x-sfig')) e.preventDefault()
  }
  other.ondrop = (e) => {
    e.preventDefault()
    if (!side || !e.dataTransfer.types.includes('application/x-sfig')) return
    try {
      const part = copySelection(active.editor.doc, active.editor.selected)
      if (!part.elements.length) throw Error('请先选中图元与连线端点')
      const { doc, ids } = operate(side.editor.doc, [], 'paste', part)
      side.editor.commit(doc, ids)
      paintSide()
      changed()
      toast('已复制到 ' + name(side))
    } catch (e) {
      warn(e)
    }
  }
  window.ccfMayQuit = async () => !list.some(dirty) || (await confirm('仍有未保存的图稿。确认退出？'))
  return {
    get active() {
      return active
    },
    list,
    paintTabs,
    activate,
    add,
    open,
    find,
    save,
    saveAll,
    close,
    split,
    restore,
    changed,
    remember,
    dirty,
    current: (p) =>
      active?.project === p ? { id: active.id, doc: active.editor.doc, ids: active.editor.selected } : null,
    update(p, id, doc, stamp) {
      const t = find(p, id)
      if (!t) return
      t.editor = new Editor(doc)
      saved(t, doc, stamp)
      if (t === active) view.bind(t.editor, t.view)
      if (t === side) paintSide()
    },
    pin(src) {
      if (active) {
        active.ref = src
        activate(active)
      }
    },
  }
}
