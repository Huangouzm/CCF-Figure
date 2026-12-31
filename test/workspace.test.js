import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { virtual, uid, manifest } from '../src/workfiles.js'
import { Project, matchFiles, projectFrom, emptyProject, available } from '../src/project.js'
import { bundled, collection, labels, packageLibrary, importLibrary } from '../src/collections.js'
import { layout, parse, patch, serialize } from '../src/engine/index.js'
import { unzip, zip } from '../src/archive.js'
import { zipSync } from 'fflate'
const doc = JSON.parse(readFileSync('examples/branches.sfig', 'utf8'))
const setup = async (confirm = () => true) => {
  const fs = virtual('Fusion')
  await fs.write('A.sfig', JSON.stringify(doc))
  return new Project(fs, confirm).load()
}
test('browsing is read-only and first cancellation retains an unmanaged folder', async () => {
  let n = 0
  const p = await setup(() => ++n > 1)
  const before = await p.folder.scan()
  await p.read(p.rows()[0].id)
  assert.deepEqual(await p.folder.scan(), before)
  await assert.rejects(
    p.change((x) => {
      x.name = 'moved'
    }),
    /取消/,
  )
  assert.deepEqual(await p.folder.scan(), before)
  await p.change((x) => {
    x.name = 'new'
  })
  await p.change((x) => {
    x.name = 'last'
  })
  assert.equal(n, 2)
  assert.equal(projectFrom((await p.folder.read(manifest)).text).name, 'last')
})
test('external rename keeps identity and external copy starts with new id', async () => {
  const p = await setup(),
    f = p.rows()[0]
  await p.change((p) => {
    p.paper = { items: [{ id: f.id, label: 'fig:framework' }] }
  })
  await p.folder.move(f.path, 'sub/B.sfig', f.stamp)
  await p.folder.write('A.sfig', JSON.stringify(doc))
  await p.load()
  assert.equal(p.row(f.id).path, 'sub/B.sfig')
  assert.equal(p.record.paper.items[0].id, f.id)
  assert.notEqual(p.rows().find((x) => x.path === 'A.sfig').id, f.id)
})
test('uncertain replacement remains disconnected until approved, keeping previous records', async () => {
  for (const keep of [false, true]) {
    const p = await setup(),
      f = p.rows()[0]
    await p.change((p) => {
      p.figures[0].tags = ['旧稿']
    })
    await p.folder.move(f.path, '.ccf/trash/a.sfig', f.stamp)
    await p.folder.write('A.sfig', JSON.stringify({ ...doc, name: 'New' }))
    await p.load()
    assert.equal(p.rows().length, 0)
    assert.equal(p.issues.length, 1)
    await assert.rejects(p.write(f.id, doc, f.stamp))
    await p.resolve(f.id, 'A.sfig', keep)
    assert.equal(p.rows()[0].id === f.id, keep)
    assert.equal((await p.read(p.rows()[0].id)).name, 'New')
    assert.deepEqual(p.row(f.id).tags, ['旧稿'])
  }
})
test('external overwrite and stale project writer are rejected', async () => {
  const p = await setup(),
    f = p.rows()[0]
  await p.save()
  const b = await new Project(p.folder, () => true).load()
  await p.change((x) => (x.name = 'A'))
  await assert.rejects(b.change((x) => (x.name = 'B')))
  assert.equal(JSON.parse((await b.folder.read(manifest)).text).name, 'A')
  await b.folder.write(f.path, 'external', f.stamp)
  await assert.rejects(p.write(f.id, doc, f.stamp))
  assert.equal((await p.folder.read(f.path)).text, 'external')
})
test('trash and restore preserve original identity, independent file and colliding name', async () => {
  const p = await setup(),
    f = p.rows()[0]
  await p.move(f.id, '.ccf/trash/' + uid() + '.sfig', 'trash')
  await p.load()
  assert.equal(p.rows().length, 0)
  await p.create(doc, 'A')
  await p.move(f.id, available('A.sfig', p.files.keys()), 'restore')
  assert.equal(p.row(f.id).path, 'A 2.sfig')
  await p.load()
  assert.equal(p.rows().length, 2)
  assert.deepEqual(await p.read(f.id), doc)
})
test('untrusted project manifests and library archives are validated before writing', async () => {
  const p = emptyProject('bad')
  assert.throws(() => projectFrom('{"version":4}'))
  p.figures = [{ id: 'item', path: '../A.sfig', title: 'a' }]
  assert.throws(() => projectFrom(JSON.stringify(p)))
  await assert.rejects(zip({ 'folder/../../A.sfig': 'x' }))
  await assert.rejects(unzip(new Blob([zipSync({ '../A.sfig': new Uint8Array() })])))
  const collision = await zip({ 'a.sfig': 'a', 'A.sfig': 'b' })
  await assert.rejects(unzip(collision))
  const lib = collection('Libraries', [{ title: 'Method', doc }])
  lib.private = 'private'
  lib.resources = { references: ['/private/secret'] }
  const blob = await packageLibrary(lib),
    files = await unzip(blob)
  assert.deepEqual(Object.keys(files).sort(), ['figures/0.sfig', 'library.json', 'previews/0.svg'])
  assert(!new TextDecoder().decode(files['library.json']).includes('private'))
  assert.deepEqual((await importLibrary(blob)).items[0].doc, doc)
})

