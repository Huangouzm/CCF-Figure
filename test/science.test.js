import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { catalog, component, parseData, paramLabels } from '../src/science.js'
import { parse, serialize, layout, render, patch } from '../src/engine/index.js'

const example = (key) => readFileSync(new URL('../examples/' + key + '.sfig', import.meta.url), 'utf8')
const standalone = (g) => ({ version: '1.0', canvas: { width: g.w, height: g.h }, elements: [g] })
const child = (g, suffix) => g.children.find((n) => n.id === g.id + '_' + suffix)

test('every scientific component is editable, deterministic and fits its default canvas', () => {
  for (const [kind, { defaults }] of Object.entries(catalog)) {
    const g = component(kind)
    const d = standalone(g)
    assert.deepEqual(g.meta.component, { kind, params: defaults })
    for (const key of Object.keys(defaults)) assert.ok(paramLabels[key])
    assert.deepEqual(component(kind, defaults, kind), g)
    assert.deepEqual(parse(serialize(d)), d)
    assert.doesNotMatch(render(d), /<image|NaN|Infinity/)
    if (defaults.data) assert.match(render(d), />Illustrative</)
    for (const { bounds: b, node } of layout(d).values()) {
      assert.ok(
        b.x >= -0.001 && b.y >= -0.001 && b.x + b.w <= g.w + 0.001 && b.y + b.h <= g.h + 0.001,
        node.id,
      )
    }
    const changed = patch(d, g.children[0].id, { style: { opacity: 0.5 } })
    assert.equal(changed.elements[0].children[0].style.opacity, 0.5)
    assert.notEqual(render(changed), render(d))
  }
})

test('CSV and TSV retain labels, quoted cells, units, scientific notation and source text', () => {
  const csv = '\ufeffCategory,"A, B","He said ""yes"""\r\n"01", -1.2e-3,2.\r\nB,+20,.4\r\n'
  assert.deepEqual(parseData(csv), {
    headers: ['Category', 'A, B', 'He said "yes"'],
    rows: [
      ['01', -0.0012, 2],
      ['B', 20, 0.4],
    ],
  })
  assert.deepEqual(parseData('X\tA\tB\n1\t2\t3'), { headers: ['X', 'A', 'B'], rows: [['1', 2, 3]] })
  const g = component('bar', { data: csv, demo: false })
  assert.equal(g.meta.component.params.data, csv)
  const input = 'Category,Score\n<script>,1\nA,2'
  const svg = render(standalone(component('bar', { data: input })))
  assert.match(svg, /&lt;script&gt;/)
  assert.doesNotMatch(svg, /<script>/)
})

test('malformed data, formulas in numeric fields and unsupported shapes fail explicitly', () => {
  for (const bad of [
    '',
    '1,2\n3,4',
    'x,a,a\n1,2,3',
    'x,\n1,2',
    'x,y\n,2',
    't,v\n0,NaN',
    'x,y\n1,2\n\n3,4',
    't,v\n0,1e999',
    't,v\n0,1e-999',
    'x,y\n1,0x4',
    'x,y\n1,',
    'x,y\na,b,c',
    'x,y\na,=2+3',
    'x,y\n"q,3',
    'x,y\na"q,3',
    'x,y\n"q"d,3',
  ])
    assert.throws(() => parseData(bad), undefined, bad)
  assert.throws(() => component('line', { data: 'X,A\n1,2' }), /两行/)
  assert.throws(() => component('bar', { demo: false }), /示意/)
  assert.throws(() => component('scatter', { data: 'X,A\nword,4' }), /数值/)
  assert.throws(() => component('patch', { data: 'X,A\n2,4\n1,3' }), /递增/)
  assert.throws(() => component('samples', { step: 0 }), /整数/)
  assert.throws(() => component('tensor', { depth: -1 }), /整数/)
  assert.throws(() => component('network', { layers: '4,3e3' }), /节点/)
  assert.throws(() => component('heatmap', { note: 42 }), /未知/)
  assert.throws(() => component('constructor', {}), /未知/)
  assert.throws(() => component('embedding', { tokens: 'a,,b' }), /词元/)
  assert.throws(() => component('panels', { start: 26, cols: 2 }), /编号/)
})

