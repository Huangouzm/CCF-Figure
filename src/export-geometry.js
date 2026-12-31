import { layout, render } from './engine/index.js'

export const PX_PER_MM = 96 / 25.4
const clean = (n) => Math.round(n * 1e6) / 1e6
const valid = (v) => Number.isFinite(v) && v > 0
const board = (d) => ({ x: 0, y: 0, w: d.canvas.width, h: d.canvas.height })
const expand = (b, p) => ({ x: b.x - p, y: b.y - p, w: b.w + p * 2, h: b.h + p * 2 })
const intersects = (a, b) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h

function intersection(a, b) {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y)
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y }
}

function envelope(items) {
  let x = Infinity,
    y = Infinity,
    right = -Infinity,
    bottom = -Infinity
  for (const b of items) {
    x = Math.min(x, b.x)
    y = Math.min(y, b.y)
    right = Math.max(right, b.x + b.w)
    bottom = Math.max(bottom, b.y + b.h)
  }
  return { x, y, w: right - x, h: bottom - y }
}

function ink(entry) {
  const { node, style: s, bounds } = entry
  const stroke = ['image', 'text', 'group'].includes(node.type) || s.stroke === 'none' ? 0 : s.strokeWidth
  const pad = node.type === 'arrow' ? Math.max(4, stroke * 2.1) : stroke / 2
  return expand(bounds, pad + (s.shadow ? 13 : 0))
}

// Preserve parents, transform hierarchy and unselected endpoint coordinates.
// Hiding unrelated branches before rendering avoids leaking their labels into SVG.
function isolate(doc, entries, included) {
  const keep = new Set(included)
  for (const id of included) {
    let parent = entries.get(id).parent
    while (parent && !keep.has(parent.id)) {
      keep.add(parent.id)
      parent = entries.get(parent.id).parent
    }
  }
  function copy(node) {
    if (!keep.has(node.id)) return { ...node, hidden: true }
    return node.children ? { ...node, children: node.children.map(copy) } : node
  }
  return { ...doc, elements: doc.elements.map(copy) }
}

export function exportRegion(doc, ids = [], options = {}, entries = layout(doc)) {
  const { scope = 'canvas', clip = true, rect } = options
  const canvas = board(doc)
  const selected = new Set(ids)
  const included = new Set()
  const boxes = []
  for (const [id, r] of entries) {
    if (r.hidden) continue
    if (scope === 'selection' && !selected.has(id) && !included.has(r.parent?.id)) continue
    included.add(id)
    if (r.node.type !== 'group' || selected.has(id)) boxes.push(ink(r))
  }
  let area
  if (scope === 'canvas') area = canvas
  else if (scope === 'custom') area = rect
  else if (scope === 'content' || scope === 'selection') {
    if (!boxes.length) throw Error('请先选择可见图元或切换到画板范围')
    area = expand(envelope(boxes), 2)
  } else throw Error('请选择有效的导出范围')
  if (!area || ![area.x, area.y].every(Number.isFinite) || ![area.w, area.h].every(valid)) {
    throw Error('区域坐标应为数值，宽和高须大于 0')
  }
  if (clip) area = intersection(area, canvas)
  if (![area.w, area.h].every(valid)) throw Error('区域在画板外，请调整范围或关闭画板裁剪')
  const items = [...included]
    .map((id) => entries.get(id))
    .filter((r) => r.node.type !== 'group' && intersects(ink(r), area))
  return { area, items, doc: scope === 'selection' ? isolate(doc, entries, included) : doc }
}

export function exportSize(area, options = {}) {
  const { format = 'svg', preset = 'original', dpi = 300, width } = options
  if (!['png', 'svg', 'pdf'].includes(format)) throw Error('请指定 SVG、PNG 或 PDF')
  const raster = format === 'png'
  if (raster && (!valid(dpi) || dpi > 2400)) throw Error('请设置 1–2400 dpi 的分辨率')
  const density = raster ? dpi / 96 : 1
  const presetWidth = { original: area.w, single: 85 * PX_PER_MM, double: 178 * PX_PER_MM }[preset]
  const w = preset === 'custom' ? width : presetWidth * density
  const h = (w * area.h) / area.w
  if (![w, h].every(valid)) throw Error('导出尺寸需大于 0')
  const outputWidth = raster ? Math.max(1, Math.round(w)) : clean(w)
  const outputHeight = raster ? Math.max(1, Math.round(h)) : clean(h)
  if (format === 'pdf' && (Math.max(w, h) > 19200 || Math.min(w, h) < 1)) {
    throw Error('PDF 每边需在 1 至 19200 px，请调整导出宽度')
  }
  if (raster && (Math.max(outputWidth, outputHeight) > 16384 || outputWidth * outputHeight > 64000000)) {
    throw Error('PNG 每边最多 16384 px，总计最多 6400 万像素。请减小宽度或降低分辨率')
  }
  if (format === 'svg' && (Math.max(w, h) > 1000000 || Math.min(w, h) < 0.001)) throw Error('请调整 SVG 尺寸')
  return {
    width: outputWidth,
    height: outputHeight,
    ptPerUnit: (w / density / area.w) * 0.75,
    mmWidth: w / density / PX_PER_MM,
  }
}

