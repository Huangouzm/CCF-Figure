import test from 'node:test'
import assert from 'node:assert/strict'
import { layout, validate, transformPoint } from '../src/engine/index.js'
import { normalize, operate, copySelection } from '../src/operations.js'
import { Editor } from '../src/history.js'

const doc = (...elements) => ({ version: '1.0', canvas: { width: 800, height: 500 }, elements })
const rect = (id, x = 0, y = 0, w = 20, h = 10) => ({ type: 'rect', id, x, y, w, h })
const group = (id, children, fields) => ({ type: 'group', id, children, ...fields })
const arrow = (id, from, to, points = []) => ({ type: 'arrow', id, from, to, points })
const ids = (nodes) => nodes.map((n) => n.id)
const round = (data) =>
  JSON.parse(JSON.stringify(data, (_, v) => (typeof v === 'number' ? Math.round(v * 1e7) / 1e7 : v)))
const center = ({ matrix, box: { x, y, w, h } }) => transformPoint(matrix, [x + w / 2, y + h / 2])

test('normalize removes unknown IDs, duplicates and descendants in either selection order', () => {
  const d = doc(group('a', [group('b', [rect('c')])]), rect('d'))
  assert.deepEqual(normalize(d, ['c', 'b', 'ghost', 'd', 'c', 'a', 'b']), ['d', 'a'])
  assert.deepEqual(normalize(d, ['b', 'd', 'c', 'd']), ['b', 'd'])
  assert.deepEqual(normalize(d, []), [])
})

test('world movement respects a rotated, implicitly sized ancestor and immutable history', () => {
  const d = doc(group('p', [rect('a'), rect('b', 100)], { x: 12, y: 20, rotation: 45 }), rect('untouched'))
  const old = structuredClone(d),
    before = layout(d)
  const ed = new Editor(d)
  const result = operate(d, ['b'], 'move', { dx: 15, dy: 25 })
  const after = layout(result.doc)
  assert.deepEqual(
    round(center(after.get('b'))),
    round(center(before.get('b')).map((x, i) => x + [15, 25][i])),
  )
  assert.deepEqual(round(after.get('a').matrix), round(before.get('a').matrix))
  assert.equal(result.doc.elements[1], d.elements[1])
  assert.deepEqual(d, old)
  assert.ok(ed.commit(result.doc, result.ids))
  assert.ok(ed.step())
  assert.deepEqual(ed.doc, old)
  assert.ok(ed.step(true))
  assert.deepEqual(ed.selected, ['b'])
})

test('locks inherited by descendants prevent indirect editing and dangling edges', () => {
  const d = doc(
    group('g', [rect('a')], { locked: true }),
    rect('b'),
    group('h', [{ ...rect('c'), locked: true }]),
  )
  for (const action of ['delete', 'ungroup', 'front', 'back', 'up', 'below', 'move', 'rotate', 'scale']) {
    assert.equal(operate(d, ['g', 'a', 'h'], action).doc, d)
  }
  assert.deepEqual(ids(operate(d, ['a', 'b'], 'delete').doc.elements), ['g', 'h'])
  const linked = doc(rect('a'), rect('b'), { ...arrow('e', 'a', 'b'), locked: true })
  assert.throws(() => operate(linked, ['a'], 'delete'), /锁/)
})

test('group and ungroup preserve layer order, transformed points and internal edges', () => {
  const d = doc(
    group(
      'outer',
      [
        rect('a', 10, 20),
        rect('other'),
        { ...rect('b', 90, 30), rotation: 20 },
        arrow('ab', 'a', 'b', [
          [60, 30],
          [60, 35],
        ]),
      ],
      { rotation: 15, x: 100, y: 40, w: 200, h: 90 },
    ),
    rect('out'),
    arrow('ext', 'a', 'out'),
  )
  const before = layout(d)
  const grouped = operate(d, ['b', 'a'], 'group')
  const g = layout(grouped.doc).get(grouped.ids[0])
  assert.deepEqual(ids(g.node.children), ['a', 'b', 'ab'])
  assert.equal(g.parent.id, 'outer')
  assert.throws(() => operate(d, ['a', 'out'], 'group'), /同一/)
  for (const state of [grouped, operate(grouped.doc, grouped.ids, 'ungroup')]) {
    const map = layout(state.doc)
    for (const id of ['a', 'b', 'ab', 'ext']) {
      assert.deepEqual(
        round(map.get(id).points ?? map.get(id).matrix),
        round(before.get(id).points ?? before.get(id).matrix),
      )
    }
  }
})

