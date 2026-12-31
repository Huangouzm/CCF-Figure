import test from 'node:test'
import assert from 'node:assert/strict'
import {
  chmodSync,
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  readdirSync,
  statSync,
} from 'node:fs'
import { resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { parse, layout, patch, render } from '../src/engine/index.js'
import { component } from '../src/science.js'
import { Project } from '../src/project.js'
import { virtual } from '../src/workfiles.js'
import {
  initialTheme,
  checkTheme,
  bindRole,
  planTheme,
  extractTheme,
  themedCopy,
  setTheme,
  previewBatch,
  commitBatch,
  undoBatch,
  getTheme,
  saveSnapshot,
  cloneVersions,
  setVersions,
  readSnapshot,
  restoreVersion,
  prune,
  insertPart,
  partFrom,
  templateCopy,
  paletteOf,
  inventory,
} from '../src/resource-core.js'

const fusion = parse(readFileSync('examples/fusion.sfig', 'utf8'))
const base = {
  version: '1.0',
  canvas: { width: 560, height: 310 },
  elements: [
    { type: 'block', id: 'a', text: 'Query', style: { fill: '#3268d5', radius: 7 } },
    { type: 'block', id: 'b', text: 'Candidate', x: 250, style: { fill: '#3268d5' } },
    { type: 'arrow', id: 'edge', from: 'a', to: 'b', fromAnchor: 'right', toAnchor: 'left' },
    { type: 'text', id: 'title', text: 'Attention', x: 80, y: 95 },
  ],
}
const bound = bindRole(base, ['a'], 'fill', 'Query', '#3268d5')
const theme = initialTheme()
theme.roles.Query = '#44aaff'

function context(p) {
  return {
    get project() {
      return p.record
    },
    figures: () => p.rows(),
    read: (id) => p.read(id, true),
    save: () => p.save(),
    write: (...args) => p.write(...args),
    file: {
      write: async (path, text) => {
        await p.enable()
        await p.folder.write(path, text, null)
      },
      read: async (path) => (await p.folder.read(path)).text,
      remove: async (path) =>
        p.folder.move(path, '.ccf/trash/' + path.split('/').at(-1), (await p.folder.read(path)).stamp),
    },
    toast: () => {},
  }
}
async function fixture() {
  const folder = virtual('Fusion')
  const p = await new Project(folder, async () => true).load()
  await p.enable()
  const ids = []
  for (const [i, doc] of [bound, bound, base].entries()) ids.push(await p.create(doc, 'figure' + i))
  const reopen = async () => context(await new Project(folder, async () => true).load())
  return { p, ids, folder, reopen, ctx: context(p) }
}

test('只更新显式绑定的角色，锁定、隐藏、渐变、热力图和局部覆盖保持不变', () => {
  const changed = planTheme(bound, theme)
  assert.deepEqual(changed.changed, ['a'])
  assert.equal(changed.doc.elements[0].style.fill, theme.roles.Query)
  assert.equal(changed.doc.elements[1].style.fill, '#3268d5')
  assert.deepEqual(planTheme(changed.doc, theme).changed, [])
  assert.equal(render(changed.doc), render(parse(JSON.stringify(changed.doc))))
  const cases = [
    { locked: true },
    { hidden: true },
    { style: { fill: '#dd1111' } },
    { style: { gradient: { from: '#000', to: '#fff' } } },
  ]
  for (const fields of cases) assert.deepEqual(planTheme(patch(bound, 'a', fields), theme).changed, [])
  const heat = component('heatmap')
  heat.children.push(bound.elements[0])
  const doc = { ...base, elements: [heat] }
  assert.deepEqual(planTheme(doc, theme, 'replace').doc, doc)
  assert.throws(() => bindRole(doc, ['heatmap'], 'stroke', 'Key', '#55aa11'), /选区/)
  const detached = bindRole(bound, ['a'], 'fill', '')
  assert.deepEqual(planTheme(detached, theme).changed, [])
  assert.equal(detached.elements[0].style.fill, '#3268d5')
  assert.equal(bound.elements[0].meta.ccfRole.fill.name, 'Query')
})

test('项目样式区分标题、正文、箭头和两套栏宽。项目外独立保留画面', () => {
  const project = {}
  const next = extractTheme(bound)
  next.active = 'double'
  next.double.head = false
  next.double.radius = 14
  next.double.titleSize = 30
  next.double.fontSize = 19
  setTheme(project, next)
  assert.equal(getTheme(project).double.titleSize, 30)
  const result = themedCopy(bound, project),
    map = layout(result)
  assert.equal(map.get('title').style.fontSize, 30)
  assert.equal(map.get('a').style.fontSize, 19)
  assert.equal(map.get('a').style.radius, 7)
  assert.equal(map.get('b').style.radius, 14)
  assert.equal(map.get('edge').node.head, false)
  assert.equal(layout(planTheme(bound, next, 'replace').doc).get('a').style.radius, 14)
  assert.equal(extractTheme(result).single.titleSize, 30)
  assert.equal(themedCopy({ ...base, elements: [] }, project).theme.fontSize, 19)
  assert.throws(() => checkTheme({ ...next, roles: { constructor: '#aa2244' } }), /角色/)
  assert.throws(() => checkTheme({ ...next, active: 'other' }), /栏宽/)
})

test('预览两张受影响图，重开后仍能整批撤回，未绑定文件的时间戳不变', async () => {
  const { ctx, ids, reopen } = await fixture()
  const before = ctx.figures().map((f) => f.stamp)
  const rows = await previewBatch(ctx, theme)
  assert.deepEqual(
    rows.map((x) => x.id),
    ids.slice(0, 2),
  )
  await commitBatch(ctx, theme, rows)
  const reopened = await reopen()
  assert.equal(reopened.figures()[2].stamp, before[2])
  for (const id of ids.slice(0, 2))
    assert.equal((await reopened.read(id)).elements[0].style.fill, theme.roles.Query)
  assert.equal(await undoBatch(reopened), 2)
  const again = await reopen()
  assert.equal(again.project.resources.batch, null)
  for (const id of ids.slice(0, 2)) assert.deepEqual(await again.read(id), bound)
  assert.equal(again.figures()[2].stamp, before[2])
})

test('未保存和只读冲突整批暂停，作者排除后只写入所选图', async () => {
  const { ctx, ids, reopen } = await fixture()
  const figures = ctx.figures
  ctx.figures = () => figures().map((f, i) => ({ ...f, dirty: i === 0, readonly: i === 1 }))
  const rows = await previewBatch(ctx, theme)
  assert.deepEqual(
    rows.map((x) => x.error),
    ['有未保存的修改', '只读'],
  )
  await assert.rejects(commitBatch(ctx, theme, rows), /整批暂停/)
  assert.equal(ctx.project.resources, undefined)
  ctx.figures = () => figures().map((f, i) => ({ ...f, readonly: i === 1 }))
  const [first] = await previewBatch(ctx, theme)
  const stamp = ctx.figures()[1].stamp
  await commitBatch(ctx, theme, [first])
  assert.deepEqual(await ctx.read(ids[1]), bound)
  const next = await reopen()
  assert.equal(await undoBatch(next), 1)
  assert.equal(next.figures()[1].stamp, stamp)
})

test('预览过期不写文件，第二个文件失败时恢复已完成的第一个', async () => {
  const { ctx, ids, reopen } = await fixture()
  const stale = await previewBatch(ctx, theme)
  await ctx.write(ids[0], bound, stale[0].stamp)
  await assert.rejects(commitBatch(ctx, theme, stale), /预览后变化/)
  const write = ctx.write
  ctx.write = (id, ...args) => {
    if (id === ids[1]) throw Error('磁盘空间不足')
    return write(id, ...args)
  }
  await assert.rejects(commitBatch(ctx, theme, await previewBatch(ctx, theme)), /已回退/)
  const again = await reopen()
  assert.equal(again.project.resources.batch, null)
  for (const id of ids.slice(0, 2)) assert.deepEqual(await again.read(id), bound)
})

test('中断后恢复事务，任何后续手动修改会阻止整批回退', async () => {
  const { ctx, ids, reopen } = await fixture()
  const write = ctx.write
  let calls = 0
  ctx.write = (...args) => {
    if (++calls > 1) throw Error('磁盘不可写')
    return write(...args)
  }
  await assert.rejects(commitBatch(ctx, theme, await previewBatch(ctx, theme)), /中断/)
  const next = await reopen()
  assert(next.project.resources.batch.pending)
  assert.equal(await undoBatch(next), 1)
  await commitBatch(next, theme, await previewBatch(next, theme))
  const untouched = next.figures()[0].stamp
  const manual = patch(await next.read(ids[1]), 'a', { text: '人工修正' })
  await next.write(ids[1], manual, next.figures()[1].stamp)
  await assert.rejects(undoBatch(next), /批次后已修改/)
  assert.deepEqual(await next.read(ids[1]), manual)
  assert.equal(next.figures()[0].stamp, untouched)
})

test('命名历史、自动历史保留规则、副本隔离、恢复前保护、完整迁移及路径检查', async () => {
  const { ctx, ids, reopen } = await fixture()
  const [a, b] = ids
  let mid
  for (const name of ['初版', '调整编码器', '投稿版']) {
    const doc = { ...bound, name }
    const entry = await saveSnapshot(ctx, a, doc, name)
    if (name === '调整编码器') mid = entry
  }
  for (let i = 0; i < 3; i++) await saveSnapshot(ctx, a, base, '自动 ' + i, true)
  await setVersions(ctx, ctx.project.resources.versions, 1)
  const history = ctx.project.resources.versions
  assert.deepEqual(
    history.map((x) => x.name),
    ['自动 2', '投稿版', '调整编码器', '初版'],
  )
  cloneVersions(ctx.project, a, b)
  const cloned = ctx.project.resources.versions.filter((x) => x.figureId === b)
  assert.equal(cloned.length, 4)
  assert.notEqual(cloned[0].id, history[0].id)
  await setVersions(ctx, history)
  await prune(ctx, cloned)
  const next = await reopen()
  assert.equal((await readSnapshot(next, mid)).name, '调整编码器')
  await restoreVersion(next, mid)
  const final = await reopen()
  assert.equal((await final.read(a)).name, '调整编码器')
  assert.deepEqual(await readSnapshot(final, final.project.resources.versions[0]), bound)
  assert.equal((await readSnapshot(final, history[1])).name, '投稿版')
  await assert.rejects(readSnapshot(ctx, { snapshot: '../unrelated' }), /路径/)
})

test('从 Fusion 提取带锚点选区，在另一图中独立插入后编辑', () => {
  const original = JSON.stringify(fusion)
  const map = layout(fusion),
    edge = map.get('encode_text').node
  const part = partFrom(fusion, [edge.from, edge.to])
  const inserted = insertPart(base, part, 'resource-id')
  const copy = layout(inserted.doc),
    newEdge = copy.get(edge.id + '_copy').node
  assert.equal(newEdge.from, edge.from + '_copy')
  assert.equal(newEdge.to, edge.to + '_copy')
  assert.equal(newEdge.fromAnchor, edge.fromAnchor)
  assert.equal(newEdge.toAnchor, edge.toAnchor)
  assert.equal(copy.get(newEdge.from).node.meta.ccfResource, 'resource-id')
  const edited = patch(inserted.doc, newEdge.from, { x: 50 })
  assert.notEqual(copy.get(newEdge.from).node.x, layout(edited).get(newEdge.from).node.x)
  assert.equal(JSON.stringify(fusion), original)
})

test('模板替换结构化数据后清除输入值，保留可编辑示意图，色板跳过透明背景', () => {
  const doc = {
    ...base,
    elements: [
      component('line', { data: 'Time,Secret\n1,12.78\n2,20.56', title: 'Experiment', demo: false }),
      base.elements[3],
    ],
  }
  const next = templateCopy(doc, 'Example', true, true)
  assert.doesNotMatch(JSON.stringify(next), /Secret|12\.78|20\.56|Experiment/)
  assert.equal(next.elements[0].meta.component.params.demo, true)
  assert.equal(next.elements[1].text, 'Example')
  assert.match(inventory(next).charts[0], /示意/)
  assert.equal(doc.elements[0].meta.component.params.demo, false)
  assert.deepEqual(paletteOf([0, 0, 0, 0, 222, 50, 38, 255, 220, 50, 38, 255, 1, 44, 0, 255]), [
    '#dd3226',
    '#012c00',
  ])
})

test('可再次更新由主题设置的字号，后续手动覆盖不受影响', () => {
  const t = initialTheme()
  t.single.fontSize = 21
  t.single.head = false
  const first = planTheme(base, t, 'styles').doc
  const local = patch(first, 'b', { style: { fontSize: 30 } })
  t.single.fontSize = 18
  t.single.head = true
  const next = layout(planTheme(local, t, 'styles').doc)
  assert.equal(next.get('a').style.fontSize, 18)
  assert.equal(next.get('b').style.fontSize, 30)
  assert.equal(next.get('edge').node.head, true)
})

function disk(root) {
  function info(path) {
    const stat = statSync(resolve(root, path))
    return {
      path,
      id: stat.dev + '-' + stat.ino,
      stamp: stat.mtimeMs + '-' + stat.size,
      dir: stat.isDirectory(),
      writable: !!(stat.mode & 0o222),
    }
  }
  return {
    name: 'Fusion',
    scan: async () => readdirSync(root, { recursive: true }).map(info),
    read: async (path) => ({ ...info(path), text: readFileSync(resolve(root, path), 'utf8') }),
    write: async (path, text) => {
      const full = resolve(root, path)
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, text)
      return info(path)
    },
  }
}