export function exportSVG(region, size, transparent = false) {
  const { doc, area } = region
  const { x, y, w, h } = area
  const svg = render(doc, { transparent })
  if (!x && !y && w === doc.canvas.width && h === doc.canvas.height && size.width === w && size.height === h)
    return svg
  const vb = [x, y, w, h].map(clean).join(' ')
  // Replace only the trusted root geometry emitted by engine/render.js.
  return svg
    .replace(
      /^<svg [^>]*>/,
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="${vb}" overflow="hidden">`,
    )
    .replace(
      /<rect width="[^"]+" height="[^"]+" fill="([^"]+)" data-background="true"\/>/,
      `<rect x="${clean(x)}" y="${clean(y)}" width="${clean(w)}" height="${clean(h)}" fill="$1" data-background="true"/>`,
    )
}

function canvasMeasurer() {
  const ctx = document.createElement('canvas').getContext('2d')
  const known = new Map()
  return {
    available(name) {
      if (known.has(name)) return known.get(name)
      if (/^(?:serif|sans-serif|monospace|system-ui|cursive|fantasy)$/i.test(name)) return true
      const probe = 'WWmmii00fgQ 123 — 论文图表'
      const present = ['monospace', 'serif', 'sans-serif'].some((base) => {
        ctx.font = '48px ' + base
        const fallback = ctx.measureText(probe).width
        ctx.font = '48px "' + name + '",' + base
        return Math.abs(ctx.measureText(probe).width - fallback) > 0.01
      })
      known.set(name, present)
      return present
    },
    width(text, s) {
      ctx.font = `${s.fontWeight} ${s.fontSize}px ${s.fontFamily}`
      return ctx.measureText(text).width
    },
  }
}

export function preflight(
  items,
  ptPerUnit,
  measure = canvasMeasurer(),
  { minFont = 6, minLine = 0.25 } = {},
) {
  const issues = []
  const fonts = new Set()
  function add(kind, entry, detail) {
    issues.push({ kind, id: entry.node.id, detail })
  }
  for (const r of items) {
    const { node, style: s, w, h } = r
    if (
      node.type !== 'text' &&
      node.type !== 'image' &&
      s.strokeWidth > 0 &&
      !['none', 'transparent'].includes(s.stroke) &&
      s.strokeWidth * ptPerUnit < minLine
    ) {
      add('细线', r, '描边不足 ' + minLine + ' pt')
    }
    if (!node.text) continue
    const font = s.fontFamily.split(',')[0].trim().replace(/^'|'$/g, '')
    if (!fonts.has(font) && !measure.available(font)) {
      add('字体', r, '未检测到首选字体 ' + font)
      fonts.add(font)
    }
    const pt = s.fontSize * ptPerUnit
    if (pt < minFont) add('小字', r, '字号约 ' + pt.toFixed(1) + ' pt')
    const lines = node.text.split(/\r\n?|\n/)
    if (
      (lines.length - 1) * s.fontSize * 1.25 + s.fontSize > h + 0.5 ||
      lines.some((line) => measure.width(line, s) > w + 0.5)
    ) {
      add('溢出', r, '文字可能超出图元边界')
    }
  }
  return issues
}

// Canvas PNG metadata normally advertises 96 dpi regardless of the target.
// Replace its pHYs chunk without decoding or resampling any pixel data.
export function pngDensity(bytes, dpi) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (view.getUint32(0) !== 0x89504e47 || view.getUint32(12) !== 0x49484452) throw Error('PNG 编码失败')
  const chunk = new Uint8Array(21)
  const data = new DataView(chunk.buffer)
  data.setUint32(0, 9)
  data.setUint32(4, 0x70485973)
  data.setUint32(8, Math.round(dpi / 0.0254))
  data.setUint32(12, Math.round(dpi / 0.0254))
  chunk[16] = 1
  let crc = -1
  for (const byte of chunk.subarray(4, 17)) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  data.setUint32(17, ~crc)
  const parts = [bytes.subarray(0, 33), chunk]
  for (let i = 33; i < bytes.length; ) {
    const next = i + 12 + view.getUint32(i)
    if (next > bytes.length) throw Error('PNG 数据损坏')
    if (view.getUint32(i + 4) !== 0x70485973) parts.push(bytes.subarray(i, next))
    i = next
  }
  return new Blob(parts, { type: 'image/png' })
}
