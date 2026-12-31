import { layout, inverse, transformPoint, validate } from './engine/index.js'

const identity = [1, 0, 0, 1, 0, 0]
const center = ({ x, y, w, h }) => [x + w / 2, y + h / 2]
const parentMatrix = (map, e) => (e.parent ? map.get(e.parent.id).matrix : identity)
const isEdge = (node) => node.type === 'arrow'
const finite = (...values) => values.every(Number.isFinite)
function extent(boxes) {
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity
  for (const box of boxes) {
    x = Math.min(x, box.x)
    y = Math.min(y, box.y)
    r = Math.max(r, box.x + box.w)
    b = Math.max(b, box.y + box.h)
  }
  return { x, y, w: r - x, h: b - y }
}

export function normalize(doc, ids) {
  const requested = new Set(ids),
    found = new Set()
  function visit(nodes) {
    for (const n of nodes) {
      if (requested.has(n.id)) found.add(n.id)
      else if (n.children) visit(n.children)
    }
  }
  visit(doc.elements)
  return [...requested].filter((id) => found.has(id))
}

function subtree(nodes) {
  const ids = new Set()
  function add(n) {
    ids.add(n.id)
    n.children?.forEach(add)
  }
  nodes.forEach(add)
  return ids
}

// Internal edges may live outside both endpoint groups.
function internalEdges(map, inside) {
  return [...map.values()].filter(
    ({ node: n }) => isEdge(n) && !inside.has(n.id) && inside.has(n.from) && inside.has(n.to),
  )
}

// Structural sharing keeps unrelated subtrees out of the undo history.
// Changing a child can change an inferred group's rotation center. Freeze
// that center in a rotated ancestor so its other children stay stationary.
function rewrite(doc, map, visit, arrange) {
  function walk(nodes, parent) {
    let next = []
    for (let n of nodes) {
      const e = map.get(n.id)
      if (n.children) {
        const children = walk(n.children, n)
        if (children !== n.children) {
          n = { ...n, children }
          if (n.rotation) {
            n.w = e.w
            n.h = e.h
          }
        }
      }
      const value = visit ? visit(n, e) : n
      if (Array.isArray(value)) next.push(...value)
      else if (value) next.push(value)
    }
    if (arrange) next = arrange(next, parent)
    return next.length === nodes.length && next.every((n, i) => n === nodes[i]) ? nodes : next
  }
  const elements = walk(doc.elements, null)
  return elements === doc.elements ? doc : { ...doc, elements }
}

function unique(existing) {
  const used = new Set(existing),
    counters = new Map()
  return (base) => {
    if (base.length <= 128 && !used.has(base)) {
      used.add(base)
      return base
    }
    const stem = base.slice(0, 120)
    let i = counters.get(stem) ?? 1,
      id
    do {
      id = stem + '_' + i++
    } while (used.has(id))
    counters.set(stem, i)
    used.add(id)
    return id
  }
}

function reorder(nodes, selection, op) {
  const picked = (n) => selection.has(n.id)
  if (!nodes.some(picked)) return nodes
  if (op === 'front' || op === 'back') {
    const chosen = nodes.filter(picked),
      others = nodes.filter((n) => !picked(n))
    return op === 'front' ? others.concat(chosen) : chosen.concat(others)
  }
  const step = op === 'up' ? 1 : -1
  for (let i = step === 1 ? nodes.length - 2 : 1; i >= 0 && i < nodes.length; i -= step) {
    if (picked(nodes[i]) && !picked(nodes[i + step])) {
      const other = nodes[i + step]
      nodes[i + step] = nodes[i]
      nodes[i] = other
    }
  }
  return nodes
}

function shift(n, dx, dy) {
  if (!dx && !dy) return n
  if (isEdge(n)) return n.points?.length ? { ...n, points: n.points.map(([x, y]) => [x + dx, y + dy]) } : n
  return { ...n, x: (n.x ?? 0) + dx, y: (n.y ?? 0) + dy }
}