test('移动独立测试目录并重开项目，确认资源依赖、版本和 .slib 隐私隔离', async () => {
  const { collection, packageLibrary, importLibrary } = await import('../src/collections.js')
  const { unzip } = await import('../src/archive.js')
  const temp = mkdtempSync(resolve(tmpdir(), 'ccf-asset-move-'))
  const original = resolve(temp, 'Fusion'),
    moved = resolve(temp, 'Fusion-moved')
  mkdirSync(original)
  const p = await new Project(disk(original), async () => true).load()
  await p.enable()
  const id = await p.create(bound, 'Fusion')
  const ctx = context(p)
  const saved = await saveSnapshot(ctx, id, { ...bound, name: 'private-draft' }, '临时草稿')
  const { writeAsset, updateResources, readAsset } = await import('../src/resource-core.js')
  const asset = await writeAsset(ctx, partFrom(bound, ['a', 'b']))
  const ref = await writeAsset(
    ctx,
    'data:image/png;base64,' + readFileSync('references/fusion.png').toString('base64'),
  )
  await updateResources(ctx, {
    theme,
    library: [{ id: 'module', name: 'Token', ...asset }],
    references: [{ id: 'ref', name: 'private-reference', ...ref }],
  })
  renameSync(original, moved)
  const reopened = context(await new Project(disk(moved), async () => true).load())
  assert.equal(reopened.project.id, p.record.id)
  assert.deepEqual(getTheme(reopened.project), theme)
  assert.equal((await readSnapshot(reopened, saved)).name, 'private-draft')
  assert.equal((await readSnapshot(reopened, reopened.project.resources.library[0])).elements.length, 3)
  assert.match(await readAsset(reopened, reopened.project.resources.references[0]), /iVBORw0KGgo/)
  const pack = await packageLibrary(collection('Fusion', [{ title: 'Query', doc: await reopened.read(id) }]))
  const files = await unzip(pack)
  assert.deepEqual(Object.keys(files).sort(), ['figures/0.sfig', 'library.json', 'previews/0.svg'])
  for (const bytes of Object.values(files))
    assert.doesNotMatch(
      new TextDecoder().decode(bytes),
      /private-draft|private-reference|\.ccf\/|iVBORw0KGgo/,
    )
  const independent = await importLibrary(pack)
  const target = resolve(temp, 'Clean')
  mkdirSync(target)
  const clean = await new Project(disk(target), async () => true).load()
  const fresh = await clean.create(independent.items[0].doc, 'Query')
  const copy = await clean.read(fresh, true)
  assert.deepEqual(copy, bound)
  await clean.write(fresh, patch(copy, 'a', { text: 'Edited' }), clean.rows()[0].stamp)
  assert.equal((await reopened.read(id)).elements[0].text, 'Query')
})

