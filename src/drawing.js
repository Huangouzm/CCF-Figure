import { num } from './ui.js'
export function newId(map, prefix) {
  let i = 1
  while (map.has(prefix + i)) i++
  return prefix + i
}
export function rect([x, y], [a, b]) {
  return { x: num(Math.min(x, a)), y: num(Math.min(y, b)), w: num(Math.abs(a - x)), h: num(Math.abs(b - y)) }
}
export function shape(kind, id, start, end, samples = []) {
  let { x, y, w, h } = rect(start, end)
  if (w < 3 && h < 3) {
    x = num(start[0])
    y = num(start[1])
    ;[w, h] = kind === 'text' ? [160, 36] : [140, 76]
  }
  w = Math.max(1, w)
  h = Math.max(1, h)
  const node = { type: kind, id, x, y, w, h }
  if (kind === 'text' || kind === 'block') node.text = kind === 'text' ? 'Text' : 'Module'
  if (kind === 'text') node.style = { fontSize: 20 }
  if (kind === 'block') node.style = { radius: 8, fontSize: 18, fill: '#edebff', stroke: '#6754d5' }
  if (kind === 'polygon')
    node.points = [
      [0, h],
      [w / 2, 0],
      [w, h],
    ]
  if (kind === 'polyline')
    node.points = [
      [0, h],
      [w / 3, 0],
      [(w * 2) / 3, h],
      [w, 0],
    ]
  if (kind === 'free') {
    node.type = 'polyline'
    if (samples.length < 2) throw Error('请按住鼠标拖动绘制路径')
    const xs = samples.map((t) => t[0]),
      ys = samples.map((t) => t[1])
    node.x = num(Math.min(...xs))
    node.y = num(Math.min(...ys))
    delete node.w
    delete node.h
    node.points = samples.map(([a, b]) => [num(a - node.x), num(b - node.y)])
  }
  if (kind === 'path') {
    node.d = `M0 ${h} C${num(w / 3)} 0 ${num((2 * w) / 3)} ${h} ${w} 0`
    node.viewWidth = w
    node.viewHeight = h
  }
  return node
}
export function snapOffsets(box, dx, dy, targets, scale, grid = false) {
  const guides = []
  const snapAxis = (axis, length, change) => {
    let best = Infinity,
      match
    for (const x of [box[axis], box[axis] + box[length] / 2, box[axis] + box[length]]) {
      for (const other of targets[axis]) {
        const adjust = other - x - change
        if (Math.abs(adjust) < Math.abs(best)) {
          best = adjust
          match = other
        }
      }
    }
    if (grid && Math.abs(best) * scale > 5) {
      const near = Math.round((box[axis] + change) / 20) * 20
      best = near - box[axis] - change
      match = near
    }
    if (Math.abs(best) * scale > 5) return num(change)
    guides.push({ axis, pos: match })
    return num(change + best)
  }
  return { dx: snapAxis('x', 'w', dx), dy: snapAxis('y', 'h', dy), guides }
}
export function targets(map, ids, canvas, guides) {
  const out = { x: [0, canvas.width / 2, canvas.width], y: [0, canvas.height / 2, canvas.height] }
  for (const { axis, pos } of guides) out[axis].push(pos)
  const skip = new Set(ids)
  for (const [id, e] of map) {
    if (skip.has(e.parent?.id)) skip.add(id)
    if (skip.has(id) || e.hidden || e.node.type === 'arrow' || e.parent) continue
    const { x, y, w, h } = e.bounds
    out.x.push(x, x + w / 2, x + w)
    out.y.push(y, y + h / 2, y + h)
  }
  return out
}
export function ticks(axis, origin, scale, length) {
  const k = Math.pow(10, Math.floor(Math.log10(80 / scale)))
  const step = [1, 2, 5, 10].map((n) => k * n).find((n) => n * scale >= 50) ?? k * 10
  let out = ''
  for (let i = Math.ceil(-origin / scale / step); i <= (length - origin) / scale / step; i++) {
    const p = origin + i * step * scale
    out += `<span style="${axis === 'x' ? 'left' : 'top'}:${p}px">${num(i * step)}</span>`
  }
  return `<div class="ruler ${axis}">${out}</div>`
}