function group(doc, map, entries) {
  const parent = entries[0].parent
  if (!entries.every((e) => e.parent === parent)) throw Error('请选择同一父层的图元进行分组')
  const inside = subtree(entries.map((e) => e.node))
  const extra = internalEdges(map, inside).filter((e) => e.parent === parent && !e.locked)
  const all = entries.concat(extra)
  const picked = new Set(all.map((e) => e.node.id))
  const id = unique(map.keys())('group')
  const { x, y, w, h } = extent(all.map((e) => e.localBounds))
  const next = rewrite(doc, map, null, (nodes, p) => {
    if (p !== parent) return nodes
    const children = [],
      rest = []
    let index = 0
    for (const n of nodes) {
      if (picked.has(n.id)) {
        children.push(shift(n, -x, -y))
        index = rest.length
      } else rest.push(n)
    }
    rest.splice(index, 0, { id, type: 'group', x, y, w: Math.max(0.001, w), h: Math.max(0.001, h), children })
    return rest
  })
  return { doc: next, ids: [id] }
}

function localStyle(doc, n) {
  return { ...(n.styleRef && doc.styles[n.styleRef]), ...n.style }
}

// Lift a child into its parent's coordinate system, carrying only style
// properties the child didn't already override. Compositing effects become
// per-child effects when the group no longer exists.
function lift(doc, map, n, ancestors, matrix, angle) {
  const e = map.get(n.id),
    out = { ...n }
  if (isEdge(n)) {
    if (n.points) out.points = n.points.map((p) => transformPoint(matrix, p))
  } else {
    const [cx, cy] = center(e.box)
    const [x, y] = transformPoint(matrix, [(n.x ?? 0) + cx, (n.y ?? 0) + cy])
    out.x = x - cx
    out.y = y - cy
    if (angle) out.rotation = (n.rotation ?? 0) + angle
  }
  const inherited = {}
  let opacity = 1,
    shadow = false
  for (const a of ancestors) {
    Object.assign(inherited, localStyle(doc, a.node))
    opacity *= a.style.opacity
    shadow ||= a.style.shadow
    if (a.node.hidden) out.hidden = true
  }
  delete inherited.opacity
  delete inherited.shadow
  for (const key of Object.keys(localStyle(doc, n))) delete inherited[key]
  if (opacity !== 1) inherited.opacity = e.style.opacity * opacity
  if (shadow) inherited.shadow = true
  if (Object.keys(inherited).length) out.style = { ...n.style, ...inherited }
  return out
}

// A removed edge may be the last element of a group that is itself a
// connection target. Use a reverse index and one queue for the full cascade.
function cascade(map, gone, unpack = new Set()) {
  const incoming = new Map(),
    remaining = new Map()
  for (const { node: n } of map.values()) {
    if (n.children) remaining.set(n.id, n.children.length)
    if (isEdge(n))
      for (const id of [n.from, n.to]) {
        if (!incoming.has(id)) incoming.set(id, [])
        incoming.get(id).push(n.id)
      }
  }
  const unlink = (id) => incoming.get(id)?.forEach((edge) => gone.add(edge))
  for (const id of unpack) unlink(id)
  for (const id of gone) {
    unlink(id)
    const p = map.get(id).parent
    if (p && !gone.has(p.id)) {
      const count = remaining.get(p.id) - 1
      remaining.set(p.id, count)
      if (!count) gone.add(p.id)
    }
  }
  return gone
}

function remove(doc, map, entries, ungroup) {
  const unpack = new Set(ungroup ? entries.filter((e) => e.node.type === 'group').map((e) => e.node.id) : [])
  const gone = cascade(map, ungroup ? new Set() : subtree(entries.map((e) => e.node)), unpack)
  let edges = 0
  for (const id of gone) {
    const e = map.get(id)
    if (e.locked) throw Error('请先解锁关联图层 ' + id)
    if (isEdge(e.node)) edges++
  }
  const ids = []
  const next = rewrite(doc, map, (n, e) => {
    if (gone.has(n.id)) return null
    if (!unpack.has(n.id)) return n
    return n.children.map((child) => {
      ids.push(child.id)
      return lift(doc, map, child, [e], e.localMatrix, n.rotation ?? 0)
    })
  })
  return {
    doc: next,
    ids,
    ...(ungroup && edges ? { message: '已移除 ' + edges + ' 条绑定到已解散分组的箭头' } : {}),
  }
}

