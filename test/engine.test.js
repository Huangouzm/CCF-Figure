import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import Ajv from 'ajv'
import {
  parseJSON,
  parse,
  validate,
  serialize,
  patch,
  render,
  layout,
  schema,
  transformPoint,
  inverse,
} from '../src/engine/index.js'

const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const minimal = read('schema/examples/minimal.sfig')
const complete = read('schema/examples/complete.sfig')
const invalid = read('schema/examples/invalid-reference.json')
const doc = (...elements) => ({ version: '1.0', canvas: { width: 600, height: 400 }, elements })
const rect = (id, fields) => ({ id, type: 'rect', ...fields })

test('public draft-07 schema and runtime definitions match', () => {
  const external = JSON.parse(read('schema/sfig.schema.json'))
  assert.deepEqual(external, schema)
  const valid = new Ajv({ strict: true }).compile(external)
  for (const source of [minimal, complete, invalid]) assert.equal(valid(JSON.parse(source)), true)
  assert.equal(valid(doc(rect('a', { text: 'ignored' }))), false)
  assert.equal(valid(doc({ id: 'a', type: 'arrow', from: 'a' })), false)
  assert.equal(valid(doc(rect('a', { style: { opacity: 1.2 } }))), false)
  assert.equal(valid(doc({ type: 'group', id: 'g', children: [] })), false)
})

test('strict parser detects decoded duplicate keys and malformed JSON before import', () => {
  assert.throws(() => parseJSON('{"a":[{"x":0,"\\u0078":1}]}'), /\$\.a\[0\]\.x .*重复键/)
  assert.throws(() => parseJSON('{"meta":{"k":3,"k":4}}'), /meta.k .*重复键/)
  assert.throws(() => parseJSON('{"a": [0,]}'), /a\[1\]/)
  for (const source of [
    '[',
    '{}{}',
    '{"a":1.}',
    'null,',
    '1e400',
    '"abc',
    'true false',
    '["\\z"]',
    '["\\u40"]',
    '["x", 3,+4]',
    '[[],,[]]',
  ]) {
    assert.throws(() => parseJSON(source))
  }
  assert.deepEqual(parseJSON('\ufeff  ' + minimal), JSON.parse(minimal))
  const extension = '{"__proto__":{"p":42},"x":[1,-1.8E-5,true,false,null,"{}\\""]}'
  assert.deepEqual(parseJSON(extension), JSON.parse(extension))
  assert.equal({}.p, undefined)
  assert.throws(() => parseJSON('['.repeat(105) + ']'.repeat(105)), /嵌套过深/)
})

test('validation errors point to offending fields', () => {
  for (const [bad, path] of [
    [{ ...doc(), version: '2.0' }, '$.version'],
    [{ ...doc(), canvas: { width: 0, height: 1 } }, '$.canvas.width'],
    [doc(rect('one', { h: Infinity })), '$.elements[0].h'],
    [doc(rect('one', { x: '10px' })), '$.elements[0].x'],
    [doc(rect('one', { stroke: 'red' })), '$.elements[0].stroke'],
    [doc(rect('one', { style: { stroke: 'url(#outside)' } })), '$.elements[0].style.stroke'],
    [doc(rect('one', { style: { fontSize: -2 } })), '$.elements[0].style.fontSize'],
    [doc(rect('one', { style: { dash: [1, 0] } })), '$.elements[0].style.dash[1]'],
    [doc(rect('one', { styleRef: 'missing' })), '$.elements[0].styleRef'],
    [doc(rect('one', { children: [] })), '$.elements[0].children'],
    [doc({ type: 'group', id: 'g', children: [] }), '$.elements[0].children'],
    [doc({ type: 'group', id: 'g', children: [rect('one')] }, rect('one')), '$.elements[1].id'],
    [
      doc({ type: 'group', id: 'g', children: [{ type: 'text', id: 'a' }] }),
      '$.elements[0].children[0].text',
    ],
    [doc({ type: 'polyline', id: 'line', points: [[1, 2], [1]] }), '$.elements[0].points[1]'],
    [
      doc({
        type: 'polygon',
        id: 'p',
        points: [
          [1, 2],
          [1, 2],
        ],
      }),
      '$.elements[0].points',
    ],
    [doc(rect('a'), { type: 'arrow', id: 'arrow', from: 'a', to: 'arrow' }), '$.elements[1].to'],
    [doc(rect('a'), { type: 'arrow', id: 'arrow', from: 'a', to: 'a' }), '$.elements[1].to'],
    [doc({ type: 'text', id: 'a', text: '\u0000' }), '$.elements[0].text'],
    [doc({ type: 'path', id: 'a', d: 'M 2 2 C 2 3', w: 8, h: 8 }), '$.elements[0].d'],
    [doc({ type: 'image', id: 'a', src: 'data:image/svg+xml;base64,ABC', w: 8, h: 8 }), '$.elements[0].src'],
  ])
    assert.throws(
      () => validate(bad),
      (e) => e.message.startsWith(path + ' '),
      path,
    )
  assert.throws(() => parse(invalid), /elements\[2\].to/)
  const cyclic = { type: 'group', id: 'g', children: [] }
  cyclic.children.push(cyclic)
  assert.throws(() => validate(doc(cyclic)), /循环引用/)
})

