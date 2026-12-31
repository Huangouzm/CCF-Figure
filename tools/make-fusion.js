// Standalone teaching diagram. All samples and probabilities are illustrative.
import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { render, serialize } from '../src/engine/index.js'

const navy = '#162e48'
const gray = '#415b73'
const mint = '#087e76'
const paper = '#ffffff'
const rows = [
  {
    key: 'vision',
    title: 'Image',
    model: 'VisionEncoder',
    ink: mint,
    medium: '#56bcb0',
    pale: '#d8f3ec',
    lane: '#f0faf7',
  },
  {
    key: 'text',
    title: 'Text',
    model: 'TextEncoder',
    ink: '#6147b2',
    medium: '#a28adb',
    pale: '#e8e1ff',
    lane: '#f7f5ff',
  },
  {
    key: 'time',
    title: 'Motion',
    model: 'TimeEncoder',
    ink: '#b74820',
    medium: '#f08c57',
    pale: '#ffe2d2',
    lane: '#fff7f2',
  },
]
const group = (id, x, y, w, h, children) => ({ id, type: 'group', x, y, w, h, children })
const rect = (id, x, y, w, h, fill, radius = 0, stroke = 'none', strokeWidth = 2) => ({
  id,
  type: 'rect',
  x,
  y,
  w,
  h,
  style: { fill, radius, stroke, strokeWidth },
})
const circle = (id, x, y, r, fill, stroke = 'none', strokeWidth = 3) => ({
  id,
  type: 'ellipse',
  x: x - r,
  y: y - r,
  w: r * 2,
  h: r * 2,
  style: { fill, stroke, strokeWidth },
})
const text = (id, x, y, w, value, size = 25, color = navy, weight = 400, align = 'center') => ({
  id,
  type: 'text',
  x,
  y: y - size * 0.7,
  w,
  h: size * 1.4,
  text: value,
  style: { fontSize: size, fontWeight: weight, color, align },
})
const link = (id, from, to, head = true, stroke = gray, strokeWidth = 3) => ({
  id,
  type: 'arrow',
  from,
  to,
  fromAnchor: 'right',
  toAnchor: 'left',
  head,
  style: { stroke, strokeWidth },
})
const line = (id, points, stroke, strokeWidth = 3) => ({
  id,
  type: 'polyline',
  points,
  style: { stroke, strokeWidth },
})
const polygon = (id, points, fill) => ({ id, type: 'polygon', points, style: { fill, stroke: 'none' } })
const centers = [96, 270, 444]
const encoder = []
const decoder = [
  rect('fusion_band', 0, 12, 348, 516, '#f2f6fa', 16),
  rect('concatenation', 18, 22, 66, 496, paper, 10, '#a8bbcd'),
]
const inputs = {
  vision: [
    rect('frame', 22, 11, 152, 76, '#cff1eb', 7),
    circle('sun', 136, 32, 13, '#ffae48'),
    polygon(
      'ridge',
      [
        [22, 73],
        [67, 24],
        [99, 57],
        [116, 43],
        [174, 77],
        [174, 87],
        [22, 87],
      ],
      '#57b7ad',
    ),
    polygon(
      'hill',
      [
        [22, 59],
        [79, 76],
        [110, 57],
        [174, 72],
        [174, 87],
        [22, 87],
      ],
      mint,
    ),
    polygon(
      'trail',
      [
        [91, 87],
        [112, 75],
        [94, 69],
        [111, 65],
        [106, 69],
        [127, 75],
        [110, 87],
      ],
      paper,
    ),
  ],
  text: [
    rect('message', 18, 10, 160, 73, '#e8e1ff', 11),
    polygon(
      'tail',
      [
        [36, 78],
        [36, 95],
        [55, 78],
      ],
      '#e8e1ff',
    ),
    text('word_1', 21, 32, 154, 'On the', 23, '#4c368b'),
    text('word_2', 21, 60, 154, 'forest trail', 23, '#4c368b'),
  ],
  time: [
    ...[0, 1, 2].map((i) =>
      line(
        'grid_' + i,
        [
          [22, 22 + i * 28],
          [174, 22 + i * 28],
        ],
        '#ecd8cc',
        1.5,
      ),
    ),
    line(
      'signal',
      Array.from({ length: 77 }, (_, i) => [
        22 + i * 2,
        Math.round(51 + 20 * Math.sin(i * 0.33) + 11 * Math.cos(i * 0.66) + 4 * Math.sin(i * 1.51)),
      ]),
      '#c74f25',
      4,
    ),
  ],
}