test('ungroup flattens nested rotation, referenced styles, composite effects and edge bends', () => {
  const d = doc(
    group(
      'p',
      [
        group(
          'g',
          [
            { ...rect('a'), rotation: 13, styleRef: 'child' },
            {
              id: 'b',
              type: 'polyline',
              points: [
                [10, 3],
                [50, 37],
              ],
              rotation: -34,
            },
            arrow('e', 'a', 'b', [[27, 33]]),
          ],
          {
            rotation: 72,
            x: 8,
            y: 19,
            w: 85,
            h: 56,
            styleRef: 'parent',
            style: { opacity: 0.5, shadow: true },
          },
        ),
      ],
      { rotation: -11 },
    ),
    rect('outside'),
    arrow('link', 'outside', 'g'),
    group('edges', [arrow('inner', 'g', 'outside')]),
    arrow('chain', 'edges', 'a'),
  )
  d.styles = { parent: { fill: '#48c', strokeWidth: 4 }, child: { fill: '#c84', opacity: 0.7 } }
  const before = layout(d)
  const result = operate(d, ['g'], 'ungroup'),
    after = layout(result.doc)
  assert.match(result.message, /3.*箭头/)
  assert.deepEqual(result.ids, ['a', 'b', 'e'])
  assert.deepEqual([...after.keys()], ['p', 'a', 'b', 'e', 'outside'])
  for (const id of result.ids) {
    const a = before.get(id),
      b = after.get(id)
    assert.deepEqual(round(a.points ?? a.matrix), round(b.points ?? b.matrix))
    assert.equal(b.style.strokeWidth, 4)
    assert.equal(b.style.shadow, true)
  }
  assert.equal(after.get('a').style.fill, '#c84')
  assert.equal(after.get('a').style.opacity, 0.35)
  assert.equal(after.get('b').style.opacity, 0.5)
  assert.equal(after.get('b').style.fill, '#48c')
})

test('deletion cascades through empty groups and connected arrows only, without rewiring', () => {
  const d = doc(
    rect('left'),
    group('p', [group('g', [rect('mid')])]),
    rect('right'),
    group('links', [arrow('lm', 'left', 'mid'), arrow('mr', 'mid', 'right')]),
    arrow('pedge', 'p', 'left'),
    arrow('nested', 'links', 'right'),
    arrow('survives', 'left', 'right'),
  )
  for (const id of ['mid', 'g', 'p']) {
    const state = operate(d, [id], 'delete')
    assert.deepEqual(state.ids, [])
    assert.deepEqual(ids(validate(state.doc).elements), ['left', 'right', 'survives'])
    assert.equal(state.doc.elements.at(-1), d.elements.at(-1))
  }
})

test('z-order moves contiguous runs and keeps each selection in its own parent', () => {
  const d = doc(rect('a'), rect('b'), rect('c'), rect('d'), rect('e'), group('g', [rect('x'), rect('y')]))
  for (const [op, order, inside] of [
    ['up', 'adbceg', 'yx'],
    ['below', 'bcadeg', 'xy'],
    ['front', 'adegbc', 'yx'],
    ['back', 'bcadeg', 'xy'],
  ]) {
    const state = operate(d, ['c', 'x', 'b'], op)
    assert.equal(ids(state.doc.elements).join(''), order)
    assert.equal(ids(layout(state.doc).get('g').node.children).join(''), inside)
  }
})

test('alignment uses world bounds across rotated parents and distribution equalizes gaps', () => {
  const d = doc(
    group('g', [rect('a', 10, 20)], { w: 80, h: 50, x: 75, y: 40, rotation: 90 }),
    rect('b', -10, -30, 27, 17),
    { ...rect('c', 220, 260, 30, 15), rotation: 35 },
  )
  const selected = ['b', 'a', 'c']
  const bounds = [...selected.map((id) => layout(d).get(id).bounds)]
  for (const [op, key, size, k] of [
    ['left', 'x', 'w', 0],
    ['center', 'x', 'w', 0.5],
    ['rightAlign', 'x', 'w', 1],
    ['top', 'y', 'h', 0],
    ['middle', 'y', 'h', 0.5],
    ['bottom', 'y', 'h', 1],
  ]) {
    const min = Math.min(...bounds.map((b) => b[key])),
      max = Math.max(...bounds.map((b) => b[key] + b[size]))
    const map = layout(operate(d, selected, op).doc)
    for (const id of selected) {
      const b = map.get(id).bounds
      assert.equal(round(b[key] + k * b[size]), round(min + (max - min) * k))
    }
  }
  for (const [op, key, size] of [
    ['spaceX', 'x', 'w'],
    ['spaceY', 'y', 'h'],
  ]) {
    const map = layout(operate(d, selected.toReversed(), op).doc)
    const [a, b, c] = selected.map((id) => map.get(id).bounds)
    assert.equal(round(b[key] - a[key] - a[size]), round(c[key] - b[key] - b[size]))
    assert.deepEqual(round([a, c]), round([bounds[0], bounds[2]]))
  }
})