const aligns = {
  left: ['x', 'w', 0],
  rightAlign: ['x', 'w', 1],
  center: ['x', 'w', 0.5],
  top: ['y', 'h', 0],
  bottom: ['y', 'h', 1],
  middle: ['y', 'h', 0.5],
  spaceX: ['x', 'w'],
  spaceY: ['y', 'h'],
}

function align(map, entries, op, updates) {
  const [key, size, k] = aligns[op],
    objects = entries.filter((e) => !isEdge(e.node))
  if (objects.length < (k === undefined ? 3 : 2)) return
  function offset(e, amount) {
    if (Math.abs(amount) < 1e-10) return
    const [a, b, c, d] = parentMatrix(map, e)
    // Orthogonal parent transforms: inverse linear part is the transpose.
    const dx = key === 'x' ? amount : 0,
      dy = key === 'y' ? amount : 0
    updates.set(e.node.id, shift(e.node, a * dx + b * dy, c * dx + d * dy))
  }
  if (k !== undefined) {
    const box = extent(objects.map((e) => e.bounds))
    for (const e of objects) offset(e, box[key] + box[size] * k - e.bounds[key] - e.bounds[size] * k)
    return
  }
  objects.sort((a, b) => a.bounds[key] - b.bounds[key])
  const first = objects[0].bounds,
    last = objects.at(-1).bounds
  const total = objects.reduce((sum, e) => sum + e.bounds[size], 0)
  const gap = (last[key] + last[size] - first[key] - total) / (objects.length - 1)
  let position = first[key] + first[size] + gap
  for (const e of objects.slice(1, -1)) {
    offset(e, position - e.bounds[key])
    position += e.bounds[size] + gap
  }
}

// All transform callbacks take and return world points. For arrows only
// waypoints are stored. Anchored endpoints are always recomputed by layout.
function bends(e, project, toLocal) {
  const n = e.node
  if (!n.points?.length) return n
  return { ...n, points: n.points.map((p) => transformPoint(toLocal, project(transformPoint(e.matrix, p)))) }
}

function scaleNode(e, project, toLocal, sx, sy) {
  const { node: n, matrix } = e
  if (isEdge(n)) return bends(e, project, toLocal)
  const [a, b, c, d] = matrix
  // SFig boxes cannot shear. Preserve their angle and scale along the
  // displayed axes. Polylines and polygons can represent the exact result.
  const u = Math.hypot(a * sx, b * sy),
    v = Math.hypot(c * sx, d * sy)
  const out = { ...n }
  let pivot, world
  const apply = (p) => project(transformPoint(matrix, p))
  if (n.points) {
    const target = [a, b, c, d, ...apply([0, 0])]
    const local = inverse(target)
    out.points = n.points.map((p) => transformPoint(local, apply(p)))
    if (n.w) out.w = n.w * u
    if (n.h) out.h = n.h * v
    pivot = center(extent(out.points.map(([x, y]) => ({ x, y, w: 0, h: 0 }))))
    world = transformPoint(target, pivot)
  } else {
    if (n.type === 'path') {
      out.viewWidth ??= n.w
      out.viewHeight ??= n.h
    }
    out.w = e.w * u
    out.h = e.h * v
    pivot = [out.w / 2, out.h / 2]
    world = apply(center(e.box))
    if (n.type === 'text' || n.type === 'block') {
      const fontSize = Math.max(1, Math.min(2048, e.style.fontSize * Math.min(u, v)))
      if (fontSize !== e.style.fontSize) out.style = { ...n.style, fontSize }
    }
    if (e.children.length) {
      const [x, y] = world,
        [cx, cy] = pivot
      const next = inverse([a, b, c, d, x - a * cx - c * cy, y - b * cx - d * cy])
      out.children = e.children.map((child) => scaleNode(child, project, next, sx, sy))
    }
  }
  const [x, y] = transformPoint(toLocal, world)
  out.x = x - pivot[0]
  out.y = y - pivot[1]
  return out
}