test('plots preserve numeric spacing, zero baselines and unequal series ranges', () => {
  const data = 'x,obs,estimate\n0,1,1\n1,3,3\n4,2,4'
  const line = component('line', { data })
  const points = child(line, 'line0').points
  assert.ok(Math.abs(points[2][0] / points[1][0] - 4) < 0.001)
  assert.ok(points[0][1] > points[2][1] && points[2][1] > points[1][1])
  assert.equal(
    component('scatter', { data }).children.filter(
      (n) => n.type === 'ellipse' && n.id.startsWith('scatter_point'),
    ).length,
    6,
  )
  const bar = component('bar', { data: 'x,A\nneg,-1\npos,2\nzero,0' })
  const negative = child(bar, 'bar0_0'),
    positive = child(bar, 'bar1_0')
  assert.ok(Math.abs(negative.y - positive.y - positive.h) < 0.002)
  assert.ok(Math.abs(negative.h * 2 - positive.h) < 0.002)
  assert.equal(child(bar, 'bar2_0'), undefined)
  for (const kind of ['line', 'bar', 'scatter', 'heatmap']) {
    const g = component(kind, { data: 'x,A\n1,0\n2,0' })
    assert.doesNotMatch(render(standalone(g)), /NaN|Infinity/)
  }
})

test('changing parameters updates marks, panels, topology and matrix values', () => {
  const p = component('panels', { start: 3, rows: 2, cols: 2, height: 280 })
  assert.deepEqual(
    p.children.map((c) => c.children[1].text),
    ['(c)', '(d)', '(e)', '(f)'],
  )
  assert.equal(
    component('network', { layers: '2,3,1' }).children.filter((n) => n.type === 'polyline').length,
    9,
  )
  assert.equal(component('samples', { step: 8 }).children.filter((n) => n.type === 'ellipse').length, 5)
  assert.equal(component('patch', { step: 9 }).children.filter((n) => n.id.includes('_patch')).length, 5)
  const matrix = component('attention', { data: 'Q,k1,k2\nx,0.75,0.25' })
  assert.equal(child(matrix, 'value0_0').text, '0.75')
  assert.notEqual(child(matrix, 'tile0_0').style.fill, child(matrix, 'tile0_1').style.fill)
})

test('replace illustrative values with measured sizes of the project files, preserve original and reload', () => {
  const measurements = ['network', 'attention', 'branches'].map((name) => [
    name,
    Buffer.byteLength(example(name)),
  ])
  const data = 'File,Bytes\n' + measurements.map((r) => r.join(',')).join('\n')
  const source = component('bar')
  const next = component(
    'bar',
    { ...source.meta.component.params, data, title: 'SFig file sizes', demo: false },
    source.id,
  )
  const restored = parse(serialize(standalone(next))).elements[0]
  assert.deepEqual(parseData(restored.meta.component.params.data).rows, measurements)
  assert.ok(child(source, 'demo'))
  assert.equal(child(restored, 'demo'), undefined)
  const ratio = child(restored, 'bar0_0').h / child(restored, 'bar2_0').h
  assert.ok(Math.abs(ratio - measurements[0][1] / measurements[2][1]) < 0.001)
})

test('examples retain the same generated vector children, source parameters and connections after reload', () => {
  for (const name of ['network', 'forecast', 'ablation']) {
    const doc = parse(example(name))
    assert.deepEqual(parse(serialize(doc)), doc)
    assert.ok(layout(doc).size > 100)
    const components = doc.elements.filter((n) => n.meta?.component)
    assert.ok(components.length >= 2)
    for (const g of components) {
      const { kind, params } = g.meta.component
      assert.deepEqual(g.children, component(kind, params, g.id).children)
      if (params.data) assert.equal(params.demo, true)
    }
    assert.doesNotMatch(render(doc), /<image/)
  }
})
