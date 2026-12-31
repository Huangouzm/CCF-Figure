import test from 'node:test'
import assert from 'node:assert/strict'
import { crc32 } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { layout, parse, render, serialize } from '../src/engine/index.js'
import { exportRegion, exportSize, exportSVG, preflight, pngDensity } from '../src/export-geometry.js'
import { createPDF, pdfTypesetter } from '../src/export-pdf.js'

const sample = (key) => parse(readFileSync(new URL('../examples/' + key + '.sfig', import.meta.url), 'utf8'))
const documentWith = (...elements) => ({ version: '1.0', canvas: { width: 500, height: 240 }, elements })
const rect = { id: 'a', type: 'rect', x: 20, y: 40, w: 60, h: 40 }
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.0001, `${a} ≠ ${b}`)

test('all examples preserve preview SVG, native marks and labels supported by the bundled PDF fonts', () => {
  const runs = pdfTypesetter(createPDF({ width: 360, height: 140 }))
  for (const key of [
    'fusion',
    'attention',
    'branches',
    'network',
    'forecast',
    'ablation',
    'transformer',
    'transformer-attention',
  ]) {
    const doc = sample(key)
    const region = exportRegion(doc)
    const svg = exportSVG(region, exportSize(region.area))
    assert.equal(svg, render(doc))
    assert.match(svg, /<text /)
    assert.match(svg, /<rect /)
    assert.match(svg, /<polyline /)
    assert.doesNotMatch(svg, /<image /)
    for (const { node, style } of region.items) {
      if (!node.text) continue
      const weight = style.fontWeight === 'bold' || +style.fontWeight >= 600 ? 'bold' : 'normal'
      for (const line of node.text.split(/\r\n?|\n/)) {
        const text = runs(line, weight, node.id)
          .map((run) => run.text)
          .join('')
        assert.equal(text, line.replaceAll('\t', ' '), key + ': ' + node.id)
      }
    }
  }
})

test('selection exports omit unrelated content and keep ancestors and external anchor geometry', () => {
  const doc = documentWith(
    {
      type: 'group',
      id: 'g',
      x: 10,
      y: 5,
      rotation: 15,
      children: [rect, { type: 'text', id: 't', text: 'private', x: 110, y: 200 }],
    },
    { type: 'block', id: 'b', x: 210, y: 40, text: 'secret' },
    { type: 'arrow', id: 'edge', from: 'a', to: 'b' },
  )
  const snapshot = serialize(doc)
  const region = exportRegion(doc, ['a', 'edge'], { scope: 'selection' })
  const svg = exportSVG(region, exportSize(region.area), true)
  assert.match(svg, /data-id="g"/)
  assert.match(svg, /data-id="a"/)
  assert.match(svg, /data-id="edge"/)
  assert.doesNotMatch(svg, /private|secret|data-background/)
  assert.deepEqual(layout(region.doc).get('edge').points, layout(doc).get('edge').points)
  assert.equal(serialize(doc), snapshot)
  const grouped = exportRegion(doc, ['g'], { scope: 'selection' })
  assert.match(exportSVG(grouped, exportSize(grouped.area)), /private/)
  assert.throws(() => exportRegion(doc, [], { scope: 'selection' }), /可见图元/)
})

test('custom rectangle, optional clipping and bound fitting control the shared viewBox', () => {
  const d = documentWith(rect)
  const options = { scope: 'custom', rect: { x: -100, y: 10, w: 300, h: 320 } }
  const clipped = exportRegion(d, [], options)
  assert.deepEqual(clipped.area, { x: 0, y: 10, w: 200, h: 230 })
  const unclipped = exportRegion(d, [], { ...options, clip: false })
  assert.deepEqual(unclipped.area, options.rect)
  const resized = exportSVG(unclipped, exportSize(unclipped.area, { preset: 'custom', width: 600 }))
  assert.match(resized, /width="600" height="640" viewBox="-100 10 300 320" overflow="hidden"/)
  assert.match(resized, /x="-100" y="10" width="300" height="320" fill="#ffffff" data-background/)
  assert.deepEqual(exportRegion(d, [], { scope: 'content' }).area, { x: 17.25, y: 37.25, w: 65.5, h: 45.5 })
  assert.throws(
    () => exportRegion(d, [], { scope: 'custom', rect: { x: 501, y: 10, w: 60, h: 30 } }),
    /画板外/,
  )
  assert.throws(
    () => exportRegion(d, [], { scope: 'custom', rect: { x: 10, y: 10, w: -1, h: 30 } }),
    /宽和高/,
  )
})

