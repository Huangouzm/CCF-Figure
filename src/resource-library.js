import {
  uid,
  updateResources,
  prune,
  readSnapshot,
  writeAsset,
  partFrom,
  insertPart,
  templateCopy,
  inventory,
} from './resource-core.js'
import { esc, download, icon } from './ui.js'
import { layout, parse, parseJSON, validate } from './engine/index.js'
import { component, catalog } from './science.js'
import { zip, unzip } from './archive.js'
import {
  action,
  button,
  field,
  check,
  select,
  title,
  val,
  dialog,
  preview,
  figures,
  chooseFile,
} from './resource-view.js'

const personalKey = 'ccf.resources.parts.1',
  favKey = 'ccf.resources.stars.1'
const userItems = async (ctx) => (await ctx.storage.get(personalKey)) || []
const localItems = (ctx) => ctx.project?.resources?.library || []
async function catalogItems(ctx) {
  const legacy = JSON.parse(localStorage.getItem('ccf.sfig.shelf') || '[]').map(({ name, part }, i) => ({
    id: 'shelf' + i,
    name,
    category: '旧版组件',
    part,
    scope: '历史收藏',
  }))
  const library = []
  for (const item of localItems(ctx)) {
    try {
      library.push({ ...item, part: await readSnapshot(ctx, item), scope: '项目' })
    } catch (e) {
      library.push({ ...item, error: e.message, scope: '项目' })
    }
  }
  const stock = ['feature', 'network', 'embedding', 'tensor', 'line', 'bar', 'attention', 'panels'].map(
    (kind) => {
      const n = component(kind)
      return {
        scope: '内置',
        id: 'stock-' + kind,
        category: 'data' in catalog[kind].defaults ? '示意图表' : '科研组件',
        name: catalog[kind].label,
        part: {
          version: '1.0',
          canvas: { width: n.w + 24, height: n.h + 24 },
          elements: [{ ...n, x: 12, y: 12 }],
        },
      }
    },
  )
  return [...library, ...(await userItems(ctx)).map((x) => ({ ...x, scope: '个人' })), ...legacy, ...stock]
}
async function saveItem(ctx, scope, part, name, category) {
  if (!name) throw Error('请填写名称')
  const item = { id: uid(), name, category: category || '未分类' }
  if (scope === '个人') {
    await ctx.storage.set(personalKey, [{ ...item, part }, ...(await userItems(ctx))])
  } else {
    const asset = await writeAsset(ctx, part)
    try {
      await updateResources(ctx, { library: [{ ...item, ...asset }, ...localItems(ctx)] })
    } catch (e) {
      await prune(ctx, [asset])
      throw e
    }
  }
}
function contents(doc) {
  const { charts, images, words } = inventory(doc)
  return `<p class="rs-note">${words} 处文字 · ${charts.length} 组数据 · ${images.length} 张图片</p>
  ${charts.length ? `<p>图表　${charts.map(esc).join('、')}</p>` : ''}
  ${images.length ? `<p>内嵌图片　${images.map(esc).join('、')}</p>` : ''}`
}
function saveDialog(ctx, cur, refresh) {
  const selection = cur.ids.length > 0
  const d = dialog(
    ctx,
    '存为资源或模板',
    `<div class="rs-row">${field('name', '资源名', selection ? '组件副本' : cur.doc.name || '图稿副本', 'text', 'maxlength=120')}
      ${field('category', '分类', selection ? '常用模块' : '论文模板', 'text', 'maxlength=64')}</div>
    <div class="rs-row">${select('scope', '保存位置', [
      ['个人', '个人 · 跨项目使用'],
      ['项目', '项目 · 随目录迁移'],
    ])}
      ${select('source', '内容', [...(selection ? [['part', '当前选区']] : []), ['whole', '整张图稿']])}</div>
    ${check('data', '重建参数图表，使用示意数据并清除原表')}
    ${check('words', '将一般文字替换为示例文字')}
    <p class="rs-note">图表替换会重建原生数据组件。手绘路径、图片、公式与其他元数据仍需单独核对。</p>
    <div data-content></div>`,
    '保存副本',
    async (d) => {
      const doc = read()
      await saveItem(ctx, val(d, 'scope'), doc, val(d, 'name'), val(d, 'category'))
      await refresh?.()
      ctx.toast('资源已保存，后续插入为独立副本')
    },
  )
  function read() {
    const part = val(d, 'source') === 'part' ? partFrom(cur.doc, cur.ids) : cur.doc
    return templateCopy(
      part,
      val(d, 'name'),
      d.querySelector('[name=data]').checked,
      d.querySelector('[name=words]').checked,
    )
  }
  const update = () => {
    try {
      const part = read()
      d.querySelector('[data-content]').innerHTML = preview(part) + contents(part)
      d.querySelector('.rs-error').textContent = ''
    } catch (e) {
      d.querySelector('[data-content]').innerHTML = ''
      d.querySelector('.rs-error').textContent = e.message
    }
  }
  d.onchange = update
  update()
}
export function saveCurrent(ctx) {
  const cur = ctx.current()
  if (!cur?.doc) throw Error('请先打开图稿')
  saveDialog(ctx, cur)
}
async function modify(ctx, item, fields) {
  const project = item.scope === '项目'
  const list = project ? localItems(ctx) : await userItems(ctx)
  const next = fields
    ? list.map((x) => (x.id === item.id ? { ...x, ...fields } : x))
    : list.filter((x) => x.id !== item.id)
  if (project) {
    await updateResources(ctx, { library: next })
    if (!fields) await prune(ctx, [item])
  } else await ctx.storage.set(personalKey, next)
}
function exportResource(ctx, item) {
  const doc = validate(item.part)
  dialog(
    ctx,
    '核对资源包',
    `${preview(doc)}${contents(doc)}
    <p class="rs-warning">将包含当前图稿的全部图元、内嵌数据和元数据。请核对示意数据和素材授权。</p>
    <details><summary>核对完整源文件</summary><textarea readonly rows="8">${esc(JSON.stringify(doc, null, 2))}</textarea></details>`,
    '下载资源包',
    async () => {
      const meta = { version: 1, name: item.name, category: item.category }
      download(
        'CCF-Resource.zip',
        await zip({ 'resource.json': JSON.stringify(meta), 'figure.sfig': JSON.stringify(doc) }),
      )
    },
  )
}
async function importResource(ctx, file, refresh) {
  if (file.size > 128 * 1024 * 1024) throw Error('资源文件过大，请拆分后导入')
  let part
  if (/\.sfig$/i.test(file.name)) part = parse(await file.text())
  else {
    const files = await unzip(file),
      utf8 = new TextDecoder('utf-8', { fatal: true })
    const meta = parseJSON(utf8.decode(files['resource.json']))
    if (meta?.version !== 1 || typeof meta.name !== 'string')
      throw Error('请选择 CCF 资源包或独立 .sfig 文件')
    part = parse(utf8.decode(files['figure.sfig']))
    part.name = meta.name
  }
  saveDialog(ctx, { ids: [], doc: part }, refresh)
}
function useResource(ctx, item) {
  const list = figures(ctx)
  dialog(
    ctx,
    '使用 ' + item.name,
    `${preview(item.part)}${contents(item.part)}
    ${select('target', '插入到', [['', '新建一张独立图稿'], ...list], ctx.current()?.id)}
    <p class="rs-note">插入时重新分配图元 ID，保留内部连线。原组件和原稿保持不变。</p>`,
    '使用副本',
    async (d) => {
      const id = val(d, 'target')
      if (!id) {
        const newId = await ctx.create({ ...item.part, name: item.name }, item.name)
        await ctx.open(newId)
        return
      }
      await ctx.open(id)
      const current = ctx.current()
      if (current?.id !== id) throw Error('请先打开目标图稿')
      const next = insertPart(current.doc, item.part, item.id)
      await ctx.commit(next.doc, next.ids)
      ctx.toast('已插入可独立修改的副本')
    },
  )
}
async function dependencies(ctx, item) {
  const rows = []
  for (const f of ctx.figures()) {
    try {
      const refs = [...layout(await ctx.read(f.id)).values()].filter(
        (e) => e.node.meta?.ccfResource === item.id,
      )
      if (refs.length) rows.push([f.path, refs.map((e) => e.node.id).join('、')])
    } catch (e) {
      rows.push([f.path, e.message])
    }
  }
  dialog(
    ctx,
    '使用记录 · ' + item.name,
    `<p class="rs-note">仅扫描本项目已保存的图稿。插入的是独立副本，删除资源不会改动图稿。</p>` +
      (rows
        .map(([name, items]) => `<div class="rs-card"><b>${esc(name)}</b><div>${esc(items)}</div></div>`)
        .join('') || '<p>本项目中尚未使用此资源。</p>'),
  )
}
export async function renderLibrary(root, ctx, favoritesOnly = false) {
  const stars = new Set((await ctx.storage.get(favKey)) || [])
  let items = await catalogItems(ctx)
  root.innerHTML =
    title(
      '资源库',
      '在任何项目中复用个人组件，项目资源随文件夹一起迁移。',
      button('import', '导入资源', 'open') + button('add', '从图稿制作', 'plus', true),
    ) +
    `<div class="rs-row rs-filter">${field('search', '搜索', '', 'search', 'placeholder="名称或分类"')}
      ${select(
        'scope',
        '资源范围',
        [
          ['', '全部'],
          ['收藏', '已收藏'],
          ['个人', '个人'],
          ['项目', '项目'],
          ['内置', '内置'],
          ['历史收藏', '历史收藏'],
        ],
        favoritesOnly ? '收藏' : '',
      )}
      <div data-category></div></div>
      <div class="rs-cards"></div>`
  function categories() {
    const area = root.querySelector('[data-category]')
    const prev = area.firstChild ? val(root, 'category') : ''
    area.innerHTML = select(
      'category',
      '选择分类',
      [['', '全部分类'], ...[...new Set(items.map((x) => x.category))].map((x) => [x, x])],
      prev,
    )
  }
  categories()
  const grid = root.querySelector('.rs-cards')
  async function refresh() {
    items = await catalogItems(ctx)
    categories()
    draw()
  }
  function draw() {
    const search = val(root, 'search').toLowerCase(),
      scope = val(root, 'scope'),
      category = val(root, 'category')
    const visible = items.filter(
      (x) =>
        (!scope || (scope === '收藏' ? stars.has(x.id) : x.scope === scope)) &&
        (!category || category === x.category) &&
        (x.name + ' ' + x.category).toLowerCase().includes(search),
    )
    grid.innerHTML =
      visible
        .map(
          (item, i) => `<section class="rs-card" data-i="${i}">
      ${item.error ? `<p class="rs-warning">${esc(item.error)}</p>` : preview(item.part, item.name)}
      <div class="rs-between"><div><h3>${esc(item.name)}</h3><p class="rs-note">${esc(item.scope)} · ${esc(item.category)}</p></div>
      <button data-res="star" aria-label="${stars.has(item.id) ? '取消收藏' : '收藏'}" class="rs-star ${stars.has(item.id) ? 'on' : ''}">${stars.has(item.id) ? '★' : '☆'}</button></div>
      <div class="rs-row">${item.error ? '' : button('use', '使用', 'plus', true) + button('more', '管理', 'more')}
      ${item.error ? button('remove', '移除记录', 'delete') : ''}</div>
    </section>`,
        )
        .join('') || '<p class="rs-note">没有匹配的资源。清空筛选或从图稿制作新资源。</p>'
    grid.querySelectorAll('[data-i]').forEach((card) => {
      const item = visible[+card.dataset.i]
      action(card, 'star', ctx, async () => {
        if (stars.has(item.id)) stars.delete(item.id)
        else stars.add(item.id)
        await ctx.storage.set(favKey, [...stars])
        draw()
      })
      action(card, 'use', ctx, () => useResource(ctx, item))
      async function remove(d) {
        if (!(await ctx.confirm('移除「' + item.name + '」？已插入的副本保持不变。'))) return
        await modify(ctx, item, null)
        d?.close()
        await refresh()
      }
      action(card, 'remove', ctx, () => remove())
      action(card, 'more', ctx, () => {
        const editable = ['项目', '个人'].includes(item.scope)
        const d = dialog(
          ctx,
          '管理资源',
          `${preview(item.part)}${contents(item.part)}
          ${editable ? `<div class="rs-row">${field('name', '名称', item.name, 'text', 'maxlength=120')}${field('category', '分类', item.category, 'text', 'maxlength=64')}</div>` : ''}
          <div class="rs-row">${button('copy', '另存副本', 'copy')}${button('export', '打包', 'download')}${button('deps', '使用记录', 'tree')}${editable ? button('remove', '删除', 'delete') : ''}</div>`,
          editable ? '保存信息' : '',
          async (d) => {
            const name = val(d, 'name')
            if (!name) throw Error('请输入资源名')
            await modify(ctx, item, { name, category: val(d, 'category') || '未分类' })
            await refresh()
          },
        )
        action(d, 'deps', ctx, () => dependencies(ctx, item))
        action(d, 'copy', ctx, () => {
          d.close()
          saveDialog(ctx, { ids: [], doc: { ...item.part, name: item.name } }, refresh)
        })
        action(d, 'export', ctx, () => exportResource(ctx, item))
        action(d, 'remove', ctx, () => remove(d))
      })
    })
  }
  root.oninput = draw
  root.onchange = draw
  action(root, 'import', ctx, () =>
    chooseFile(ctx, '.sfig,.zip', (file) => importResource(ctx, file, refresh)),
  )
  action(root, 'add', ctx, () => {
    const list = figures(ctx)
    if (!list.length) throw Error('请先向项目添加图稿，或使用「导入资源」')
    dialog(ctx, '从项目图稿制作', select('source', '图稿', list, ctx.current()?.id), '下一步', async (d) => {
      const doc = await ctx.read(val(d, 'source'))
      saveDialog(ctx, { doc, ids: [] }, refresh)
    })
  })
  draw()
}