test('styles cascade by property, escaped labels remain editable text and metadata never renders', () => {
  const d = doc({
    type: 'group',
    id: 'g',
    style: { fontSize: 18, color: '#008', opacity: 0.5 },
    children: [
      {
        id: 'txt',
        type: 'text',
        text: '雨🌦 <script>\n"&\'',
        styleRef: 'blue',
        style: { fontSize: 22 },
        meta: { html: '<img onerror>' },
      },
    ],
  })
  d.styles = { blue: { color: '#48c', fontSize: 26 } }
  d.theme = { fontFamily: 'Arial', fontSize: 12 }
  const map = layout(d)
  assert.equal(map.get('g').style.opacity, 0.5)
  const s = map.get('txt').style
  assert.equal(s.fontSize, 22)
  assert.equal(s.fontFamily, 'Arial')
  assert.equal(s.color, '#48c')
  assert.equal(s.opacity, 1)
  const svg = render(d)
  assert.doesNotMatch(svg, /<script|<img/)
  assert.match(svg, /&lt;script&gt;/)
  assert.match(svg, /&quot;&amp;&apos;/)
  assert.equal(svg.match(/<text /g).length, 2)
  assert.doesNotMatch(render(d, { transparent: true }), /data-background/)
  assert.deepEqual(parse(serialize(d)), d)
})

test('forward references across rotated groups and relative waypoints share world geometry', () => {
  const d = doc(
    {
      type: 'group',
      id: 'g',
      x: 50,
      y: 10,
      w: 100,
      h: 100,
      rotation: 90,
      children: [
        {
          type: 'arrow',
          id: 'e',
          from: 'a',
          to: 'b',
          fromAnchor: 'right',
          toAnchor: 'left',
          points: [[70, 30]],
        },
        rect('a', { x: 10, y: 20, w: 40, h: 20 }),
      ],
    },
    rect('b', { x: 220, y: 80, w: 50, h: 40 }),
  )
  const map = layout(d)
  const rounded = (points) => points.map((p) => p.map(Math.round))
  assert.deepEqual(rounded(map.get('e').points), [
    [120, 60],
    [120, 80],
    [220, 100],
  ])
  assert.deepEqual(rounded(map.get('e').localPoints), [
    [50, 30],
    [70, 30],
    [90, -70],
  ])
  const m = map.get('a').matrix
  assert.deepEqual(rounded([transformPoint(inverse(m), transformPoint(m, [25, -5]))]), [[25, -5]])
  assert.equal(map.get('a').parent.id, 'g')
  assert.match(render(d), /points="50,30 70,30 /)
})

test('auto anchors, nested group inference and atomic style patches', () => {
  const d = parse(complete)
  const map = layout(d)
  assert.equal(map.get('encoder').w, 182)
  assert.equal(map.get('views').h, 138)
  assert.deepEqual(map.get('top').points, [
    [130, 120],
    [155, 120],
    [155, 89],
    [200, 89],
  ])
  const next = patch(d, 'global', { style: { color: '#abc' } })
  assert.deepEqual(layout(next).get('global').node.style, { fill: '#d6f8ed', color: '#abc' })
  assert.equal(next.elements[0], d.elements[0])
  assert.throws(() => patch(next, 'global', { style: { opacity: 5 } }), /opacity/)
  assert.throws(() => patch(next, 'gone', { x: 5 }), /ID/)
  assert.throws(() => patch(next, 'global', { id: 'new' }), /id/)
  assert.deepEqual(d, parse(complete))
  assert.equal(render(parse(serialize(next))), render(next))
})

test('Fusion preserves the reference canvas and three independently editable tokenizers', () => {
  const png = readFileSync(new URL('../references/fusion.png', import.meta.url))
  const doc = parse(read('examples/fusion.sfig'))
  assert.equal(doc.name, 'Fusion')
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1600, 740])
  assert.deepEqual([doc.canvas.width, doc.canvas.height], [1600, 740])
  const nodes = layout(doc)
  const tokenizers = [...nodes.values()].filter(({ node }) => node.text === 'Tokenizer')
  assert.equal(tokenizers.length, 3)
  assert.equal(nodes.get('text_tokenizer').node.type, 'block')
  assert.equal(nodes.get('text_encoder_label').node.text, 'TextEncoder')
  assert.deepEqual(
    [nodes.get('encode_text').node.from, nodes.get('encode_text').node.to],
    ['text_tokenizer', 'text_encoder'],
  )
  assert.deepEqual(
    [nodes.get('distill_text').node.from, nodes.get('distill_text').node.to],
    ['text_encoder', 'text_distiller'],
  )
})