test('Fusion 实际目录改名后保留图注与版本，跳过只读机制图，仅更新框架图再重开撤回', async () => {
  const { picture, imagePath, options, latex, directoryStatus, remember } =
    await import('../src/paper-model.js')
  const root = mkdtempSync(resolve(tmpdir(), 'ccf-paper-move-'))
  cpSync('examples/Fusion-Project', root, { recursive: true })
  const open = async () => new Project(disk(root), async () => true).load()
  const start = await open()
  await start.save()
  const paper = start.record.paper
  const entries = async (project) =>
    Promise.all(
      project.record.paper.items.map(async (item, index) => {
        const opt = options(project.record.paper.settings, item)
        const { digest } = await picture(await project.read(item.id, true), index + 1, opt)
        return { id: item.id, path: imagePath(item, opt), digest }
      }),
    )
  const before = await entries(start)
  const outputs = [],
    files = new Map()
  for (const e of before) {
    remember(outputs, 'test', e, e.id)
    files.set(e.path, { stamp: e.id })
  }
  const status = (e) => directoryStatus(outputs, 'test', e, files)
  mkdirSync(resolve(root, 'methods'))
  renameSync(resolve(root, 'framework.sfig'), resolve(root, 'methods/fusion.sfig'))
  const locked = resolve(root, 'attention.sfig')
  chmodSync(locked, 0o444)
  const untouched = statSync(locked).mtimeMs
  const p = await open()
  assert.deepEqual(p.issues, [])
  assert.equal(p.row('demo-framework').path, 'methods/fusion.sfig')
  assert.deepEqual(await entries(p), before)
  assert.deepEqual(p.record.paper.items, paper.items)
  const tex = latex(p.record.paper.items, p.record.paper.settings)
  assert.match(tex, /fig:framework/)
  assert.match(tex, /figures\/framework\.pdf/)
  const ctx = context(p)
  assert.equal(p.record.resources.versions.filter((v) => v.figureId === 'demo-framework').length, 3)
  for (const v of p.record.resources.versions) await readSnapshot(ctx, v)
  const green = getTheme(p.record)
  green.roles.Query = '#16896c'
  const rows = await previewBatch(ctx, green)
  assert.equal(rows.length, 2)
  assert.equal(rows.find((r) => r.path === 'attention.sfig').error, '只读')
  await assert.rejects(commitBatch(ctx, green, rows), /整批暂停/)
  assert.deepEqual(await entries(p), before)
  await commitBatch(
    ctx,
    green,
    rows.filter((r) => !r.error),
  )
  const updated = await entries(p)
  assert.deepEqual(
    updated.filter((e) => status(e) !== '已同步').map((e) => e.path),
    ['figures/framework.pdf'],
  )
  files.delete('figures/attention.pdf')
  assert.equal(status(updated.find((e) => e.path === 'figures/attention.pdf')), '缺失')
  const reopened = await open()
  await undoBatch(context(reopened))
  assert.deepEqual(await entries(reopened), before)
  assert.equal(statSync(locked).mtimeMs, untouched)
})
