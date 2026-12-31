import { validate } from './validate.js'

const identity = [1, 0, 0, 1, 0, 0]
export const transformPoint = ([a, b, c, d, e, f], [x, y]) => [a * x + c * y + e, b * x + d * y + f]

export function inverse([a, b, c, d, e, f]) {
  const k = a * d - b * c
  if (!k) throw new Error('无法对奇异矩阵求逆，请调整缩放比例')
  return [d / k, -b / k, -c / k, a / k, (c * f - d * e) / k, (b * e - a * f) / k]
}
export function multiply([a, b, c, d, e, f], [i, j, k, l, m, n]) {
  return [a * i + c * j, b * i + d * j, a * k + c * l, b * k + d * l, a * m + c * n + e, b * m + d * n + f]
}

function place(node, box) {
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  const angle = ((node.rotation || 0) * Math.PI) / 180
  const c = Math.cos(angle),
    s = Math.sin(angle)
  return [c, s, -s, c, (node.x || 0) + cx - c * cx + s * cy, (node.y || 0) + cy - s * cx - c * cy]
}

function extent(points) {
  let x = Infinity,
    y = Infinity,
    r = -Infinity,
    b = -Infinity
  for (const [px, py] of points) {
    x = Math.min(x, px)
    y = Math.min(y, py)
    r = Math.max(r, px)
    b = Math.max(b, py)
  }
  return { x, y, w: r - x, h: b - y }
}
function corners({ x, y, w, h }) {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]
}

export function textSize(text, fontSize = 16) {
  const lines = text.split(/\r\n?|\n/)
  let width = 0
  for (const line of lines) {
    let units = 0
    for (const ch of line) units += /[\x00-\x7F]/.test(ch) ? 0.6 : 1
    width = Math.max(width, units)
  }
  return { w: Math.max(1, width * fontSize), h: lines.length * fontSize * 1.25 }
}

const defaults = {
  fill: '#ffffff',
  stroke: '#334155',
  strokeWidth: 1.5,
  fontFamily: 'Arial, sans-serif',
  fontSize: 16,
  fontWeight: 400,
  color: '#1e293b',
  align: 'center',
  radius: 0,
  opacity: 1,
  shadow: false,
}
function dimensions(node, style, children) {
  if (node.points) return extent(node.points)
  let w = 120,
    h = 56
  if (node.type === 'text') ({ w, h } = textSize(node.text, style.fontSize))
  if (node.type === 'group') {
    // Ignore edges in inferred sizes. An edge may itself refer to this group.
    w = h = 1
    for (const child of children) {
      if (child.node.type === 'arrow') continue
      const b = child.localBounds
      w = Math.max(w, b.x + b.w)
      h = Math.max(h, b.y + b.h)
    }
  }
  return { x: 0, y: 0, w: node.w ?? w, h: node.h ?? h }
}

const anchors = { left: [0, 0.5], right: [1, 0.5], top: [0.5, 0], bottom: [0.5, 1], center: [0.5, 0.5] }
function anchor(entry, side = 'auto', target) {
  const {
    matrix,
    box: { x, y, w, h },
  } = entry
  if (side === 'auto') {
    const [tx, ty] = transformPoint(inverse(matrix), target)
    const dx = (tx - x - w / 2) / Math.max(w, 0.001)
    const dy = (ty - y - h / 2) / Math.max(h, 0.001)
    side = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'top' : 'bottom'
  }
  const [u, v] = anchors[side]
  return transformPoint(matrix, [x + u * w, y + v * h])
}

export function layout(doc) {
  validate(doc)
  const entries = new Map()
  const edges = []
  function measure(node, parent, inherited, hidden, locked) {
    const entry = { node, parent, hidden: hidden || !!node.hidden, locked: locked || !!node.locked }
    entries.set(node.id, entry)
    const local = { ...(node.styleRef && doc.styles[node.styleRef]), ...node.style }
    const resolved = { ...inherited, ...local }
    const style = (entry.style = { ...defaults, ...resolved })
    if (['polyline', 'arrow', 'path'].includes(node.type)) style.fill = resolved.fill ?? 'none'
    if (node.type === 'group') {
      // Group-level effects apply once to the composite.
      style.opacity = local.opacity ?? 1
      style.shadow = local.shadow ?? false
      if (local.opacity !== undefined) resolved.opacity = inherited.opacity ?? 1
      if (local.shadow !== undefined) resolved.shadow = inherited.shadow ?? false
    }
    if (node.type === 'arrow') {
      edges.push(entry)
      return entry
    }
    entry.children = (node.children || []).map((c) => measure(c, node, resolved, entry.hidden, entry.locked))
    const box = (entry.box = dimensions(node, style, entry.children))
    entry.w = box.w
    entry.h = box.h
    const localMatrix = (entry.localMatrix = place(node, box))
    entry.localBounds = extent(corners(box).map((p) => transformPoint(localMatrix, p)))
    return entry
  }
  function project(entry, parentMatrix) {
    if (entry.node.type === 'arrow') {
      entry.localMatrix = identity.slice()
      entry.matrix = parentMatrix
      return
    }
    const matrix = (entry.matrix = multiply(parentMatrix, entry.localMatrix))
    entry.x = matrix[4]
    entry.y = matrix[5]
    if (entry.node.points) entry.points = entry.node.points.map((p) => transformPoint(matrix, p))
    entry.bounds = extent(entry.points || corners(entry.box).map((p) => transformPoint(matrix, p)))
    for (const child of entry.children) project(child, matrix)
  }
  for (const node of doc.elements) project(measure(node, null, doc.theme || {}, false, false), identity)
  // Resolve all edges last, including forward references and rotated ancestors.
  for (const edge of edges) {
    const { node, matrix } = edge
    const from = entries.get(node.from),
      to = entries.get(node.to)
    const via = (node.points || []).map((p) => transformPoint(matrix, p))
    const a = anchor(from, node.fromAnchor, via[0] || anchor(to, 'center'))
    const b = anchor(to, node.toAnchor, via.at(-1) || anchor(from, 'center'))
    edge.points = [a, ...via, b]
    const inv = inverse(matrix)
    edge.localPoints = edge.points.map((p) => transformPoint(inv, p))
    edge.localBounds = edge.box = extent(edge.localPoints)
    edge.bounds = extent(edge.points)
    Object.assign(edge, edge.bounds)
  }
  return entries
}