function transform(map, entries, op, arg, updates) {
  const { dx, dy, sx, sy } = arg ?? {}
  const box = extent(entries.map((e) => e.bounds))
  let project
  if (op === 'scale') {
    if (!finite(sx, sy) || sx <= 0 || sy <= 0) throw Error('请使用正数缩放比例')
    if (sx === 1 && sy === 1) return
    project = ([x, y]) => [box.x + (x - box.x) * sx, box.y + (y - box.y) * sy]
  } else if (op === 'rotate') {
    if (!finite(arg)) throw Error('请提供旋转角度')
    if (arg % 360 === 0) return
    const [cx, cy] = center(box)
    const angle = (arg * Math.PI) / 180,
      c = Math.cos(angle),
      s = Math.sin(angle)
    project = ([x, y]) => [cx + c * (x - cx) - s * (y - cy), cy + s * (x - cx) + c * (y - cy)]
  } else {
    if (!finite(dx, dy)) throw Error('请提供水平和垂直位移')
    if (!dx && !dy) return
    project = ([x, y]) => [x + dx, y + dy]
  }
  const inside = subtree(entries.map((e) => e.node))
  for (const e of entries.concat(internalEdges(map, inside))) {
    if (e.locked) continue
    const parent = parentMatrix(map, e),
      toLocal = inverse(parent),
      n = e.node
    let out
    if (isEdge(n)) out = bends(e, project, toLocal)
    else if (op === 'scale') out = scaleNode(e, project, toLocal, sx, sy)
    else if (op === 'move')
      out = shift(n, toLocal[0] * dx + toLocal[2] * dy, toLocal[1] * dx + toLocal[3] * dy)
    else {
      const [cx, cy] = center(e.box)
      const [x, y] = transformPoint(toLocal, project(transformPoint(e.matrix, [cx, cy])))
      out = { ...n, x: x - cx, y: y - cy, rotation: (n.rotation ?? 0) + arg }
    }
    updates.set(n.id, out)
  }
}

// The clipboard is a self-contained SFig fragment. Drop external edges,
// include all internal edges, and lift selected nested roots to world space.
export function copySelection(doc, ids) {
  const map = layout(doc)
  const selected = normalize(doc, ids).map((id) => map.get(id).node)
  const inside = subtree(selected),
    roots = new Set(selected.map((n) => n.id))
  for (const { node } of internalEdges(map, inside)) {
    inside.add(node.id)
    roots.add(node.id)
  }
  const gone = cascade(map, new Set([...map.keys()].filter((id) => !inside.has(id))))
  const elements = [],
    styles = new Map()
  function copy(n) {
    if (n.styleRef) styles.set(n.styleRef, doc.styles[n.styleRef])
    if (!n.children) return n
    const children = n.children.filter((c) => !gone.has(c.id)).map(copy)
    if (children.length === n.children.length) return { ...n, children }
    const e = map.get(n.id)
    return { ...n, children, w: e.w, h: e.h }
  }
  for (const e of map.values()) {
    if (!roots.has(e.node.id) || gone.has(e.node.id)) continue
    let node = copy(e.node)
    if (e.parent) {
      const ancestors = []
      let angle = 0
      for (let p = e.parent; p; p = map.get(p.id).parent) {
        ancestors.unshift(map.get(p.id))
        angle += p.rotation ?? 0
      }
      node = lift(doc, map, node, ancestors, parentMatrix(map, e), angle)
    }
    elements.push(node)
  }
  const fragment = { version: doc.version, canvas: doc.canvas, elements }
  if (doc.theme) fragment.theme = doc.theme
  if (styles.size) fragment.styles = Object.fromEntries(styles)
  return structuredClone(validate(fragment))
}

