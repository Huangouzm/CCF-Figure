// Regenerate the three editable scientific examples. The numerical fixtures
// below are synthetic. No network access or extraction from reference images.
import { writeFileSync } from 'node:fs'
import { component } from '../src/science.js'
import { serialize, layout } from '../src/engine/index.js'

const ink = '#202C47',
  muted = '#52617B',
  violet = '#6252C1',
  pine = '#137D72'
const label = (id, x, y, w, h, text, fontSize = 18, color = ink, fontWeight = 400, align = 'center') => ({
  id,
  type: 'text',
  x,
  y,
  w,
  h,
  text,
  style: { color, fontSize, fontWeight, align },
})
const rect = (id, x, y, w, h, fill, stroke, radius = 12) => ({
  id,
  type: 'rect',
  x,
  y,
  w,
  h,
  style: { fill, stroke, radius, strokeWidth: 1.6 },
})
const edge = (from, to, attrs = {}) => ({
  id: from + '_' + to,
  type: 'arrow',
  from,
  to,
  fromAnchor: 'right',
  toAnchor: 'left',
  style: { stroke: '#465574', strokeWidth: 2.2 },
  ...attrs,
})
function page(name, caption, height) {
  return {
    version: '1.0',
    name,
    canvas: { width: 1200, height, background: '#FFFFFF' },
    elements: [
      label('title', 28, 16, 662, 58, name, 32, ink, 700, 'left'),
      label('note', 700, 16, 472, 58, caption, 19, muted, 400, 'right'),
      rect('rule', 28, 85, 1144, 2, '#DAE0EB', 'none', 0),
    ],
  }
}

function classifier() {
  const doc = page('Residual feature classifier', 'Illustrative architecture', 560)
  function center(kind, id, x, params) {
    const c = component(kind, params, id)
    return { ...c, x, y: 301 - c.h / 2 }
  }
  const block = (id, x, y, w, h, text, fill, color, radius = 10) => ({
    id,
    type: 'block',
    x,
    y,
    w,
    h,
    text,
    style: { fill, color, fontSize: 20, fontWeight: 700, radius, stroke: 'none' },
  })
  doc.elements.push(
    rect('extractor', 28, 112, 634, 374, '#F5F3FF', '#CBC4F0', 16),
    rect('head', 704, 112, 468, 374, '#EFFAF6', '#A4D9CB', 16),
    label('featureTitle', 40, 128, 610, 36, 'Residual block', 22, violet, 700),
    label('headTitle', 716, 128, 444, 36, 'Classification head', 22, pine, 700),
    center('tensor', 'input', 52, { rows: 6, cols: 6, depth: 6, cell: 15 }),
    block('conv', 225, 267, 122, 68, 'Conv × 2', violet, '#FFFFFF'),
    block('add', 385, 276, 50, 50, '+', violet, '#FFFFFF', 25),
    center('feature', 'maps', 476, { rows: 6, cols: 6, depth: 6, cell: 17 }),
    center('vector', 'pool', 750, { cols: 6, cell: 25, vertical: true }),
    center('network', 'mlp', 832, { layers: '6,5,4,3', gap: 66, cell: 25 }),
    edge('input', 'conv'),
    edge('conv', 'add'),
    edge('add', 'maps'),
    edge('input', 'add', {
      fromAnchor: 'top',
      toAnchor: 'top',
      points: [
        [121, 203],
        [410, 203],
      ],
    }),
    label('skip', 194, 170, 135, 28, 'Identity', 17, muted),
    edge('maps', 'pool'),
    edge('pool', 'mlp'),
    label('inLabel', 38, 424, 166, 38, '6 × 6 × 6 input', 17, ink, 700),
    label('convLabel', 209, 424, 154, 38, '3 × 3 kernels', 17, ink, 700),
    label('outLabel', 463, 424, 174, 38, 'Feature maps', 17, ink, 700),
    label('poolLabel', 710, 424, 106, 38, 'Avg. pool', 17, ink, 700),
    label('mlpLabel', 820, 424, 330, 38, 'Fully connected layers', 17, ink, 700),
    label(
      'caption',
      28,
      500,
      1144,
      45,
      'Spatial averaging maps six feature channels to a six-dimensional vector before classification.',
      18,
      muted,
    ),
  )
  return doc
}

function forecast() {
  const doc = page('Multivariate forecasts', 'Synthetic data   /   24 hourly steps', 816)
  const series = [
    ['Air temperature (°C)', 19, 5.2, 0, 0.65],
    ['Relative humidity (%)', 60, -14, 1, 3.5],
    ['Wind speed (m/s)', 5, 2.1, 5, 0.75],
    ['Power demand (kW)', 33, 8.3, 9, 2.1],
  ]
  series.forEach(([title, mean, amp, phase, noise], j) => {
    const rows = ['Hour,Reference,Forecast']
    for (let i = 1; i <= 24; i++) {
      const x = ((i + phase) * Math.PI) / 12
      const base = mean + amp * (Math.sin(x - 1.75) + 0.18 * Math.cos(2 * x + 0.6))
      const truth = base + noise * (Math.sin(i * 2.6 + j) + 0.3 * Math.cos(x * 7))
      const pred = base + noise * 0.93 * Math.cos(i * 0.72 + 2 * j) - noise * 0.36
      rows.push([i, truth.toFixed(2), pred.toFixed(2)].join(','))
    }
    const letter = 'abcd'[j]
    doc.elements.push({
      ...component(
        'series',
        {
          title: '(' + letter + ')  ' + title,
          width: 551,
          height: 326,
          data: rows.join('\n'),
          demo: true,
        },
        'series_' + letter,
      ),
      x: 28 + (j % 2) * 592,
      y: 108 + Math.floor(j / 2) * 356,
    })
  })
  return doc
}

function ablation() {
  const doc = page('Ablation by forecast horizon', 'Synthetic errors   /   Lower is better', 572)
  const mse =
    'Variant,H = 24,H = 48,H = 96\nNo gate,0.34,0.42,0.5\nNo skip,0.32,0.37,0.46\nNo norm,0.3,0.35,0.41\nFull,0.23,0.29,0.36'
  const mae =
    'Variant,H = 24,H = 48,H = 96\nNo gate,0.42,0.49,0.56\nNo skip,0.38,0.45,0.51\nNo norm,0.36,0.39,0.44\nFull,0.31,0.35,0.41'
  doc.elements.push(
    {
      ...component(
        'bar',
        { title: '(a)  Mean squared error', width: 575, height: 370, data: mse, demo: true },
        'mse',
      ),
      x: 28,
      y: 113,
    },
    {
      ...component(
        'heatmap',
        { title: '(b)  Mean absolute error', width: 535, height: 370, data: mae, demo: true },
        'mae',
      ),
      x: 637,
      y: 113,
    },
    label(
      'caption',
      28,
      502,
      1144,
      44,
      'Each variant removes one module from the full model. H denotes the number of forecast steps.',
      18,
      muted,
    ),
  )
  return doc
}

for (const [name, doc] of Object.entries({
  network: classifier(),
  forecast: forecast(),
  ablation: ablation(),
})) {
  const entries = layout(doc)
  for (const { node, bounds: b } of entries.values()) {
    if (b.x < 0 || b.y < 0 || b.x + b.w > doc.canvas.width || b.y + b.h > doc.canvas.height)
      throw Error('Outside canvas: ' + node.id)
  }
  writeFileSync('examples/' + name + '.sfig', serialize(doc))
  console.log(name, entries.size, 'elements')
}