const schemes = ['jade', 'iris', 'peach']
const styles = {}
for (const [i, r] of rows.entries()) {
  const { key, ink, medium, pale } = r,
    y = centers[i],
    colors = [pale, medium, ink]
  const prefix = key + '_'
  const source = prefix + 'input',
    token = prefix + 'tokenizer',
    model = prefix + 'encoder',
    vector = prefix + 'distiller'
  styles[schemes[i]] = {
    fill: pale,
    stroke: ink,
    strokeWidth: 2.5,
    radius: 10,
    fontWeight: 700,
    fontSize: 21,
  }
  encoder.push(
    rect(prefix + 'lane', 222, y - 72, 656, 144, r.lane, 14),
    group(source, 0, y - 72, 196, 144, [
      rect(prefix + 'frame', 0, 0, 196, 144, paper, 12, medium, 2),
      ...inputs[key],
      text(prefix + 'title', 0, 115, 196, r.title, 26, ink, 700),
    ]),
    { id: token, type: 'block', x: 252, y: y - 35, w: 184, h: 70, text: 'Tokenizer', styleRef: schemes[i] },
    group(model, 488, y - 52, 214, 104, [
      rect(prefix + 'box', 0, 0, 214, 104, paper, 12, ink, 2.5),
      text(prefix + 'encoder_label', 0, 34, 214, r.model, 23, navy, 700),
      ...Array.from({ length: 5 }, (_, j) =>
        rect(prefix + 'patch_' + j, 32 + j * 31, 63, 26, 21, colors[(i + j * 2) % 3], 4),
      ),
    ]),
    group(
      vector,
      762,
      y - 39,
      78,
      78,
      Array.from({ length: 9 }, (_, j) =>
        rect(
          prefix + 'feature_' + j,
          (j % 3) * 27,
          Math.floor(j / 3) * 27,
          24,
          24,
          colors[(j + Math.floor(j / 3) * (i + 1) + i) % 3],
          3,
        ),
      ),
    ),
    link('split_' + key, source, token),
    link('encode_' + key, token, model, false, ink),
    link('distill_' + key, model, vector),
  )
  decoder.push(
    link('pool_' + key, vector, prefix + 'embedding'),
    group(
      prefix + 'embedding',
      33,
      y - 57,
      36,
      114,
      Array.from({ length: 3 }, (_, j) =>
        rect(prefix + 'value_' + j, 0, j * 39, 36, 36, colors[(i + j + 2) % 3], 4),
      ),
    ),
    circle(prefix + 'unit', 162, y, 18, pale, ink, 3),
    circle(prefix + 'hidden', 298, y, 18, '#d7e4f1', gray, 3),
    circle('class_' + i, 435, y, 18, i === 0 ? navy : paper, navy, 3),
  )
  for (let j = 0; j < 3; j++) {
    decoder.push(
      link(prefix + 'project_' + j, prefix + 'value_' + j, prefix + 'unit', false, ink, 2.5),
      link(
        prefix + 'mix_' + j,
        prefix + 'unit',
        rows[j].key + '_hidden',
        true,
        i === j ? navy : '#8197ac',
        2.5,
      ),
      link(prefix + 'score_' + j, prefix + 'hidden', 'class_' + j, true, i === j ? navy : '#8197ac', 2.5),
    )
  }
  const prob = [0.72, 0.19, 0.09][i]
  decoder.push(
    group('prediction_' + i, 474, y - 57, 154, 114, [
      text('activity_' + i, 0, 21, 154, ['Walking', 'Running', 'Cycling'][i], 26, navy, 700, 'left'),
      rect('bar_' + i, 0, 49, 154, 16, '#e2eaf2', 5),
      rect('mass_' + i, 0, 49, Math.round(154 * prob), 16, i === 0 ? mint : '#7a91a9', 5),
      text('p_' + i, 0, 95, 154, prob.toFixed(2), 25, i === 0 ? mint : gray, 700, 'left'),
    ]),
  )
}
const doc = {
  version: '1.0',
  name: 'Fusion',
  meta: { demo: true },
  canvas: { width: 1600, height: 740, background: paper },
  theme: { fontFamily: 'Arial, sans-serif', fontSize: 25, color: navy },
  styles,
  elements: [
    ...[
      [32, 196, 'Inputs'],
      [254, 656, 'Modality encoders'],
      [940, 348, 'Feature fusion'],
      [1318, 250, 'Class scores'],
    ].map(([x, w, label], i) =>
      group('stage_' + i, x, 27, w, 58, [
        text('stage_title_' + i, 0, 23, w, label, 31, navy, 700),
        rect('stage_line_' + i, 0, 54, w, 4, '#89a3b7', 2),
      ]),
    ),
    { ...group('encoder', 32, 87, 878, 540, encoder), meta: { section: true } },
    { ...group('decoder', 940, 87, 628, 540, decoder), meta: { section: true } },
    text('caption_input', 32, 651, 196, 'One sample', 23, gray),
    text('caption_tokens', 270, 651, 212, 'Tokenization', 23, gray),
    text('caption_encode', 498, 651, 258, 'Feature learning', 23, gray),
    text('caption_map', 777, 651, 126, 'Features', 23, gray),
    text('caption_join', 920, 651, 142, 'Stack', 23, gray),
    text('caption_dense', 1065, 651, 215, 'Dense layers', 23, gray),
    text('caption_scores', 1318, 651, 250, 'Softmax', 23, gray),
    text(
      'note',
      32,
      709,
      1536,
      'Activity recognition with three input streams. Signals and probabilities are illustrative.',
      22,
      gray,
    ),
  ],
}
const svg = render(doc)
writeFileSync(new URL('../examples/fusion.sfig', import.meta.url), serialize(doc))
if (!process.argv.includes('--source-only')) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-gpu'] })
  try {
    const { width, height } = doc.canvas
    const page = await browser.newPage({ offline: true, viewport: { width, height } })
    await page.setContent('<style>body {margin:0}svg{display:block}</style>' + svg)
    await page.screenshot({ path: 'references/fusion.png' })
  } finally {
    await browser.close()
  }
}
