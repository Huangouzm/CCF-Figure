import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { unzip } from '../src/archive.js'
import {
  appendFigure,
  options,
  ordered,
  paperFrom,
  moveFigure,
  validateNames,
  latex,
  loadBaseline,
  picture,
  inspect,
  ledger,
} from '../src/paper-model.js'
import { planRun, runBatch, snapshot, texPath } from '../src/paper-run.js'

const sample = (name) => JSON.parse(readFileSync('examples/' + name + '.sfig', 'utf8'))
function setup() {
  const files = new Map(),
    project = paperFrom(),
    docs = {
      framework: sample('fusion'),
      mechanism: sample('attention'),
      network: sample('network'),
      ablation: sample('ablation'),
      forecast: sample('forecast'),
      motivation: sample('motivation'),
    }
  const figs = Object.entries(docs).map(([id, d]) => ({ id, path: id + '.sfig', title: d.name }))
  figs.slice(0, 5).forEach((f) => appendFigure(project.items, f))
  const ctx = { figures: () => figs, read: async (id) => docs[id] }
  let serial = 0
  const env = {
    target: 'A',
    dir: {
      scan: async () => [...files.values()],
      write: async (path, blob, stamp) => {
        assert.equal(files.get(path)?.stamp ?? null, stamp)
        const f = { path, stamp: 's' + serial++, blob }
        files.set(path, f)
        return f
      },
    },
  }
  const render = async (job) => new Blob([job.pic?.svg ?? job.tex])
  const take = () => snapshot(ctx, project, env)
  const changes = async () => planRun(await take(), 'pending').jobs.map((j) => j.path)
  async function update(mode = 'pending') {
    const s = await take()
    return runBatch(s, planRun(s, mode), project, { render })
  }
  return { files, project, docs, figs, env, take, ctx, changes, update, render }
}
test('metadata, ordering, exceptions and stable paths are independent', () => {
  const { project, figs } = setup(),
    items = project.items
  appendFigure(items, { ...figs[0], id: 'copy' })
  assert.equal(items[5].stem, 'framework-2')
  const item = items[0]
  item.columns = 'double'
  item.caption = 'Q_1 & 10% $x$ #7 {a} \\begin\n^~'
  item.section = 'appendix'
  item.title = 'changed title'
  const tex = latex(items, project.settings)
  assert.equal(ordered(items).at(-1), item)
  assert.match(tex, /\\begin\{figure\*\}/)
  assert.match(tex, /figures\/framework.pdf/)
  assert.match(tex, /\\label\{fig:framework\}/)
  assert.ok(
    tex.includes(
      'Q\\_1 \\& 10\\% \\$x\\$ \\#7 \\{a\\} \\textbackslash{}begin \\textasciicircum{}\\textasciitilde{}',
    ),
  )
  assert.equal(tex.includes('changed title'), false)
  assert.equal(tex.includes('Fig. 1'), false)
  for (const bad of ['../../escape', 'file.pdf', '\\input', '/abs', '漢字', '']) {
    item.stem = bad
    assert.throws(() => validateNames(items, project.settings))
  }
  item.stem = 'FORECAST'
  assert.throws(() => validateNames(items, project.settings), /重名/)
  item.stem = 'test'
  item.label = items[1].label
  assert.throws(() => latex(items, project.settings), /重复/)
  assert.throws(() => paperFrom({ ...project, version: 3 }), /版本/)
  assert.throws(() => paperFrom({ ...project, items: [item, item] }), /重复/)
})
test('five figures → six, caption only, one picture, changed style, external replacement and missing file', async () => {
  const { project, figs, files, docs, env, changes, update } = setup()
  assert.equal((await update('all')).results.length, 6)
  const framework = files.get('figures/framework.pdf')
  assert.deepEqual(await changes(), [])
  appendFigure(project.items, figs.at(-1))
  project.items = moveFigure(project.items, 5, 0)
  assert.deepEqual(await changes(), ['figures/motivation.pdf', texPath])
  await update()
  assert.equal(framework, files.get('figures/framework.pdf'))
  project.items[1].caption = 'New caption'
  assert.deepEqual(await changes(), [texPath])
  await update()
  figs[0].path = 'elsewhere/renamed.sfig'
  docs.framework.name = 'Independent name'
  docs.framework.styles.unused = { color: '#ff0000' }
  assert.deepEqual(await changes(), [])
  docs.framework.styles.peach.fill = '#ccaaff'
  assert.deepEqual(await changes(), ['figures/framework.pdf'])
  await update()
  assert.equal(project.items[1].label, 'fig:framework')
  assert.notEqual(framework, files.get('figures/framework.pdf'))
  files.delete('figures/mechanism.pdf')
  files.get('figures/network.pdf').stamp = 'external'
  assert.deepEqual(await changes(), ['figures/mechanism.pdf', 'figures/network.pdf'])
  await update()
  assert.deepEqual(await changes(), [])
  env.target = 'B'
  assert.equal((await changes()).length, 7)
  env.target = 'A'
  assert.deepEqual(await changes(), [])
  project.items[2].format = 'png'
  assert.deepEqual(await changes(), ['figures/mechanism.png', texPath])
  await update()
  project.items[2].dpi = 600
  assert.deepEqual(await changes(), ['figures/mechanism.png'])
  project.items[2].format = 'pdf'
  assert.deepEqual(await changes(), [texPath])
  await update()
  assert.deepEqual(await changes(), [])
})
test('failed writes leave old outputs intact, cancelled jobs retain stale states, retry only failed items', async () => {
  const { project, files, take, update, env, render, changes } = setup()
  await update('all')
  project.items[0].columns = 'double'
  project.items[2].columns = 'double'
  const first = 'figures/framework.pdf'
  const original = files.get(first)
  const write = env.dir.write
  env.dir.write = async (...args) => {
    if (args[0] === first) throw Error('只读')
    return write(...args)
  }
  const report = await update()
  assert.equal(report.results.find((r) => r.path === first).message, '只读')
  assert.equal(files.get(first), original)
  assert.deepEqual(await changes(), [first, texPath])
  env.dir.write = write
  const snap = await take()
  const retry = planRun(snap, 'pending', undefined, undefined, new Set([first, texPath]))
  assert.equal(retry.jobs.length, 2)
  await runBatch(snap, retry, project, { render, cancelled: () => true })
  assert.deepEqual(await changes(), [first, texPath])
  await runBatch(snap, retry, project, { render })
  assert.deepEqual(await changes(), [])
})
test('failed or incomplete archives cannot be accepted as increment bases', async () => {
  const { ctx, project } = setup()
  project.settings.format = 'svg'
  const snap = await snapshot(ctx, project)
  assert.throws(() => planRun(snap, 'pending'), /完整/)
  const full = await runBatch(snap, planRun(snap, 'all'), project)
  const files = await unzip(full.archive)
  const baseline = await loadBaseline(files)
  assert.deepEqual(Object.keys(files).sort(), [...snap.rows.map((r) => r.path), texPath, ledger].sort())
  assert.equal(new TextDecoder().decode(files['figures/framework.svg']).includes('<text '), true)
  assert.equal(new TextDecoder().decode(files[ledger]).includes('.sfig'), false)
  assert.equal(
    (
      await runBatch(snap, planRun(snap, 'all'), project, {
        render: async () => {
          throw Error('fail')
        },
      })
    ).archive,
    undefined,
  )
  project.items[0].caption += ' + edit'
  const changed = await snapshot(ctx, project, { base: baseline })
  const plan = planRun(changed, 'pending')
  assert.deepEqual(
    plan.jobs.map((j) => j.path),
    [texPath],
  )
  const delta = await runBatch(changed, plan, project)
  const partial = await unzip(delta.archive)
  assert.deepEqual(Object.keys(partial).sort(), [ledger, texPath])
  await assert.rejects(() => loadBaseline(partial), /缺失/)
  await loadBaseline({ ...files, ...partial })
  files[texPath][0] = 55
  await assert.rejects(() => loadBaseline(files), /修改/)
})
test('numbered text, scoped selection, approximate print checks and missing dependencies', async () => {
  const { ctx, project, docs, figs } = setup()
  const doc = docs.framework
  doc.elements.push({ type: 'text', id: 'marker', text: 'Fig. {{figure}}', x: 0, y: 0 })
  const pic = await picture(doc, 1, options())
  const pic2 = await picture(doc, 2, options())
  assert.notEqual(pic.digest, pic2.digest)
  assert.match(pic.svg, />Fig\. 1</)
  assert.equal(doc.elements.at(-1).text, 'Fig. {{figure}}')
  const measure = { available: () => false, width: () => 9999 }
  const { issues } = await inspect(pic, measure)
  assert.ok(issues.some((x) => x.kind === '示意数据'))
  assert.ok(issues.some((x) => x.kind === '溢出' && x.id === 'marker'))
  assert.ok(issues.some((x) => x.kind === '小字'))
  assert.ok(issues.some((x) => x.kind === '字体'))
  pic.opt.minLine = pic.opt.minFont = 0
  assert.equal(
    (await inspect(pic, measure)).issues.some((i) => ['小字', '细线'].includes(i.kind)),
    false,
  )
  figs.shift()
  const snap = await snapshot(ctx, project, { check: true, measure })
  assert.equal(snap.rows[0].issues[0].level, 'error')
  const selected = planRun(snap, 'selected', new Set(['network']))
  assert.deepEqual(
    selected.jobs.map((e) => e.path),
    ['figures/network.pdf'],
  )
})
test('ZIP retries reuse successful files from the current batch only', async () => {
  const { ctx, project } = setup()
  project.settings.format = 'svg'
  const snap = await snapshot(ctx, project)
  const failed = 'figures/network.svg'
  const first = await runBatch(snap, planRun(snap, 'all'), project, {
    render: async (entry) => {
      if (entry.path === failed) throw Error('failure')
      return new Blob([entry.pic.svg])
    },
  })
  const retry = planRun(snap, 'all', undefined, undefined, null, first.generated)
  assert.deepEqual(
    retry.jobs.map((j) => j.path),
    [failed, texPath],
  )
  const second = await runBatch(snap, retry, project)
  const base = await loadBaseline(await unzip(second.archive))
  assert.equal(base.size, 6)
})