test('column presets, PDF page points and PNG density preserve aspect and physical size', () => {
  const area = { w: 960, h: 480 }
  for (const [preset, mm] of [
    ['single', 85],
    ['double', 178],
  ]) {
    const size = exportSize(area, { format: 'pdf', preset })
    const page = createPDF(size).internal.pageSize
    near(page.getWidth(), (mm * 72) / 25.4)
    near(page.getHeight(), (mm * 36) / 25.4)
    near(size.ptPerUnit, (mm * 72) / 25.4 / 960)
    const raster = exportSize(area, { format: 'png', preset, dpi: 600 })
    assert.equal(raster.width, Math.round((mm * 600) / 25.4))
    assert.equal(raster.height, Math.round((mm * 300) / 25.4))
    near(raster.ptPerUnit, size.ptPerUnit)
  }
  assert.equal(exportSize(area, { format: 'png' }).width, 3000)
  assert.equal(exportSize(area, { format: 'png', preset: 'custom', width: 1234 }).height, 617)
  assert.throws(() => exportSize(area, { format: 'png', preset: 'custom', width: 15000 }), /6400/)
  assert.throws(() => exportSize(area, { format: 'pdf', preset: 'custom', width: 24000 }), /19200/)
})

test('PNG metadata updates preserve image payload and contain a valid CRC', async () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  const first = new Uint8Array(await pngDensity(png, 300).arrayBuffer())
  const final = Buffer.from(await pngDensity(first, 600).arrayBuffer())
  assert.equal(final.length, png.length + 21)
  assert.equal(final.toString('ascii', 37, 41), 'pHYs')
  assert.equal(final.readUInt32BE(41), Math.round(600 / 0.0254))
  assert.equal(final.readUInt32BE(45), Math.round(600 / 0.0254))
  assert.equal(final[49], 1)
  assert.equal(final.readUInt32BE(50), crc32(final.subarray(37, 50)))
  assert.deepEqual(final.subarray(54), png.subarray(33))
})

test('preflight reports small final print sizes, thin strokes, overflowing and unavailable type', () => {
  const doc = documentWith(
    { id: 't', type: 'text', text: 'long text', w: 12, h: 7, style: { fontFamily: 'Unknown', fontSize: 12 } },
    { ...rect, style: { strokeWidth: 0.4 } },
  )
  const { items } = exportRegion(doc)
  const issues = preflight(items, 0.3, { available: () => false, width: () => 100 })
  assert.deepEqual(
    issues.map((i) => i.kind),
    ['字体', '小字', '溢出', '细线'],
  )
  assert.deepEqual(
    issues.map((i) => i.id),
    ['t', 't', 't', 'a'],
  )
})

test('PDF fonts cover native scholarly labels and fail explicitly for unavailable glyphs', () => {
  const pdf = createPDF({ width: 360, height: 140 })
  const runs = pdfTypesetter(pdf)
  for (const weight of ['normal', 'bold']) {
    const [run] = runs('QKᵀ / √d  ×  α β σ', weight, 'title')
    assert.equal(run.text, 'QKᵀ / √d  ×  α β σ')
    pdf.setFont(run.font.family, run.font.weight)
    pdf.text(run.text, 10, weight === 'bold' ? 20 : 40)
  }
  assert.throws(() => runs('中文', 'normal', 'heading'), /heading.*字形/)
  const encoded = Buffer.from(pdf.output('arraybuffer')).toString('latin1')
  assert.match(encoded, /\/FontFile2/)
  assert.match(encoded, /\/ToUnicode/)
  assert.doesNotMatch(encoded, /\/Subtype \/Image/)
})