test('Fusion isolates label and group edits and preserves both cross-group connections', () => {
  const d = parse(read('examples/fusion.sfig'))
  const expected = structuredClone(d)
  const target = layout(expected).get('text_tokenizer').node
  assert.equal(target.text, 'Tokenizer')
  target.text = 'Token Mapper'
  const changed = patch(d, 'text_tokenizer', { text: 'Token Mapper' })
  assert.equal(serialize(changed), serialize(expected))
  assert.equal(layout(d).get('text_tokenizer').node.text, 'Tokenizer')
  const before = layout(changed)
  const group = before.get('text_encoder').node
  const afterDoc = patch(changed, 'text_encoder', { x: group.x + 7, y: group.y - 11 })
  const after = layout(afterDoc)
  assert.deepEqual(after.get('text_encoder').node.children, group.children)
  for (const [id, end] of [
    ['encode_text', -1],
    ['distill_text', 0],
  ]) {
    const a = before.get(id).points,
      b = after.get(id).points
    const fixed = end === 0 ? -1 : 0
    assert.deepEqual(b.at(fixed), a.at(fixed))
    assert.deepEqual(b.at(end), [a.at(end)[0] + 7, a.at(end)[1] - 11])
  }
  assert.deepEqual(before.get('text_tokenizer').bounds, after.get('text_tokenizer').bounds)
  assert.deepEqual(before.get('decoder').bounds, after.get('decoder').bounds)
  assert.deepEqual(parse(serialize(afterDoc)), afterDoc)
  assert.equal(render(parse(serialize(afterDoc))), render(afterDoc))
})

test('valid local paths, embedded bitmaps, gradients and shadows stay native', () => {
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const d = doc(
    {
      id: 'p',
      type: 'path',
      d: 'M0,0L10 10 Q20 5 10 3 C4.5 -2e1 10 20 30 40z',
      w: 80,
      h: 40,
      viewWidth: 40,
      style: { gradient: { from: '#fff', to: '#999' }, shadow: true },
    },
    { id: 'pic', type: 'image', src: png, w: 16, h: 16 },
    rect('hidden', { hidden: true }),
  )
  const svg = render(d)
  assert.match(svg, /<path [^>]*transform="scale\(2 1\)"/)
  assert.match(svg, /<linearGradient/)
  assert.match(svg, /<feDropShadow/)
  assert.match(svg, /<image [^>]*href="data:image\/png;base64,/)
  assert.doesNotMatch(svg, /data-id="hidden"/)
})

test('CLI validates a batch past the first failure and exports SVG', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'sfig-test-'))
  const path = join(cwd, 'a.sfig')
  const bad = join(cwd, 'b.sfig')
  writeFileSync(path, minimal)
  writeFileSync(bad, invalid)
  const cli = (...args) => spawnSync(process.execPath, ['bin/sfig.js', ...args], { encoding: 'utf8' })
  const batch = cli('validate', bad, path)
  assert.equal(batch.status, 1)
  assert.match(batch.stderr, /elements\[2\].to/)
  assert.match(batch.stdout, /OK .*a.sfig/)
  assert.equal(cli('render', path).status, 0)
  assert.equal(readFileSync(join(cwd, 'a.svg'), 'utf8'), render(parse(minimal)))
})

test('Fusion keeps unheaded connectors attached without shortening their last segment', () => {
  const doc = parse(read('examples/fusion.sfig'))
  const nodes = [...layout(doc).values()]
  assert.equal(nodes.filter((r) => r.node.type === 'arrow').length, 39)
  assert.equal(nodes.filter((r) => r.node.head === false).length, 12)
  const id = 'encode_text'
  const line = (doc) => render(doc).split(`data-id="${id}"`)[1].split('</g>')[0]
  const modified = patch(doc, id, { head: true })
  assert.doesNotMatch(line(doc), /<polygon /)
  assert.match(line(modified), /<polygon /)
  const end = layout(doc).get(id).localPoints.at(-1).join(',')
  assert(line(doc).includes(end + '"'))
  assert.deepEqual(layout(doc).get(id).points, layout(modified).get(id).points)
  assert.throws(() => patch(doc, id, { head: 'false' }), /head/)
  assert.throws(() => patch(doc, 'text_tokenizer', { head: false }), /head/)
})