test('the bundled Transformer figures stay editable and independent of a same-name personal library', async () => {
  const samples = Object.keys(labels).map((key) => ({
    key,
    doc: parse(readFileSync('examples/' + key + '.sfig', 'utf8')),
  }))
  const pack = bundled(samples).find((p) => p.id === 'transformer-2017')
  assert.deepEqual(
    pack.items.map((x) => x.key),
    ['transformer', 'transformer-attention'],
  )
  const before = structuredClone(pack)
  const copy = await importLibrary(await packageLibrary(pack))
  assert.equal(copy.name, pack.name)
  assert.notEqual(copy.id, pack.id)
  copy.tags.push('personal')
  for (const [i, item] of copy.items.entries()) {
    assert.deepEqual(item.doc, pack.items[i].doc)
    assert.equal(item.source, item.doc.meta.source)
    assert.match(item.source, /Vaswani.*Attention Is All You Need/)
    assert.ok(item.source.includes('Figure ' + (i + 1)))
    const expected = structuredClone(item.doc)
    const id = i === 0 ? 'input_embedding' : 'scale'
    layout(expected).get(id).node.text = 'Edited'
    item.doc = parse(serialize(patch(item.doc, id, { text: 'Edited' })))
    assert.deepEqual(item.doc, expected)
    const nodes = layout(item.doc)
    const arrows = [...nodes.values()].filter(({ node }) => node.type === 'arrow')
    assert.equal(arrows.length, i === 0 ? 30 : 31)
    for (const { node } of arrows) assert.ok(nodes.has(node.from) && nodes.has(node.to), node.id)
  }
  assert.deepEqual(pack, before)
})

test('verified copies on a new volume match even with different filesystem IDs', async () => {
  const p = await setup(),
    f = p.rows()[0]
  await p.change((project) => {
    project.figures[0].favorite = true
  })
  const dst = virtual('new volume')
  for (const entry of await p.folder.scan())
    await dst.write(entry.path, (await p.folder.read(entry.path)).text)
  const restored = await new Project(dst, () => true).load()
  assert.equal(restored.rows()[0].id, f.id)
  assert.equal(restored.rows()[0].favorite, true)
  assert.equal(restored.issues.length, 0)
})
test('a stale manifest blocks direct changes before any original is touched', async () => {
  const p = await setup(),
    f = p.rows()[0]
  await p.save()
  const old = (await p.folder.read(f.path)).text
  await p.folder.write(manifest, JSON.stringify({ ...p.record, name: 'external' }), p.stamp)
  await assert.rejects(p.write(f.id, { ...doc, name: 'edit' }, f.stamp), /清单/)
  await assert.rejects(p.move(f.id, 'B.sfig'), /清单/)
  assert.equal((await p.folder.read(f.path)).text, old)
})
test('private metadata does not leave a project with the template', async () => {
  const src = {
    ...doc,
    meta: { private: true, demo: true, history: ['sensitive'], source: '/Users/private/experiments' },
  }
  const result = await importLibrary(
    await packageLibrary(collection('test', [{ title: 'Experiment', doc: src }])),
  )
  assert.deepEqual(result.items[0].doc.meta, { demo: true })
  assert.equal(src.meta.private, true)
})
