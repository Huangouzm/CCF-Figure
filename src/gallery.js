import { storage, filename, parent, join, safeName } from './workfiles.js'
import { parse } from './engine/index.js'
import { extensions } from './addons.js'
import { esc, toast, download } from './ui.js'
import { available, visibleFile } from './project.js'
import { collection, packageLibrary, importLibrary, audit, matches } from './collections.js'
import { ask, confirm, button as b, glyph, popup, htmlPic, readFiles, choices } from './studio-ui.js'

export function folders(p) {
  const dirs = new Set([''])
  for (const e of p.files.values()) {
    if (e.path.split('/').some((k) => k.startsWith('.'))) continue
    let d = e.dir ? e.path : parent(e.path)
    while (d) {
      dirs.add(d)
      d = parent(d)
    }
  }
  return [...dirs].sort().map((d) => [d, d || '项目根目录'])
}
export async function exportPack(pack) {
  const formats = pack.items
    .map(
      (x) =>
        '<div class="ws-line">' +
        htmlPic(x.doc) +
        '<div><strong>' +
        esc(x.title) +
        '</strong><small>' +
        audit(x.doc) +
        '</small></div></div>',
    )
    .join('')
  const r = await ask(
    '检查图集内容',
    '<p>导出所有选中源图、预览和来源信息。源图内的数值、文字和内嵌图片会完整保留。请先检查未发表结果和授权。</p>' +
      formats +
      '<details><summary>查看完整源数据</summary><pre>' +
      esc(JSON.stringify(pack.items, null, 2)) +
      '</pre></details>',
    ['导出 .slib'],
    null,
    600,
  )
  if (r) download(safeName(pack.name) + '.slib', await packageLibrary(pack))
}
export async function copyInto(a, pack, p, open = false) {
  if (!p) return
  let todo = []
  const start = a.dir || ''
  const body =
    '<label>目标 · ' +
    esc(p.record.name) +
    '<select id="ws-target">' +
    choices(folders(p), start) +
    '</select></label><label>文件重名<select id="ws-repeat">' +
    choices([
      ['rename', '自动改名'],
      ['skip', '跳过'],
      ['abort', '有冲突则取消'],
    ]) +
    '</select></label>' +
    (extensions.themed
      ? '<label>图稿风格<select id="ws-theme"><option>保留原样</option><option>应用目标主题</option></select></label>'
      : '') +
    '<div id="ws-plan"></div><label class="row"><input type="checkbox" id="ws-edit" ' +
    (open ? 'checked' : '') +
    '>完成后立即编辑</label>'
  const r = await ask(
    '核对将创建的文件',
    body,
    ['确认复制'],
    (d) => {
      const show = () => {
        const paths = new Set(p.files.keys()),
          dir = d.querySelector('#ws-target').value,
          policy = d.querySelector('#ws-repeat').value
        let conflict = false
        todo = []
        d.querySelector('#ws-plan').innerHTML = pack.items
          .map((x) => {
            const orig = join(dir, filename(x.file || x.title)),
              path = available(orig, paths),
              skip = orig !== path && policy !== 'rename'
            conflict ||= orig !== path
            const doc =
              d.querySelector('#ws-theme')?.selectedIndex === 1 ? extensions.themed(x.doc, p.record) : x.doc
            if (!skip) {
              paths.add(path)
              todo.push({ doc, path })
            }
            return (
              '<div class="ws-line">' +
              htmlPic(doc) +
              '<div>' +
              esc((orig === path ? '' : orig + ' → ') + (skip ? '跳过' : path)) +
              '<small>' +
              audit(doc) +
              '</small></div></div>'
            )
          })
          .join('')
        d.querySelector('[data-choice="0"]').disabled = !todo.length || (conflict && policy === 'abort')
      }
      d.onchange = show
      show()
    },
    600,
  )
  if (!r) return
  const ids = []
  for (const x of todo) ids.push(await p.create(x.doc, x.path.split('/').at(-1), parent(x.path)))
  a.setFolder(parent(todo[0].path))
  await a.navigate('space')
  toast('已创建 ' + ids.length + ' 张独立图稿')
  if (r.d.querySelector('#ws-edit').checked) for (const id of ids) await a.tabs.open(p, id)
}
async function preview(a, pack, i) {
  for (;;) {
    const x = pack.items[i]
    const res = await ask(
      x.title,
      '<div class="ws-big">' +
        htmlPic(x.doc) +
        '</div><p>' +
        esc(x.source) +
        '</p><small>' +
        esc(pack.name) +
        ' · ' +
        (i + 1) +
        ' / ' +
        pack.items.length +
        ' · ' +
        esc(x.tags.join(' · ')) +
        '</small>',
      ['使用这张图', '预览编辑', ...(pack.items.length > 1 ? ['上一张', '下一张'] : [])],
      null,
      830,
    )
    if (!res) return
    if (!res.index) return copyInto(a, { items: [x] }, await a.chooseProject(), true)
    if (res.index === 1) return a.tabs.add(x.doc)
    i = (i + (res.index === 2 ? -1 : 1) + pack.items.length) % pack.items.length
  }
}
export function gallery(host, a, section) {
  const fav = section === 'favorites',
    personal = section === 'personal',
    copies = a.data.packs
  const packs = fav ? [...a.builtins, ...copies] : personal ? copies : a.builtins,
    pack = packs.find((x) => x.id === a.page)
  const all = packs.flatMap((p, i) =>
    p.items.map((x, j) => ({ ...x, pack: p, i, j, token: p.id + '_' + x.key })),
  )
  const star = (k) => a.data.stars.includes(k)
  const filtered = () => a.query || a.filters.length
  const tags = [
    ...new Set(all.filter((x) => !pack || x.pack === pack).flatMap((x) => x.tags.concat(x.pack.tags))),
  ].slice(0, 36)
  const pic = []
  const starButton = (k) =>
    b('star:' + k, 'Star', '', star(k) ? 'ws-gold' : '', star(k) ? '取消收藏' : '收藏')
  function item(x, index, isPack = false) {
    const { i, j } = x
    const token = isPack ? x.pack.id : x.token
    const highlight = pack && a.selected.has(x.token)
    pic.push(x)
    return (
      '<article class="ws-card ' +
      (highlight ? 'is-picked' : '') +
      '" tabindex="0" data-go="' +
      (isPack ? 'pack:' + i : 'preview:' + index) +
      '"><div class="ws-thumb" data-pic="' +
      (pic.length - 1) +
      '"></div>' +
      (isPack
        ? '<span class="ws-count">' + x.pack.items.length + ' 张图</span>'
        : pack
          ? b('select:' + index, highlight ? 'Check' : 'Plus', '', 'ws-select', '选择图稿')
          : '') +
      '<div class="ws-caption"><div><strong>' +
      esc(isPack ? x.pack.name : x.title) +
      '</strong><small>' +
      (fav && !pack ? (copies.includes(x.pack) ? '个人 · ' : '内置 · ') : '') +
      esc(isPack ? x.pack.tags.join(' · ') : pack ? x.tags.join(' · ') : x.pack.name) +
      '</small></div>' +
      starButton(token) +
      '</div></article>'
    )
  }
  function display() {
    pic.length = 0
    const cards = []
    if (!pack)
      for (const [i, p] of packs.entries()) {
        if ((!fav || star(p.id)) && matches(p, a.query, a.filters))
          cards.push(
            item(
              all.find((x) => x.i === i),
              i,
              true,
            ),
          )
      }
    if (pack || filtered() || fav)
      all.forEach((x, i) => {
        if (
          (!pack || x.pack.id === pack.id) &&
          (pack || !fav || star(x.token)) &&
          matches(x, a.query, a.filters)
        )
          cards.push(item(x, i))
      })
    if (fav && !pack && a.project) {
      for (const row of a.project.rows().filter((f) => f.favorite && matches(f, a.query, a.filters))) {
        pic.push({ get: () => a.project.read(row.id) })
        cards.push(
          '<article class="ws-card" data-go="myStar:' +
            row.id +
            '"><div class="ws-thumb" data-pic="' +
            (pic.length - 1) +
            '"></div><div class="ws-caption"><div><strong>' +
            esc(row.title) +
            '</strong><small>' +
            esc(a.project.record.name + ' · ' + row.path) +
            '</small></div>' +
            b('unstar:' + row.id, 'Star', '', 'ws-gold', '取消收藏') +
            '</div></article>',
        )
      }
    }
    const empty = filtered()
      ? '没有匹配项。请尝试其他关键词或清空筛选。'
      : personal
        ? '还没有个人模板。可以导入 .slib 或 .sfig 文件、添加模板目录，或在「我的项目」中右键点击图稿，选择「存为个人模板」。'
        : '点图集或图稿上的星标，即可在这里查看收藏。'
    host.querySelector('#ws-grid').innerHTML = cards.join('') || '<p class="ws-none">' + empty + '</p>'
    a.thumbs(host, pic)
    const badge = host.querySelector('[data-go=use]')
    if (badge)
      badge.querySelector('span').textContent = a.selected.size
        ? '使用选中 (' + a.selected.size + ')'
        : '使用整套'
  }
  const heading = pack
    ? b('return', 'ArrowLeft', '返回') +
      b('libraryMore', 'Ellipsis', '', 'outline', '图集操作') +
      b('use', 'FolderInput', '使用整套', 'primary')
    : fav
      ? (extensions.actions ? b('components', 'Shapes', '收藏的组件', 'outline') : '') +
        b('gallery', 'ArrowRight', '典型图库', 'outline')
      : personal
        ? b('libFolder', 'FolderPlus', '添加模板目录', 'outline') +
          b('loadPack', 'Upload', '导入图集', 'primary')
        : '<small>软件内置 · 使用时创建独立副本</small>'
  host.innerHTML =
    a.title(pack?.name || (fav ? '我的收藏' : personal ? '个人模板库' : '典型图库'), heading) +
    '<div class="ws-controls"><label class="ws-search">' +
    glyph('Search') +
    '<input type="search" placeholder="搜索图集、图稿或标签" value="' +
    esc(a.query) +
    '"></label>' +
    b('clear', 'X', '清空筛选') +
    '</div>' +
    '<div class="ws-tags">' +
    tags.map((t, i) => b('tag:' + i, null, t, a.filters.includes(t) ? 'active' : '')).join('') +
    '</div>' +
    (pack
      ? '<div class="ws-controls">' +
        b('whole', 'FolderPlus', '整套新建项目', 'outline') +
        (extensions.extract ? b('extract', 'Palette', '仅提取样式', 'outline') : '') +
        '<small>点缩略图放大 · 点左上角加号多选</small></div>'
      : '') +
    '<div id="ws-grid" class="ws-grid"></div>'
  host.querySelector('input[type=search]').oninput = (e) => {
    a.query = e.target.value
    display()
  }
  display()
  a.action = async (k, arg, node) => {
    if (k === 'myStar') return a.tabs.open(a.project, arg)
    if (k === 'unstar') {
      await a.project.change(() => (a.project.row(arg).favorite = false))
      return a.refresh()
    }
    if (k === 'tag') {
      const v = tags[arg]
      a.filters = a.filters.includes(v) ? a.filters.filter((t) => t !== v) : [...a.filters, v]
      return a.refresh()
    }
    if (k === 'clear') {
      a.query = ''
      a.filters = []
      return a.refresh()
    }
    if (k === 'pack' || k === 'return') {
      a.page = k === 'pack' ? packs[arg].id : ''
      a.query = ''
      a.filters = []
      a.selected.clear()
      host.scrollTop = 0
      return a.refresh()
    }
    if (k === 'components') return a.navigate('library-favorites')
    if (k === 'preview') return preview(a, all[arg].pack, all[arg].j)
    if (k === 'select') {
      const token = all[arg].token
      if (a.selected.has(token)) a.selected.delete(token)
      else a.selected.add(token)
      return display()
    }
    const chosen =
      pack && a.selected.size
        ? { ...pack, items: all.filter((x) => x.pack === pack && a.selected.has(x.token)) }
        : pack
    if (k === 'use') return copyInto(a, chosen, await a.chooseProject(), chosen.items.length === 1)
    if (k === 'whole') return copyInto(a, pack, await a.createProject())
    if (k === 'extract') {
      const p = await a.chooseProject()
      if (
        p &&
        (await confirm(
          '从「' + chosen.items[0].title + '」提取主题到 ' + p.record.name + '？原图与已有项目图稿保持不变。',
        ))
      ) {
        await extensions.extract(a.context(p), chosen.items[0].doc)
        return a.navigate('themes')
      }
    }
    if (k === 'libraryMore')
      return popup(node, [
        ['导出所选图集', () => exportPack(chosen), 'Download'],
        copies.includes(pack) && [
          a.selected.size ? '编辑所选图稿标签' : '编辑图集标签',
          async () => {
            const rows = a.selected.size
              ? pack.items.filter((x) => a.selected.has(pack.id + '_' + x.key))
              : [pack]
            const result = await ask(
              '标签 · 逗号分隔',
              '<input value="' + esc(rows[0].tags.join(', ')) + '">',
              ['保存'],
            )
            if (result) {
              for (const row of rows)
                row.tags = result.value
                  .split(/[,，]/)
                  .map((t) => t.trim())
                  .filter(Boolean)
              await storage.set('pack:' + pack.id, pack)
              a.refresh()
            }
          },
          'Tags',
        ],
        copies.includes(pack) && [
          '从个人模板库移除',
          async () => {
            if (await confirm('从个人模板库中移除此图集？项目中的副本不受影响。')) {
              a.data.packs = copies.filter((x) => x !== pack)
              const removed = new Set([pack.id, ...pack.items.map((x) => pack.id + '_' + x.key)])
              a.data.stars = a.data.stars.filter((id) => !removed.has(id))
              await a.store()
              await storage.set('pack:' + pack.id, undefined)
              a.page = ''
              a.selected.clear()
              a.query = ''
              a.filters = []
              await a.refresh()
            }
          },
          'Trash2',
        ],
      ])
    if (k === 'libFolder' || k === 'loadPack') {
      const files = await readFiles('.slib,.sfig', k === 'libFolder', k === 'libFolder')
      if (!files.length) return
      const packs = [],
        items = []
      for (const f of files) {
        if (f.webkitRelativePath.split('/').some((k) => k.startsWith('.'))) continue
        if (/\.slib$/i.test(f.name)) packs.push(await importLibrary(f))
        else if (visibleFile(f.name)) items.push({ title: f.name.slice(0, -5), doc: parse(await f.text()) })
      }
      if (items.length) packs.push(collection(files[0].webkitRelativePath.split('/')[0] || '个人图集', items))
      if (!packs.length) throw Error('未找到 .sfig 或 .slib 文件')
      if (
        await ask(
          '导入到个人模板库',
          packs
            .map(
              (p) =>
                '<strong>' +
                esc(p.name) +
                (copies.some((v) => v.name === p.name) ? ' · 个人模板库中已有同名图集，将保留两套' : '') +
                '</strong>' +
                p.items
                  .map((x) => '<div class="ws-line">' + htmlPic(x.doc) + esc(x.title) + '</div>')
                  .join(''),
            )
            .join(''),
          ['添加副本'],
        )
      )
        for (const p of packs) await a.addPack(p)
    }
  }
}
