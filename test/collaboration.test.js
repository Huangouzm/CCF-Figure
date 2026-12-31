import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync as read } from 'node:fs'
import Ajv from 'ajv'
import { parse, serialize, layout, patch } from '../src/engine/index.js'
import { patchSchema } from '../src/engine/schema.js'
import { Editor } from '../src/history.js'
import { context, preview } from '../src/ai.js'
import { applyTheme } from '../src/theme.js'
import { shape, snapOffsets } from '../src/drawing.js'
const fusion = parse(read('examples/fusion.sfig', 'utf8'))
const selected = ['text_tokenizer']
const result = read('test/fixtures/label-patch.json', 'utf8')
const changes = (...changes) => JSON.stringify({ version: '1.0', changes })
const edit = (id, set) => ({ id, set })
const valid = new Ajv().compile(patchSchema)

test('standalone AI deliverables track schema, public selection context and fixture patch', () => {
  for (const file of ['guide.md', 'sfig.schema.json', 'patch.schema.json']) {
    const prefix = file === 'guide.md' ? 'ai/' : 'schema/'
    assert.equal(read(prefix + file, 'utf8'), read('ai/ccf-figure/references/' + file, 'utf8'))
  }
  assert.deepEqual(JSON.parse(read('schema/patch.schema.json')), patchSchema)
  assert(read('test/fixtures/selection.txt', 'utf8').endsWith(context(fusion, selected)))
  assert(valid(JSON.parse(result)))
  assert(!valid(JSON.parse(changes(edit('a', { hidden: true })))))
  assert(!valid(JSON.parse(changes(edit('a', {})))))
  const doc = patch(fusion, 'text_encoder_label', { text: 'Manually corrected' })
  const editor = new Editor(doc)
  const review = preview(doc, selected, result)
  assert.deepEqual(review.changes, [
    { id: 'text_tokenizer', key: 'text', before: 'Tokenizer', after: 'Text tokens' },
  ])
  assert.equal(editor.doc, doc)
  editor.commit(review.doc)
  assert.deepEqual(editor.doc, patch(doc, selected[0], { text: 'Text tokens' }))
  assert(editor.step())
  assert.equal(editor.doc, doc)
  assert(editor.step(true))
  assert.deepEqual(editor.doc, review.doc)
})

test('selection copy omits data, hidden children, locked content, assets and neighbouring labels', () => {
  const doc = parse(read('examples/forecast.sfig', 'utf8'))
  const group = layout(doc).get('series_a').node
  group.children.push(
    {
      type: 'image',
      id: 'asset',
      src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB',
      w: 10,
      h: 10,
    },
    { id: 'h', type: 'text', text: 'private-note', hidden: true },
    { id: 's', type: 'text', text: 'locked-note', locked: true },
  )
  const text = context(doc, ['series_a'])
  assert.match(text, /Air temperature/)
  assert.doesNotMatch(text, /private-note|locked-note|component|Relative humidity|iVBOR|params|meta"/)
  assert.throws(() => preview(doc, ['series_a'], changes(edit('series_a', { x: 1 }))), /锁定/)
  assert.throws(() => preview(doc, ['series_a'], changes(edit('h', { text: 'leak' }))), /越界/)
})

test('patch transactions fail closed for illegal, duplicate and out-of-scope writes', () => {
  const original = serialize(fusion)
  const first = edit(selected[0], { x: 20 })
  for (const bad of [
    changes(first, edit('text_encoder_label', { text: 'bad' })),
    changes(first, first),
    '{"version":"1.0","changes":[],"changes":[]}',
    '{"version":"2.0","changes":[]}',
    serialize(fusion),
    ...[
      { type: 'text' },
      { children: [] },
      { src: 'data:' },
      { style: null },
      { style: { stroke: 'url(x)' } },
      { style: { unknown: false } },
      { from: 'other' },
      { x: 1e12 },
      { points: [[2, 1]] },
      { meta: {} },
      {},
    ].map((set) => changes(edit(selected[0], set))),
  ]) {
    assert.throws(() => preview(fusion, selected, bad))
    assert.equal(serialize(fusion), original)
  }
  const doc = preview(fusion, ['encoder'], changes(edit(selected[0], { style: { opacity: 0.5 } }))).doc
  assert.equal(layout(doc).get(selected[0]).style.fill, layout(fusion).get(selected[0]).style.fill)
})

test('AI cannot indirectly move an unselected sibling of an auto-sized rotated group', () => {
  const doc = {
    version: '1.0',
    canvas: { width: 500, height: 500 },
    elements: [
      {
        type: 'group',
        id: 'g',
        rotation: 90,
        children: [
          { type: 'rect', id: 'a' },
          { type: 'rect', id: 'b', x: 130 },
        ],
      },
    ],
  }
  assert.throws(() => preview(doc, ['b'], changes(edit('b', { x: 500 }))), /选区外/)
})

test('global theme defaults, explicit overwrite, validation and snap geometry', () => {
  const opts = { fontSize: 20, color: '#334455', strokeWidth: 2 }
  const doc = patch(fusion, 'text_encoder_label', { style: { fontSize: 36 } })
  assert.equal(layout(applyTheme(doc, opts, false)).get('text_encoder_label').style.fontSize, 36)
  assert.equal(layout(applyTheme(doc, opts, true)).get('text_encoder_label').style.fontSize, 20)
  assert.throws(() => applyTheme(fusion, { fontSize: 0 }, true))
  assert.throws(() => applyTheme(fusion, { script: 'run' }, false))
  const box = shape('rect', 'r', [110, 100], [30, 60])
  const move = snapOffsets(box, 9, 29, { x: [120], y: [90] }, 1)
  assert.deepEqual([move.dx, move.dy], [10, 30])
  assert.equal(move.guides.length, 2)
})
