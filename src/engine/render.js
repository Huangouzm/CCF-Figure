import { layout } from './layout.js'

const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }
export const escapeXML = (value) => String(value).replace(/[&<>"']/g, (c) => escapes[c])
const n = (x) => String(Math.round(x * 1e6) / 1e6)
const pointList = (points) => points.map(([x, y]) => n(x) + ',' + n(y)).join(' ')
const lineStyle = (s) =>
  `stroke="${s.stroke}" stroke-width="${s.strokeWidth}" stroke-linejoin="round"` +
  (s.dash?.length ? ` stroke-dasharray="${s.dash.join(' ')}"` : '')

function label({ node, style: s, w, h }) {
  const lines = node.text.split(/\r\n?|\n/)
  const [anchor, x] = { left: ['start', 0], center: ['middle', w / 2], right: ['end', w] }[s.align]
  const attrs = `fill="${s.color}" font-family="${escapeXML(s.fontFamily)}" font-size="${s.fontSize}" font-weight="${s.fontWeight}" text-anchor="${anchor}" xml:space="preserve"`
  return lines
    .map((line, i) => {
      const y = h / 2 + ((i - (lines.length - 1) / 2) * 1.25 + 0.35) * s.fontSize
      return `<text x="${n(x)}" y="${n(y)}" ${attrs}>${escapeXML(line)}</text>`
    })
    .join('')
}

function arrow({ localPoints, style: s, node }) {
  if (node.head === false) return `<polyline points="${pointList(localPoints)}" fill="none" ${lineStyle(s)}/>`
  const points = localPoints.slice()
  const [x, y] = points.pop()
  while (points.length && points.at(-1)[0] === x && points.at(-1)[1] === y) points.pop()
  if (!points.length || !s.strokeWidth) return ''
  const dx = x - points.at(-1)[0],
    dy = y - points.at(-1)[1]
  const length = Math.hypot(dx, dy)
  const scale = Math.min(length, Math.max(7, 4.5 * s.strokeWidth)) / length
  const a = dx * scale,
    b = dy * scale
  const tip = [
    [x, y],
    [x - a + 0.45 * b, y - b - 0.45 * a],
    [x - a - 0.45 * b, y - b + 0.45 * a],
  ]
  points.push([x - 0.9 * a, y - 0.9 * b])
  return `<polyline points="${pointList(points)}" fill="none" ${lineStyle(s)}/><polygon points="${pointList(tip)}" fill="${s.stroke}"/>`
}

export function render(doc, { transparent = false } = {}) {
  const entries = layout(doc)
  const defs = []
  let shadow = false
  function draw(node) {
    if (node.hidden) return ''
    const entry = entries.get(node.id)
    const { w, h, style: s, localMatrix } = entry
    let attrs = `data-id="${escapeXML(node.id)}" transform="matrix(${localMatrix.map(n).join(' ')})"`
    if (s.opacity !== 1) attrs += ` opacity="${s.opacity}"`
    if (s.shadow) {
      if (!shadow)
        defs.push(
          '<filter id="sfig-shadow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#17243e" flood-opacity=".22"/></filter>',
        )
      shadow = true
      attrs += ' filter="url(#sfig-shadow)"'
    }
    let fill = s.fill
    if (s.gradient && !['group', 'image', 'arrow', 'text'].includes(node.type)) {
      const id = 'sfig-gradient-' + defs.length
      const { from, to, angle = 0 } = s.gradient
      const dx = Math.cos((angle * Math.PI) / 180) / 2,
        dy = Math.sin((angle * Math.PI) / 180) / 2
      defs.push(
        `<linearGradient id="${id}" x1="${n(0.5 - dx)}" y1="${n(0.5 - dy)}" x2="${n(0.5 + dx)}" y2="${n(0.5 + dy)}"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>`,
      )
      fill = 'url(#' + id + ')'
    }
    const paint = `fill="${fill}" ${lineStyle(s)}`
    let body = ''
    switch (node.type) {
      case 'group':
        body = node.children.map(draw).join('')
        break
      case 'rect':
      case 'block':
        body = `<rect width="${n(w)}" height="${n(h)}" rx="${n(Math.min(w / 2, h / 2, s.radius))}" ${paint}/>`
        if (node.type === 'block') body += label(entry)
        break
      case 'ellipse':
        body = `<ellipse cx="${n(w / 2)}" cy="${n(h / 2)}" rx="${n(w / 2)}" ry="${n(h / 2)}" ${paint}/>`
        break
      case 'text':
        body = label(entry)
        break
      case 'arrow':
        body = arrow(entry)
        break
      case 'polygon':
      case 'polyline':
        body = `<${node.type} points="${pointList(node.points)}" ${paint}/>`
        break
      case 'path': {
        const scale = `scale(${w / (node.viewWidth || w)} ${h / (node.viewHeight || h)})`
        body = `<path d="${escapeXML(node.d)}" transform="${scale}" ${paint}/>`
        break
      }
      case 'image':
        body = `<image width="${n(w)}" height="${n(h)}" href="${node.src}" preserveAspectRatio="none"/>`
        break
    }
    return `<g ${attrs}>${body}</g>`
  }
  const { width, height, background = '#ffffff' } = doc.canvas
  const bg =
    transparent || ['transparent', 'none'].includes(background)
      ? ''
      : `<rect width="${width}" height="${height}" fill="${background}" data-background="true"/>`
  const content = doc.elements.map(draw).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${defs.length ? '<defs>' + defs.join('') + '</defs>' : ''}${bg}${content}</svg>`
}