function paste(doc, map, arg, ids) {
  if (!arg) return { doc, ids }
  const { dx = 16, dy = 16, ...fragment } = arg
  if (!finite(dx, dy)) throw Error('请提供粘贴偏移量')
  const source = layout(fragment)
  if (!source.size) return { doc, ids }
  const next = unique([...map.keys(), ...source.keys()]),
    names = new Map()
  for (const id of source.keys()) names.set(id, next(id + '_copy'))
  const styles = new Map(Object.entries(doc.styles ?? {})),
    refs = new Map()
  const freshStyle = unique(styles.keys()),
    aliases = new Map()
  for (const [key, style] of styles) {
    const stem = key.replace(/_[0-9]+$/, '')
    if (key !== stem) aliases.set(stem + ' ' + JSON.stringify(style), key)
  }
  for (const [key, style] of Object.entries(fragment.styles ?? {})) {
    let target = key
    if (!styles.has(key)) target = freshStyle(key)
    else if (JSON.stringify(style) !== JSON.stringify(styles.get(key))) {
      // Reuse the renamed style from a previous paste of this component.
      target = aliases.get(key.slice(0, 120) + ' ' + JSON.stringify(style)) ?? freshStyle(key)
    }
    refs.set(key, target)
    if (!styles.has(target)) styles.set(target, style)
  }
  const themeKeys = [
    ...new Set([...Object.keys(doc.theme ?? {}), ...Object.keys(fragment.theme ?? {})]),
  ].filter((key) => JSON.stringify(doc.theme?.[key]) !== JSON.stringify(fragment.theme?.[key]))
  function remap(n, missing = themeKeys) {
    const out = { ...n, id: names.get(n.id) }
    if (isEdge(n)) {
      out.from = names.get(n.from)
      out.to = names.get(n.to)
    }
    if (n.styleRef) out.styleRef = refs.get(n.styleRef)
    if (missing.length) {
      const local = localStyle(fragment, n)
      missing = missing.filter((k) => !(k in local) || (n.children && ['opacity', 'shadow'].includes(k)))
    }
    if (n.children) out.children = n.children.map((child) => remap(child, missing))
    else if (missing.length) {
      const style = source.get(n.id).style
      out.style = { ...n.style }
      for (const key of missing) {
        if (style[key] !== undefined) out.style[key] = style[key]
        else if (key === 'dash') out.style.dash = []
        else if (key === 'gradient') {
          const fill = style.fill === 'none' ? 'transparent' : style.fill
          out.style.gradient = { from: fill, to: fill }
        }
      }
    }
    return out
  }
  const added = fragment.elements.map((n) => shift(remap(n), dx, dy))
  const nextDoc = { ...doc, elements: doc.elements.concat(added) }
  if (refs.size) nextDoc.styles = Object.fromEntries(styles)
  return { doc: nextDoc, ids: added.map((n) => n.id) }
}

function hasLock(n) {
  return n.locked || n.children?.some(hasLock)
}

export function operate(doc, ids, op, arg) {
  ids = normalize(doc, ids)
  const map = layout(doc)
  const entries = ids.map((id) => map.get(id)).filter((e) => !e.locked && !hasLock(e.node))
  let result
  if (op === 'paste') result = paste(doc, map, arg, ids)
  else if (!entries.length) return { doc, ids }
  else if (op === 'group') result = group(doc, map, entries)
  else if (op === 'ungroup' || op === 'delete') result = remove(doc, map, entries, op === 'ungroup')
  else if (['front', 'back', 'up', 'below'].includes(op)) {
    const picked = new Set(entries.map((e) => e.node.id))
    result = { doc: rewrite(doc, map, null, (nodes) => reorder(nodes, picked, op)), ids }
  } else {
    const updates = new Map()
    if (Object.hasOwn(aligns, op)) align(map, entries, op, updates)
    else if (['scale', 'rotate', 'move'].includes(op)) transform(map, entries, op, arg, updates)
    else throw Error('未知图层操作 ' + op)
    result = { doc: updates.size ? rewrite(doc, map, (n) => updates.get(n.id) ?? n) : doc, ids }
  }
  if (result.doc !== doc) validate(result.doc)
  else result.ids = ids
  return result
}
