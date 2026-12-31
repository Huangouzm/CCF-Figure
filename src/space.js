import { esc, toast, download } from './ui.js'
import {
  virtual,
  storage,
  uid,
  basename,
  parent,
  join,
  filename,
  safeName,
  pickDirectory,
} from './workfiles.js'
import { parse, serialize } from './engine/index.js'
import { available, backupProject, unpackBackup } from './project.js'
import { collection } from './collections.js'

import {
  readFiles,
  ask,
  confirm,
  prompt,
  button as b,
  glyph,
  htmlPic,
  popup,
  choices,
  act,
} from './studio-ui.js'
import { exportPack, folders, copyInto } from './gallery.js'
import { extensions } from './addons.js'
const tags = (t) =>
  t
    .split(/[,，]/)
    .map((x) => x.trim())
    .filter(Boolean)
const selected = (a, p) => p.rows().filter((x) => a.selected.has(x.id))
const buttonList = (items) => items.map((x) => x && b(...x)).join('')
async function compare(a, issue) {
  const p = a.project,
    old = await storage.get(p.cacheKey(issue.row.id))
  let options = issue.replacement ? [issue.replacement] : p.rows()
  let current = 0
  if (!options.length) return toast('当前目录没有可用候选。请重新连接磁盘或恢复原件。')
  const result = await ask(
    '重新关联 · ' + issue.row.title,
    '<small>原路径 · ' +
      esc(issue.row.path) +
      '</small><select>' +
      choices(options.map((x, i) => [String(i), x.path])) +
      '</select>' +
      '<div class="ws-pair"><div>此前预览' +
      (old ? htmlPic(old) : '<p>无可用缓存</p>') +
      '</div><div>磁盘文件<div id="ws-disk"></div></div></div><p>沿用历史将保留原图的图注与论文引用。独立新图会让原条目继续等待关联。</p>',
    ['沿用原图历史', '作为独立新图'],
    (d) => {
      const show = act(async () => {
        const i = (current = d.querySelector('select').selectedIndex)
        d.querySelector('[data-choice="0"]').disabled = true
        d.querySelector('#ws-disk').textContent = '正在读取…'
        try {
          const raw = await p.folder.read(options[i].path)
          if (current !== i) return
          d.querySelector('#ws-disk').innerHTML = htmlPic(parse(raw.text))
          d.querySelector('[data-choice="0"]').disabled = false
        } catch (e) {
          d.querySelector('#ws-disk').textContent = e.message
        }
      })
      d.onchange = show
      show()
    },
    730,
  )
  if (!result) return
  const target = options[current]
  if (
    !result.index &&
    !issue.replacement &&
    !(await confirm('将「' + target.path + '」与原稿关联？候选稿独立的历史会留下，已有论文条目需重新指定。'))
  )
    return
  if (a.tabs.find(p, issue.row.id) || a.tabs.find(p, target.id))
    throw Error('请先保存并关闭相关标签，再进行关联')
  await p.resolve(issue.row.id, target.path, !result.index)
  await a.refresh()
}
async function projectMenu(a, el, entry) {
  popup(el, [
    [
      entry.pinned ? '取消置顶' : '置顶项目',
      async () => {
        entry.pinned = !entry.pinned
        await a.store()
        a.refresh()
      },
      'Pin',
    ],
    !entry.virtual && [
      '重新定位',
      async () => {
        if (await a.attach(await pickDirectory(), entry)) await a.refresh()
      },
      'FolderSearch',
    ],
    [
      '从工作台移除',
      async () => {
        if (!(await confirm('仅取消「' + entry.name + '」的工作台关联。磁盘原件保持不变。'))) return
        if (a.tabs.list.some((t) => t.project?.folder.token === entry.token))
          throw Error('请先关闭项目中的标签')
        if (a.project?.folder.token === entry.token) a.select(null)
        await a.projects.get(entry.token)?.folder.forget?.()
        a.projects.delete(entry.token)
        a.data.recent = a.data.recent.filter((e) => e !== entry)
        a.data.last = a.data.last.filter((e) => e.token !== entry.token)
        await a.store()
        await a.refresh()
      },
      'X',
    ],
  ])
}
async function transfer(a, ids, target, kind) {
  const p = a.project
  if (ids.some((id) => a.tabs.find(p, id) && a.tabs.dirty(a.tabs.find(p, id))))
    throw Error('请先保存所选图稿的修改')
  const paths = new Set(p.files.keys())
  const picks = ids.map((id) => {
    const row = p.row(id)
    const to =
      kind === 'trash'
        ? '.ccf/trash/' + uid() + '.sfig'
        : available(kind === 'restore' ? row.path : join(target, basename(row.path)), paths)
    paths.add(to)
    return { id, row, to }
  })
  const result = await ask(
    kind === 'trash' ? '移入应用回收站' : kind === 'restore' ? '恢复图稿' : '核对文件操作',
    picks.map((x) => '<p>' + esc(x.row.path) + (kind === 'trash' ? '' : ' → ' + esc(x.to)) + '</p>').join(''),
    kind === 'trash'
      ? ['移入回收站']
      : kind === 'restore'
        ? ['确认恢复']
        : kind === 'drag'
          ? ['移动到此处', '复制到此处']
          : ['确认移动'],
  )
  if (!result) return
  for (const { id, to, row } of picks) {
    if (result.index) {
      await p.create(await p.read(id, true), basename(to), parent(to))
      continue
    }
    const t = a.tabs.find(p, id)
    if (t && kind === 'trash') await a.tabs.close(t)
    await p.move(id, to, kind)
    if (t && kind !== 'trash') {
      t.path = row.path
      t.stamp = row.stamp
    }
  }
  a.selected.clear()
  await a.navigate(kind === 'trash' || kind === 'restore' ? 'trash' : 'space')
}
async function makePack(a, rows, send) {
  const name = await prompt(send ? '导出图集名称' : '个人模板名称', a.project.record.name)
  if (!name) return
  const items = []
  for (const f of rows)
    items.push({
      title: f.title,
      tags: f.tags,
      doc: a.tabs.find(a.project, f.id)?.editor.doc || (await a.project.read(f.id, true)),
    })
  const pack = collection(name, items)
  if (send) return exportPack(pack)
  if (
    await ask(
      '保存到个人模板库',
      '<p>图稿将保留全部可编辑内容，包括内嵌数据。若需去除未公开结果，请先在副本中替换数据或文字。</p>' +
        items.map((x) => '<div class="ws-line">' + htmlPic(x.doc) + esc(x.title) + '</div>').join(''),
      ['保存个人模板'],
    )
  )
    await a.addPack(pack)
}
export function manage(a, target, f) {
  const p = a.project,
    folder = p.folder
  const edit = async (fn) => {
    await p.change(() => fn(p.row(f.id)))
    await a.refresh()
  }
  const copy = async (full) => {
    const active = a.tabs.find(p, f.id)
    const doc = active?.editor.doc || (await p.read(f.id, true))
    const id = await p.create(doc, basename(f.path), parent(f.path), {
      title: f.title + ' 副本',
      tags: f.tags,
    })
    if (full) await p.change((record) => extensions.clone(record, f.id, id))
    await a.refresh()
  }
  const move = async () => {
    const r = await ask('移动到子目录', '<select>' + choices(folders(p)) + '</select>', ['继续'])
    if (r) await transfer(a, [f.id], r.d.querySelector('select').value, 'move')
  }
  popup(target, [
    ['打开编辑', () => a.tabs.open(p, f.id), 'FileText'],
    [
      '重命名',
      async () => {
        const value = await prompt('图稿文件名', basename(f.path))
        if (!value) return
        const to = join(parent(f.path), filename(value))
        if (to === f.path) return
        await p.move(f.id, to)
        const t = a.tabs.find(p, f.id)
        if (t) {
          t.path = to
          t.stamp = p.row(f.id).stamp
        }
        await a.refresh()
      },
      'PencilLine',
    ],
    [
      '标签与标题',
      async () => {
        const r = await ask(
          '标签与标题',
          '<label>显示名称<input value="' +
            esc(f.title) +
            '"></label><label>标签 · 用逗号分隔<input value="' +
            esc((f.tags || []).join(', ')) +
            '"></label>',
          ['保存'],
        )
        if (r)
          await edit((x) => {
            x.title = r.value.trim() || f.title
            x.tags = tags(r.d.querySelectorAll('input')[1].value)
          })
      },
      'Tags',
    ],
    [f.favorite ? '取消收藏' : '收藏图稿', () => edit((x) => (x.favorite = !x.favorite)), 'Star'],
    ['设为项目封面', () => edit(() => (p.record.cover = f.id)), 'Image'],
    ['创建独立副本', () => copy(false), 'Copy'],
    extensions.clone && ['连同历史版本复制', () => copy(true), 'History'],
    ['移动到…', move, 'FolderInput'],
    ['下载 .sfig', async () => download(basename(f.path), serialize(await p.read(f.id, true))), 'Download'],
    ['存为个人模板', () => makePack(a, [f], false), 'Library'],
    folder.reveal && ['在 Finder 中显示', () => folder.reveal(f.path), 'SquareArrowOutUpRight'],
    ['移入回收站', () => transfer(a, [f.id], '', 'trash'), 'Trash2'],
  ])
}
export function space(host, a, where) {
  const p = a.project,
    trash = where === 'trash'
  const rec = a.data.recent
  const dirs = p ? folders(p) : []
  const recent = rec.map((x, i) => ({ x, i })).sort((a, b) => Number(b.x.pinned) - Number(a.x.pinned))
  const projectList = recent
    .map(
      ({ x, i }) =>
        '<div class="ws-project ' +
        (x.token === p?.folder.token ? 'is-current' : '') +
        '">' +
        b('recent:' + i, x.pinned ? 'Pin' : 'FolderClosed', x.name, '', x.path || x.name) +
        b('projectMenu:' + i, 'Ellipsis', '', '', '项目选项') +
        '</div>',
    )
    .join('')
  const actions = buttonList([
    ['folder', 'FolderOpen', '打开文件夹', 'outline'],
    ['local', 'HardDrive', '本机副本', 'outline'],
    ['loadBackup', 'FileArchive', '恢复备份', 'outline'],
    ['create', 'FolderPlus', '新建项目', 'primary'],
  ])
  host.innerHTML =
    a.title(trash ? '回收站' : '我的项目', actions) + '<div class="ws-recent">' + projectList + '</div>'
  const rows = p?.rows() || []
  let visible = []
  if (p) {
    const cover = p.record.cover && p.linked.has(p.record.cover)
    host.insertAdjacentHTML(
      'beforeend',
      '<div class="ws-heading">' +
        (cover ? '<div id="ws-cover"></div>' : '') +
        '<div><h2>' +
        esc(p.record.name) +
        '</h2><small>' +
        esc(p.folder.virtual ? '本机项目副本 · 记得导出备份' : p.folder.path || '已授权文件夹') +
        '</small></div><div class="push"></div>' +
        buttonList([
          ['refresh', 'RefreshCw', '刷新'],
          !trash && ['newDir', 'FolderPlus', '子目录'],
          !trash && ['newFig', 'FilePlus2', '新建图稿', 'outline'],
          !trash && ['backup', 'Download', '', 'outline', '备份整个项目（含历史）'],
        ]) +
        '</div>',
    )
    if (cover)
      p.read(p.record.cover)
        .then((d) => {
          const box = host.querySelector('#ws-cover')
          if (box) box.innerHTML = htmlPic(d)
        })
        .catch(() => {})
    if (trash) {
      const gone = p.record.figures.filter((f) => f.trash)
      host.insertAdjacentHTML(
        'beforeend',
        gone
          .map(
            (f) =>
              '<div class="ws-controls">' +
              glyph('Trash2') +
              esc(f.path) +
              '<div class="push"></div>' +
              b('restoreFile:' + f.id, 'RotateCcw', '恢复', 'outline') +
              '</div>',
          )
          .join('') || '<p>此项目的回收站为空。</p>',
      )
    } else {
      const path = a.dir ? a.dir.split('/') : []
      const issues = p.issues
        .map(
          (x, i) =>
            '<div class="ws-alert">' +
            esc(x.row.path) +
            ' · ' +
            (x.replacement ? '文件身份已变化' : '找不到原件') +
            b('relink:' + i, 'FolderSearch', '核对关联') +
            '</div>',
        )
        .join('')
      host.insertAdjacentHTML(
        'beforeend',
        issues +
          '<div class="ws-controls"><label class="ws-search">' +
          glyph('Search') +
          '<input placeholder="搜索名称、路径或标签" type="search" value="' +
          esc(a.query) +
          '"></label><select id="sort">' +
          choices(
            [
              ['recent', '最近修改'],
              ['name', '名称排序'],
              ['favorite', '仅收藏'],
            ],
            a.sort,
          ) +
          '</select>' +
          b('toggleLayout', a.settings.list ? 'LayoutGrid' : 'List', '', 'outline', '切换布局') +
          b('allFiles', 'CheckSquare', '全选') +
          '</div>' +
          '<div class="ws-controls">' +
          b('dir:0', 'FolderOpen', '项目根目录') +
          path
            .map(
              (x, i) =>
                glyph('ChevronRight', 13) +
                b('dir:' + dirs.findIndex((t) => t[0] === path.slice(0, i + 1).join('/')), null, x),
            )
            .join('') +
          '</div><div id="ws-selected"></div><div class="ws-grid" id="ws-files"></div>',
      )
    }
  } else
    host.insertAdjacentHTML(
      'beforeend',
      '<div class="ws-empty">' +
        glyph('FolderOpen', 36) +
        '<h2>选择项目，开始整理图稿</h2><p>浏览已有目录不会改动文件。没有目录权限时可建立本机副本。</p></div>',
    )
  function show() {
    const grid = host.querySelector('#ws-files')
    if (!grid) return
    const q = a.query.trim().toLowerCase()
    visible = rows
      .filter(
        (f) =>
          (q
            ? [f.title, f.path, ...(f.tags || [])].join(' ').toLowerCase().includes(q)
            : parent(f.path) === a.dir) &&
          (a.sort !== 'favorite' || f.favorite),
      )
      .sort((x, y) => (a.sort === 'recent' ? y.mtime - x.mtime : x.title.localeCompare(y.title)))
    const subdirs = dirs
      .map(([d], i) =>
        !q && d && parent(d) === a.dir ? b('dir:' + i, 'FolderClosed', basename(d), 'ws-dir') : null,
      )
      .join('')
    grid.classList.toggle('ws-list', a.settings.list)
    grid.innerHTML =
      subdirs +
      visible
        .map(
          (f, i) =>
            '<article class="ws-card ' +
            (a.selected.has(f.id) ? 'is-picked' : '') +
            '" draggable="true" tabindex="0" data-go="figure:' +
            f.id +
            '"><div class="ws-thumb" data-pic="' +
            i +
            '"></div>' +
            b('chooseFile:' + f.id, a.selected.has(f.id) ? 'Check' : 'Plus', '', 'ws-select', '选择图稿') +
            '<div class="ws-caption"><div><strong>' +
            esc((f.favorite ? '★ ' : '') + f.title) +
            '</strong><small title="' +
            esc(f.path) +
            '">' +
            esc(f.path) +
            ' · ' +
            (f.mtime ? new Date(f.mtime).toLocaleDateString() : '') +
            '</small></div>' +
            b('moreFile:' + f.id, 'Ellipsis', '', '', '图稿操作') +
            '</div></article>',
        )
        .join('')
    if (!grid.childElementCount)
      grid.innerHTML = '<p class="ws-none">这里还没有匹配的图稿。可从典型图库复制或导入本地文件。</p>'
    a.thumbs(
      grid,
      visible.map((f) => ({ get: () => p.read(f.id) })),
    )
    const count = a.selected.size
    host.querySelector('#ws-selected').innerHTML = count
      ? '<div class="ws-controls"><strong>已选 ' +
        count +
        '</strong>' +
        buttonList([
          ['unselect', 'X', '取消选择'],
          count === 2 && ['dual', 'Columns2', '分屏编辑'],
          ['template', 'Library', '存为模板'],
          ['send', 'Download', '导出图集'],
          ['trashMany', 'Trash2', '回收站'],
        ]) +
        '</div>'
      : ''
  }
  if (p && !trash) {
    show()
    host.oninput = (e) => {
      if (e.target.type === 'search') {
        a.query = e.target.value
        show()
      }
    }
    host.onchange = (e) => {
      if (e.target.id === 'sort') {
        a.sort = e.target.value
        show()
      }
    }
    host.oncontextmenu = (e) => {
      const el = e.target.closest('article')
      if (el) {
        e.preventDefault()
        manage(a, e, p.row(el.dataset.go.split(':')[1]))
      }
    }
    host.ondragstart = (e) => {
      const el = e.target.closest('article')
      if (el) e.dataTransfer.setData('application/x-figure', el.dataset.go.split(':')[1])
    }
    host.ondragover = (e) => {
      if (e.target.closest('[data-go^="dir:"]')) e.preventDefault()
    }
    host.ondrop = (e) => {
      const el = e.target.closest('[data-go^="dir:"]')
      if (!el) return
      e.preventDefault()
      const id = e.dataTransfer.getData('application/x-figure')
      if (id)
        act(() =>
          transfer(a, a.selected.has(id) ? [...a.selected] : [id], dirs[+el.dataset.go.slice(4)][0], 'drag'),
        )()
    }
  }
  a.action = async (k, id, el, e) => {
    if (k === 'projectMenu') return projectMenu(a, el, rec[id])
    if (k === 'loadBackup') {
      const [file] = await readFiles('.zip')
      if (!file) return
      const { project, content } = await unpackBackup(file)
      if (
        !(await confirm(
          '将「' + project.name + '」的 ' + content.length + ' 份文件导入本机副本？现有目录将保持不变。',
        ))
      )
        return
      const f = virtual(project.name)
      for (const item of content) await f.write(item.path, item.text, null)
      if (await a.attach(f)) return a.navigate('space')
      return
    }
    if (!p) return
    if (k === 'dir') {
      a.setFolder(dirs[id][0])
      a.query = ''
      return a.refresh()
    }
    if (k === 'newDir') {
      const n = await prompt('新建子目录')
      if (n) {
        await p.folder.mkdir(join(a.dir, safeName(n)))
        await a.rescan(p)
        await a.refresh()
      }
    }
    if (k === 'newFig') {
      const name = await prompt('图稿名称', '未命名图稿')
      if (name) {
        let doc = { ...a.view.blank(), name }
        if (p.record.resources?.theme && extensions.themed) doc = extensions.themed(doc, p.record)
        const id = await p.create(doc, name, a.dir)
        return a.tabs.open(p, id)
      }
    }
    if (k === 'relink') return compare(a, p.issues[id])
    if (k === 'moreFile') return manage(a, el, p.row(id))
    if (k === 'restoreFile') return transfer(a, [id], '', 'restore')
    if (k === 'figure' && !e.shiftKey && !e.metaKey && !e.ctrlKey) return a.tabs.open(p, id)
    if (k === 'chooseFile' || k === 'figure') {
      if (a.selected.has(id)) a.selected.delete(id)
      else a.selected.add(id)
      show()
    }
    if (k === 'toggleLayout') {
      a.settings.list = !a.settings.list
      show()
    }
    if (k === 'allFiles') {
      visible.forEach((x) => a.selected.add(x.id))
      show()
    }
    if (k === 'unselect') {
      a.selected.clear()
      show()
    }
    if (k === 'dual') {
      const [x, y] = selected(a, p)
      await a.tabs.open(p, x.id)
      await a.tabs.open(p, y.id)
      a.tabs.split(a.tabs.find(p, x.id), a.tabs.find(p, y.id))
    }
    if (k === 'template' || k === 'send') return makePack(a, selected(a, p), k === 'send')
    if (k === 'trashMany') return transfer(a, [...a.selected], '', 'trash')
    if (k === 'backup') {
      if (!(await confirm('下载项目备份？包含图稿、清单、私有资源、回收站和历史，仅供个人保存。'))) return
      if (a.tabs.list.some((t) => t.project === p && a.tabs.dirty(t)))
        throw Error('项目有未保存的修改，请先保存图稿')
      download(safeName(p.record.name) + '-backup.zip', await backupProject(p))
    }
  }
}