test('moving and rotating selected roots transforms each nested item and external bend once', () => {
  const d = doc(
    group('g', [rect('a', 10, 5)], { x: 10, y: 20, w: 50, h: 40 }),
    group('parent', [rect('b', 70, 80, 20, 30), arrow('ab', 'a', 'b', [[110, 35]])], {
      w: 130,
      h: 140,
      rotation: 90,
    }),
    rect('other'),
    arrow('ext', 'b', 'other', [[77, 55]]),
  )
  const before = layout(d)
  for (const [op, arg] of [
    ['move', { dx: -30, dy: 15 }],
    ['rotate', 90],
  ]) {
    const state = operate(d, ['g', 'a', 'b'], op, arg)
    const after = layout(state.doc)
    const b = before.get('b').bounds
    const cx = (Math.min(10, b.x) + Math.max(60, b.x + b.w)) / 2
    const cy = (Math.min(20, b.y) + Math.max(60, b.y + b.h)) / 2
    const world = ([x, y]) => (op === 'move' ? [x - 30, y + 15] : [cx - y + cy, cy + x - cx])
    for (const id of ['a', 'b', 'g']) {
      assert.deepEqual(round(center(after.get(id))), round(world(center(before.get(id)))))
    }
    assert.deepEqual(round(after.get('ab').points[1]), round(world(before.get('ab').points[1])))
    assert.deepEqual(after.get('ext').points[1], before.get('ext').points[1])
    assert.equal(after.get('a').node.rotation, undefined)
    assert.equal(after.get('b').node.rotation, op === 'move' ? undefined : 90)
  }
})

test('nonuniform scale preserves path coordinates and scales nested centers, points, labels and bends', () => {
  const d = doc(
    group(
      'g',
      [
        { type: 'path', id: 'p', x: 3, y: 5, w: 40, h: 20, d: 'M0 0L40 20', viewWidth: 80 },
        { type: 'text', id: 't', x: 4, y: 3, text: 'Label', style: { fontSize: 12 } },
        group(
          'h',
          [
            {
              type: 'polygon',
              id: 'poly',
              x: -4,
              y: 5,
              rotation: -13,
              points: [
                [-2, 0],
                [8, 7],
                [6, 30],
              ],
            },
            rect('r', 4, 11),
            arrow('inside', 'p', 'poly', [
              [15, 17],
              [32, 26],
            ]),
          ],
          { rotation: 90, x: 50, y: 16, w: 35, h: 40 },
        ),
      ],
      { x: 15, y: 30, w: 120, h: 80 },
    ),
    rect('b', 150, 40),
    arrow('outside', 't', 'b', [[125, 44]]),
  )
  const before = layout(d)
  const after = layout(operate(d, ['b', 'g', 'p'], 'scale', { sx: 2, sy: 3 }).doc)
  const world = ([x, y]) => [15 + (x - 15) * 2, 30 + (y - 30) * 3]
  for (const id of ['g', 'p', 'h', 't', 'b', 'r']) {
    assert.deepEqual(round(center(after.get(id))), round(world(center(before.get(id)))))
  }
  const path = after.get('p').node
  assert.deepEqual([path.w, path.h, path.viewWidth, path.viewHeight, path.d], [80, 60, 80, 20, 'M0 0L40 20'])
  assert.equal(after.get('t').style.fontSize, 24)
  assert.equal(after.get('r').w, 60)
  assert.equal(after.get('r').h, 20)
  assert.deepEqual(round(after.get('poly').points), round(before.get('poly').points.map(world)))
  for (const id of ['inside', 'outside']) {
    assert.deepEqual(
      round(after.get(id).points.slice(1, -1)),
      round(before.get(id).points.slice(1, -1).map(world)),
    )
  }
})

test('a serialized selection is self-contained and valid across styles and rotated parents', () => {
  const src = doc(
    group(
      'container',
      [
        group(
          'component',
          [{ ...rect('a', 7, 4), styleRef: 'paint' }, rect('b', 35, 1), arrow('external', 'a', 'other')],
          { x: 4, y: 13, rotation: 20, w: 60, h: 30 },
        ),
        arrow('ab', 'a', 'b', [[25, 8]]),
      ],
      { style: { strokeWidth: 7 }, rotation: 45, x: 40, y: 40, w: 120, h: 70 },
    ),
    rect('other'),
  )
  src.styles = { paint: { fill: '#acf' }, unused: { color: '#111' } }
  src.theme = { stroke: '#abc', fontSize: 23 }
  const clip = JSON.parse(JSON.stringify(copySelection(src, ['component', 'a'])))
  const cm = layout(clip),
    original = layout(src)
  assert.deepEqual([...cm.keys()], ['component', 'a', 'b', 'ab'])
  assert.deepEqual(Object.keys(clip.styles), ['paint'])
  assert.deepEqual(round(original.get('ab').points), round(cm.get('ab').points))
  assert.equal(cm.get('a').style.strokeWidth, 7)
  const dst = doc(rect('a'), rect('a_copy'), rect('component'))
  dst.styles = { paint: { fill: '#000' } }
  dst.theme = { stroke: '#fab', fontSize: 13, dash: [1, 5], fill: '#fff', strokeWidth: 2 }
  const old = structuredClone(dst),
    saved = structuredClone(clip)
  const state = operate(dst, [], 'paste', clip)
  const map = layout(state.doc)
  const [g, edge] = state.ids.map((id) => map.get(id))
  assert.equal(map.size, 7)
  assert.deepEqual(ids(g.node.children), [edge.node.from, edge.node.to])
  assert.equal(state.doc.styles.paint.fill, '#000')
  const a = map.get(edge.node.from)
  assert.equal(a.style.fill, '#acf')
  assert.equal(a.node.style.fill, undefined)
  assert.equal(a.node.style.strokeWidth, undefined)
  assert.equal(a.style.stroke, '#abc')
  assert.equal(a.style.fontSize, 23)
  assert.deepEqual(a.style.dash, [])
  assert.equal(a.style.strokeWidth, 7)
  assert.deepEqual(round(edge.points), round(original.get('ab').points.map(([x, y]) => [x + 16, y + 16])))
  assert.deepEqual(dst, old)
  assert.deepEqual(clip, saved)
  const next = operate(state.doc, [], 'paste', { ...clip, dx: 0, dy: 0 })
  assert.equal(layout(next.doc).size, 11)
  assert.deepEqual(next.doc.styles, state.doc.styles)
  assert.deepEqual(round(layout(next.doc).get(next.ids[1]).points), round(cm.get('ab').points))
})

test('flattening only inherits hidden state from groups that are actually dissolved', () => {
  const d = doc(
    group('p', [group('g', [rect('a')]), group('h', [rect('b')], { hidden: true })], { hidden: true }),
  )
  const map = layout(operate(d, ['g', 'h'], 'ungroup').doc)
  assert.equal(map.get('a').hidden, true)
  assert.equal(map.get('a').node.hidden, undefined)
  assert.equal(map.get('b').node.hidden, true)
})

test('style names and IDs that collide with object properties remain valid in copies', () => {
  const d = doc(
    { ...rect('constructor'), styleRef: '__proto__' },
    rect('__proto__'),
    arrow('toString', 'constructor', '__proto__'),
  )
  d.styles = { ['__proto__']: { fill: '#48c' } }
  const fragment = copySelection(d, ['__proto__', 'constructor'])
  const next = operate(doc(), [], 'paste', fragment)
  const map = layout(next.doc)
  const [a, b, e] = next.ids
  assert.equal(map.get(a).style.fill, '#48c')
  assert.deepEqual([map.get(e).node.from, map.get(e).node.to], [a, b])
  assert.equal({}.fill, undefined)
})

test('copy includes internal links in document order, excludes dangling or empty roots and supports long IDs', () => {
  const long = 'long'.repeat(32)
  const src = doc(
    arrow('e', long, 'b'),
    rect(long),
    group('links', [arrow('only', long, 'outside')]),
    rect('b'),
    rect('outside'),
  )
  const clip = copySelection(src, ['links', 'b', long])
  assert.deepEqual(ids(clip.elements), ['e', long, 'b'])
  const pasted = operate(src, [], 'paste', clip)
  const [edge, a, b] = pasted.ids
  assert.ok(a.length <= 128)
  const e = layout(pasted.doc).get(edge)
  assert.deepEqual([e.node.from, e.node.to], [a, b])
  assert.deepEqual(copySelection(src, ['only']).elements, [])
  assert.equal(operate(src, [], 'paste', copySelection(src, [])).doc, src)
})

test('invalid transforms and malformed clipboard data fail without changing the snapshot', () => {
  const d = doc(rect('x'), rect('y'))
  const old = structuredClone(d)
  for (const [op, arg] of [
    ['scale', { sx: 0, sy: 1 }],
    ['scale', { sx: Infinity, sy: 1 }],
    ['rotate', NaN],
    ['move', { dx: 0 }],
    ['paste', doc(arrow('bad', 'x', 'y'))],
    ['unknown'],
  ]) {
    assert.throws(() => operate(d, ['x'], op, arg))
  }
  assert.deepEqual(d, old)
  for (const [op, arg] of [
    ['scale', { sx: 1, sy: 1 }],
    ['move', { dx: 0, dy: 0 }],
    ['rotate', 360],
    ['ungroup'],
    ['back'],
  ]) {
    assert.equal(operate(d, ['x'], op, arg).doc, d)
  }
})
