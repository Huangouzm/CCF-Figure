// Component parameters stay in group.meta. Every visible mark is a normal SFig
// child, so readers that do not understand the parameters still render it.
const ink = '#202C47',
  muted = '#52617B',
  grid = '#DAE0EB'
const palette = ['#6150C8', '#008576', '#D3691F', '#2165B8', '#AD4384', '#548431', '#96542B', '#485270']
const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/
const ok = (condition, message) => {
  if (!condition) throw Error(message)
}
const numeric = (value) =>
  decimal.test(value) &&
  Number.isFinite(Number(value)) &&
  (Number(value) !== 0 || !/[1-9]/.test(value.split(/[Ee]/)[0]))
const range = (n) => Array.from({ length: n }, (_, i) => i)
const round = (v) => Math.round(v * 1000) / 1000
const sum = (values) => values.reduce((a, b) => a + b, 0)

function fields(line, delimiter, row) {
  const cells = []
  let field = '',
    quoted = false,
    closed = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (quoted) {
      if (c !== '"') field += c
      else if (line[i + 1] === '"') {
        field += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (c === delimiter) {
      cells.push(field.trim())
      field = ''
      closed = false
    } else if (c === '"' && !closed && !field.trim()) {
      quoted = true
    } else {
      ok(c !== '"' && (!closed || !c.trim()), '数据第 ' + row + ' 行引号位置错误')
      field += c
    }
  }
  ok(!quoted, '数据第 ' + row + ' 行引号未闭合，单元格请勿换行')
  cells.push(field.trim())
  return cells
}

// Header is mandatory. Keep column zero as written, including leading zeroes.
export function parseData(csv) {
  ok(typeof csv === 'string' && csv.length <= 2_000_000, '请提供不超过 200 万字符的 CSV 或 TSV')
  const lines = csv.replace(/^\uFEFF/, '').split(/\r\n?|\n/)
  while (lines.length && !lines.at(-1).trim()) lines.pop()
  ok(lines.length >= 2, '请提供表头和至少一行数据')
  const delimiter = lines[0].includes('\t') ? '\t' : ','
  const headers = fields(lines[0], delimiter, 1)
  ok(
    headers.length >= 2 && headers.every(Boolean) && !headers.every(numeric),
    '首行请写横轴名和至少一个非空系列名',
  )
  ok(new Set(headers).size === headers.length, '请使用互不相同的列名')
  const rows = lines.slice(1).map((line, i) => {
    const row = fields(line, delimiter, i + 2)
    ok(row.length === headers.length, '数据第 ' + (i + 2) + ' 行应有 ' + headers.length + ' 列')
    ok(row[0], '数据第 ' + (i + 2) + ' 行缺少横轴值')
    for (let j = 1; j < row.length; j++) {
      ok(numeric(row[j]), '数据第 ' + (i + 2) + ' 行第 ' + (j + 1) + ' 列请填写有限数值')
      row[j] = Number(row[j])
    }
    return row
  })
  return { headers, rows }
}

const curves =
  'Time,Observed,Forecast\n0,2.5,2.2\n1,3.2,3.1\n2,3.8,3.6\n3,2.6,2.4\n4,2.1,2.3\n5,2.8,2.8\n6,3.9,3.6\n7,3.3,3.5'
const matrix =
  'Query,K1,K2,K3,K4,K5\nQ1,0.55,0.18,0.12,0.1,0.05\nQ2,0.08,0.19,0.52,0.16,0.05\nQ3,0.21,0.13,0.05,0.48,0.13\nQ4,0.08,0.09,0.64,0.08,0.11\nQ5,0.09,0.12,0.07,0.27,0.45'
const signal =
  'Time,Signal\n' +
  range(40)
    .map((i) => i + ',' + (2 + 0.8 * Math.sin(i * 0.46) + 0.22 * Math.cos(i * 1.71)).toFixed(2))
    .join('\n')
const graph = (label, title, data, extras = {}) => ({
  label,
  defaults: { title, width: 540, height: 328, data, demo: true, ...extras },
})
export const catalog = {
  tensor: { label: 'Tensor 张量', defaults: { rows: 5, cols: 6, depth: 4, cell: 24 } },
  feature: { label: '三维特征图', defaults: { rows: 5, cols: 6, depth: 4, cell: 24 } },
  network: { label: '神经网络', defaults: { layers: '3,5,4,2', gap: 72, cell: 28 } },
  embedding: { label: 'Embedding 嵌入', defaults: { tokens: 'Input,Patch,Token', cols: 8, cell: 24 } },
  vector: { label: '向量', defaults: { cols: 10, cell: 24, vertical: false } },
  attention: graph('注意力矩阵', 'Attention', matrix, { annotate: true }),
  series: graph('时间序列', 'Time series', signal),
  patch: graph('Patch 分块', 'Patches', signal, { step: 8 }),
  samples: graph('采样点', 'Sampling', signal, { step: 4 }),
  panels: { label: '多子图与编号', defaults: { rows: 1, cols: 2, width: 600, height: 240, start: 1 } },
  bar: graph('柱状图', 'Ablation', 'Variant,Set A,Set B\nBase,0.4,0.36\n+ Gate,0.33,0.29\nFull,0.28,0.23'),
  line: graph('折线图', 'Forecast', curves),
  scatter: graph(
    '散点图',
    'Scatter',
    'Input,A,B\n1.2,2.6,3.1\n1.5,3.1,2.6\n2.7,3.6,3.2\n3.4,3.9,4.3\n4,4.8,4.5',
  ),
  heatmap: graph('热力图', 'Heatmap', 'Metric,A,B,C,D\nRun 1,2,5,6,3\nRun 2,4,8,9,5\nRun 3,5,1,4,2', {
    annotate: true,
  }),
}
export const paramLabels = {
  rows: '行数',
  cols: '列数 / 维数',
  depth: '深度 / 通道',
  cell: '单元尺寸',
  tokens: '词元（逗号分隔）',
  layers: '每层节点数（逗号分隔）',
  gap: '层间距',
  vertical: '竖向',
  step: '步长 / 每块点数',
  start: '起始编号（1 对应 a）',
  title: '标题',
  width: '宽度',
  height: '高度',
  data: '数据（首行为表头）',
  demo: '标记为示意数据',
  annotate: '显示数值',
}

const limits = {
  rows: [1, 32],
  cols: [1, 32],
  depth: [1, 20],
  cell: [8, 80],
  gap: [20, 400],
  start: [1, 26],
  step: [1, 5000],
  width: [300, 6000],
  height: [180, 6000],
}
function options(kind, supplied) {
  ok(Object.hasOwn(catalog, kind), '未知组件类型')
  ok(supplied && typeof supplied === 'object' && !Array.isArray(supplied), '组件参数必须是对象')
  const { defaults } = catalog[kind]
  const p = { ...defaults, ...supplied }
  for (const [k, v] of Object.entries(p)) {
    ok(Object.hasOwn(defaults, k), '未知组件参数 ' + k)
    ok(typeof v === typeof defaults[k], '请检查参数类型 ' + paramLabels[k])
    if (typeof v === 'number') {
      const [min, max] = limits[k]
      ok(
        Number.isInteger(v) && v >= min && v <= max,
        paramLabels[k] + ' 应为 ' + min + ' 至 ' + max + ' 的整数',
      )
    }
    if (typeof v === 'string' && k !== 'data')
      ok(v.length <= 256 && !/[\r\n]/.test(v), paramLabels[k] + ' 请输入 256 字内单行文字')
  }
  if ('data' in p && !p.demo) {
    const data = parseData(p.data)
    ok(
      !Object.values(catalog).some(
        (c) =>
          c.defaults.data && JSON.stringify(parseData(c.defaults.data).rows) === JSON.stringify(data.rows),
      ),
      '内置数值为示意数据，请先替换数据或保留示意标记',
    )
  }
  return p
}

function shade(hex, fraction) {
  const intensity = Math.max(0, Math.min(1, fraction))
  return (
    '#' +
    [1, 3, 5]
      .map((i) =>
        Math.round(255 * (1 - intensity) + parseInt(hex.slice(i, i + 2), 16) * intensity)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
const estimate = (s) => sum(Array.from(s, (c) => (/[\u0000-\u007f]/.test(c) ? 0.6 : 1)))

// Native SFig primitives. Keys do not depend on the random order of insertion.
function pen(group) {
  const add = (key, type, attrs, style) => {
    const id = group.id + '_' + key
    group.children.push({ id, type, ...attrs, style })
  }
  function box(key, x, y, w, h, fill, stroke = 'none', radius = 0, strokeWidth = 1.5, type = 'rect') {
    add(
      key,
      type,
      { x: round(x), y: round(y), w: round(w), h: round(h) },
      { fill, stroke, radius, strokeWidth },
    )
  }
  function label(key, text, x, y, w, h, size = 16, color = ink, fontWeight = 400, align = 'center') {
    if (!text) return
    const fontSize = Math.min(size, Math.floor(w / estimate(text)), Math.floor(h * 0.8))
    ok(fontSize >= 9, '文字 “' + text.slice(0, 24) + '” 太长，请简写或增大组件尺寸')
    add(
      key,
      'text',
      { text, x: round(x), y: round(y), w: round(w), h: round(h) },
      { fontSize, color, fontWeight, align },
    )
  }
  function line(key, points, stroke, strokeWidth = 1.5, fill = 'none', dash) {
    const x = Math.min(...points.map((p) => p[0])),
      y = Math.min(...points.map((p) => p[1]))
    add(
      key,
      fill === 'none' ? 'polyline' : 'polygon',
      { x: round(x), y: round(y), points: points.map(([a, b]) => [round(a - x), round(b - y)]) },
      { stroke, strokeWidth, fill, ...(dash ? { dash } : {}) },
    )
  }
  return { box, label, line }
}

function volume(g, p, stack) {
  const { rows, cols, depth, cell } = p
  const { box, line } = pen(g)
  const dx = Math.round(cell * 0.55),
    dy = Math.round(cell * 0.39)
  const depthOffset = stack ? depth - 1 : depth
  const w = cols * cell,
    h = rows * cell,
    x = dx * depthOffset,
    y = dy * depthOffset
  g.w = w + x
  g.h = h + y
  if (stack) {
    for (let i = depth - 1; i > 0; i--) {
      box('map' + i, dx * i, y - dy * i, w, h, shade(palette[0], 0.12 + (0.52 * i) / depth), palette[0], 3)
    }
  } else {
    line(
      'top',
      [
        [0, y],
        [x, 0],
        [x + w, 0],
        [w, y],
      ],
      palette[0],
      1.5,
      '#F1EFFF',
    )
    line(
      'right',
      [
        [w, y],
        [w + x, 0],
        [w + x, h],
        [w, h + y],
      ],
      palette[0],
      1.5,
      '#B4ACEC',
    )
    for (let i = 1; i < depth; i++) {
      line(
        'plane' + i,
        [
          [dx * i, y - dy * i],
          [w + dx * i, y - dy * i],
          [w + dx * i, y - dy * i + h],
        ],
        '#9084D5',
        1,
      )
    }
  }
  box('face', 0, y, w, h, '#F7F6FF', palette[0], stack ? 3 : 0)
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const strength = stack ? 0.12 + (0.7 * ((j * 5 + i * 3 + i * j) % 9)) / 9 : 0.23
      box(
        'c' + j + '_' + i,
        i * cell + 1,
        y + j * cell + 1,
        cell - 2,
        cell - 2,
        shade(palette[0], strength),
        'none',
        1,
      )
    }
}

function network(g, p) {
  const layers = p.layers.split(/[,，]/).map((v) => v.trim())
  ok(
    layers.length >= 2 && layers.length <= 10 && layers.every((x) => /^\d+$/.test(x) && +x >= 1 && +x <= 20),
    '请用逗号分隔 2 到 10 层，每层 1 到 20 个节点',
  )
  const { box, line } = pen(g)
  const size = p.cell,
    pitch = p.gap + size,
    stride = size * 1.55
  g.w = size + pitch * (layers.length - 1)
  g.h = round((Math.max(...layers) - 1) * stride + size)
  const points = layers.map((n, i) =>
    range(+n).map((j) => [size / 2 + pitch * i, g.h / 2 + (j - (n - 1) / 2) * stride]),
  )
  points.slice(1).forEach((layer, i) =>
    layer.forEach((b, j) =>
      points[i].forEach((a, k) => {
        line('w' + i + '_' + k + '_' + j, [a, b], '#AAB5CA', 1.3)
      }),
    ),
  )
  points.forEach((layer, i) =>
    layer.forEach(([x, y], j) => {
      const color = i === 0 ? palette[3] : i === layers.length - 1 ? palette[1] : palette[0]
      box(
        'n' + i + '_' + j,
        x - size / 2,
        y - size / 2,
        size,
        size,
        shade(color, 0.2),
        color,
        0,
        1.9,
        'ellipse',
      )
    }),
  )
}

function embedding(g, p) {
  const { box, label } = pen(g)
  const words = p.tokens?.split(/[,，]/).map((s) => s.trim())
  if (words) ok(words.length <= 32 && words.every(Boolean), '请用逗号分隔 1 到 32 个非空词元')
  const left = words ? Math.max(80, ...words.map((s) => 16 * estimate(s) + 12)) : 0
  const rows = words?.length ?? (p.vertical ? p.cols : 1),
    cols = p.vertical ? 1 : p.cols
  g.w = round(left + cols * p.cell)
  g.h = rows * p.cell
  for (let j = 0; j < rows; j++) {
    if (words) label('word' + j, words[j], 0, j * p.cell, left - 10, p.cell, 16, ink, 400, 'right')
    for (let i = 0; i < cols; i++) {
      const c = words ? palette[j % palette.length] : palette[1]
      box(
        'v' + j + '_' + i,
        left + p.cell * i + 1,
        j * p.cell + 1,
        p.cell - 2,
        p.cell - 2,
        shade(c, 0.2 + (0.7 * ((i * 3 + j * 5) % 7)) / 6),
        'none',
        2,
      )
    }
  }
}

function panels(g, p) {
  g.w = p.width
  g.h = p.height
  const w = (p.width + 16) / p.cols - 16,
    h = (p.height + 16) / p.rows - 16
  ok(w >= 80 && h >= 70, '每个子图至少宽 80、高 70，请增大尺寸或减少子图数量')
  ok(p.start + p.rows * p.cols - 1 <= 26, '最后一个子图的编号不能超过 z')
  for (let i = 0; i < p.rows * p.cols; i++) {
    const name = '(' + String.fromCharCode(96 + p.start + i) + ')'
    const panel = {
      id: g.id + '_p' + i,
      type: 'group',
      name,
      x: round((i % p.cols) * (w + 16)),
      y: round(Math.floor(i / p.cols) * (h + 16)),
      w: round(w),
      h: round(h),
      children: [],
    }
    const { box, label } = pen(panel)
    box('frame', 0, 0, w, h - 30, 'none', '#BCC7DB', 4)
    label('label', name, 0, h - 26, w, 26, 18, ink, 700)
    g.children.push(panel)
  }
}

function colorScale(values) {
  let min = Infinity,
    max = -Infinity
  for (const v of values) {
    min = Math.min(v, min)
    max = Math.max(v, max)
  }
  ok(Number.isFinite(max - min), '数值跨度过大，请统一量纲后重试')
  return { min, max, ratio: (v) => (min === max ? 0.5 : (v - min) / (max - min)) }
}
const format = (v, n = 4) => String(Number(v.toPrecision(n)))

function heatmap(g, p, headers, rows) {
  const { box, label } = pen(g)
  const left = Math.max(66, Math.min(g.w * 0.3, Math.max(...rows.map((r) => estimate(r[0]))) * 15 + 12))
  const top = 72,
    w = (g.w - left - 4) / (headers.length - 1),
    h = (g.h - top - 34) / rows.length
  ok(w >= 10 && h >= 12, '热力图单元格过小，请调大尺寸或减少矩阵行列数')
  const { min, max, ratio } = colorScale(rows.flatMap((r) => r.slice(1)))
  label('key', headers[0], 2, top - 28, left - 10, 24, 15, muted, 700, 'right')
  headers.slice(1).forEach((s, i) => label('column' + i, s, left + w * i, top - 28, w, 24, 15, ink, 700))
  rows.forEach(([key, ...values], j) => {
    label('row' + j, key, 2, top + h * j, left - 10, h, 15, ink, 400, 'right')
    values.forEach((v, i) => {
      const depth = 0.08 + ratio(v) * 0.92,
        x = left + w * i,
        y = top + h * j
      box('tile' + j + '_' + i, x + 1, y + 1, w - 2, h - 2, shade(palette[0], depth), 'none', 2)
      if (p.annotate)
        label('value' + j + '_' + i, format(v), x + 2, y, w - 4, h, 15, depth > 0.66 ? '#ffffff' : ink, 700)
    })
  })
  const stripWidth = Math.min(g.w - 130, 194)
  const start = (g.w - stripWidth) / 2
  for (let i = 0; i < 32; i++)
    box(
      'bin' + i,
      start + (stripWidth * i) / 32,
      g.h - 21,
      stripWidth / 32 + 0.05,
      10,
      shade(palette[0], min === max ? 0.54 : 0.08 + (0.92 * i) / 31),
    )
  label('min', format(min), 0, g.h - 31, start - 7, 30, 14, muted, 400, 'right')
  label('max', format(max), start + stripWidth + 7, g.h - 31, start - 7, 30, 14, muted, 400, 'left')
}

// Axis labels must remain distinct after rounding. Expand constant domains.
function axis(values, zero, count) {
  let { min, max } = colorScale(values)
  if (zero) {
    min = Math.min(min, 0)
    max = Math.max(max, 0)
  }
  if (min === max) {
    const padding = Math.abs(min) * 0.1 || 1
    min -= padding
    max += padding
  }
  const raw = (max - min) / count,
    magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((v) => v * magnitude >= raw) * magnitude
  const first = Math.floor(min / step),
    last = Math.ceil(max / step)
  ok(
    Number.isFinite(first) &&
      Number.isFinite(last) &&
      last > first &&
      last - first <= 12 &&
      Number.isFinite(first * step) &&
      Number.isFinite(last * step),
    '数值精度超出绘图范围，请先平移或缩放数据',
  )
  const ticks = range(last - first + 1).map((i) => (first + i) * step)
  let labels
  for (let digits = 4; digits <= 15; digits++) {
    labels = ticks.map((t) => format(t, digits))
    if (new Set(labels).size === ticks.length) break
  }
  ok(new Set(labels).size === ticks.length, '刻度分辨率不足，请先平移或缩放数据')
  return { ticks, labels, ratio: (v) => (v / step - first) / (last - first) }
}

function plot(g, p, kind, headers, rows) {
  const { box, label, line } = pen(g)
  const bar = kind === 'bar',
    scatter = kind === 'scatter',
    patches = kind === 'patch'
  const labels = rows.map((r) => r[0]),
    series = headers.slice(1),
    n = series.length
  if (!bar)
    ok(
      labels.every((x) => !decimal.test(x) || numeric(x)),
      '横轴值超出有限数值范围',
    )
  const continuous = !bar && labels.every(numeric)
  ok(!scatter || continuous, '散点图第一列应为数值')
  ok(bar || scatter || rows.length >= 2, '绘制曲线至少需要两行数据')
  ok(n <= palette.length, '每张图最多支持 ' + palette.length + ' 个系列')
  const cols = Math.min(
    n,
    Math.max(1, Math.floor((g.w - 16) / Math.max(106, ...series.map((s) => estimate(s) * 15 + 42)))),
  )
  const legendWidth = Math.min((g.w - 16) / cols, Math.max(126, ...series.map((s) => estimate(s) * 15 + 44)))
  const top = 48 + Math.ceil(n / cols) * 24,
    bottom = g.h - 58
  ok(bottom - top >= 60, '图例或标题占用空间过多，请增加高度、精简系列名或减小系列数')
  const y = axis(
    rows.flatMap((r) => r.slice(1)),
    bar,
    Math.min(6, Math.max(2, Math.floor((bottom - top) / 44))),
  )
  const left = Math.max(50, ...y.labels.map((s) => estimate(s) * 15 + 14))
  const right = g.w - 36
  const width = right - left
  ok(width >= 120, '纵轴标签过宽，请增加宽度')
  const x = continuous
    ? axis(labels.map(Number), false, Math.max(2, Math.min(7, Math.floor(width / 80))))
    : null
  const px = (i) =>
    left + width * (x ? x.ratio(Number(labels[i])) : bar ? (i + 0.5) / rows.length : i / (rows.length - 1))
  const py = (v) => bottom - (bottom - top) * y.ratio(v)
  if (patches || kind === 'samples') {
    ok(
      !continuous || labels.every((v, i) => !i || Number(v) > Number(labels[i - 1])),
      '分块和采样的数值横轴请严格递增',
    )
  }
  if (patches) {
    for (let i = 0; i < rows.length; i += p.step) {
      const a = i ? (px(i - 1) + px(i)) / 2 : px(i)
      const b = i + p.step >= rows.length ? px(rows.length - 1) : (px(i + p.step - 1) + px(i + p.step)) / 2
      ok(b - a >= 0.01, '分块宽度过小，请增大步长')
      box('patch' + i, a, top, b - a, bottom - top, shade(palette[(i / p.step) % 2], 0.105))
      if (i)
        line(
          'split' + i,
          [
            [a, top],
            [a, bottom],
          ],
          '#9BACC3',
          1.5,
          'none',
          [4, 4],
        )
    }
  }
  series.forEach((name, k) => {
    const a = 8 + (k % cols) * legendWidth,
      b = 34 + 24 * Math.floor(k / cols)
    if (bar) box('key' + k, a, b + 5, 22, 13, palette[k], 'none', 2)
    else if (scatter) box('key' + k, a + 6, b + 6, 10, 10, palette[k], 'none', 0, 1, 'ellipse')
    else
      line(
        'key' + k,
        [
          [a, b + 11],
          [a + 24, b + 11],
        ],
        palette[k],
        3,
        'none',
        k % 2 ? [7, 4] : null,
      )
    label('series' + k, name, a + 31, b, legendWidth - 35, 22, 15, ink, 400, 'left')
  })
  y.ticks.forEach((v, i) => {
    line(
      'grid' + i,
      [
        [left, py(v)],
        [right, py(v)],
      ],
      v === 0 ? '#8391AA' : grid,
      v === 0 ? 1.5 : 1,
    )
    label('tickY' + i, y.labels[i], 0, py(v) - 11, left - 9, 22, 14, muted, 400, 'right')
  })
  line(
    'axes',
    [
      [left, top],
      [left, bottom],
      [right, bottom],
    ],
    '#718097',
    1.4,
  )
  if (x) {
    const tickWidth = Math.min(70, width / (x.ticks.length - 1) - 4)
    x.labels.forEach((s, i) =>
      label(
        'tickX' + i,
        s,
        left + (width * i) / (x.ticks.length - 1) - tickWidth / 2,
        bottom + 4,
        tickWidth,
        22,
        14,
        muted,
      ),
    )
  } else {
    const step = bar ? 1 : Math.max(1, Math.ceil(((labels.length - 1) * 70) / width))
    const tickWidth = bar ? width / labels.length - 3 : Math.min(70, (width * step) / (labels.length - 1) - 4)
    labels.forEach((s, i) => {
      if (i % step === 0) label('tickX' + i, s, px(i) - tickWidth / 2, bottom + 4, tickWidth, 22, 14, muted)
    })
  }
  label('x', headers[0], left, bottom + 29, width, 25, 15, ink, 700)
  if (bar) {
    const step = width / rows.length
    const bw = Math.min((step * 0.76) / n, 54)
    ok(bw >= 2, '柱宽不足，请加宽图表或减少类别')
    for (let i = 0; i < rows.length; i++)
      for (let k = 0; k < n; k++) {
        const v = rows[i][k + 1]
        if (v === 0) continue
        const height = Math.abs(py(v) - py(0))
        ok(height >= 0.001, '柱高不足，请调整量纲')
        box(
          'bar' + i + '_' + k,
          px(i) + (k - n / 2) * bw + 0.5,
          Math.min(py(0), py(v)),
          bw - 1,
          height,
          palette[k],
        )
      }
  } else {
    for (let k = 0; k < n; k++) {
      const points = rows.map((r, i) => [px(i), py(r[k + 1])])
      if (!scatter) line('line' + k, points, palette[k], 2.6, 'none', k % 2 ? [7, 4] : null)
      if (scatter || kind === 'samples' || (kind === 'line' && rows.length < 20)) {
        points.forEach(([a, b], i) => {
          if (kind === 'samples' && i % p.step !== 0) return
          const d = scatter ? 10 : 8
          box('point' + k + '_' + i, a - d / 2, b - d / 2, d, d, palette[k], '#ffffff', 0, 1.3, 'ellipse')
        })
      }
    }
  }
}

function chart(g, p, kind) {
  const { headers, rows } = parseData(p.data)
  ok(rows.length <= 5000 && rows.length * (headers.length - 1) <= 10000, '每个图表最多 5000 行、10000 个数值')
  g.w = p.width
  g.h = p.height
  const { label, box } = pen(g)
  label('title', p.title, 6, 0, g.w - (p.demo ? 124 : 12), 32, 20, ink, 700, 'left')
  if (p.demo) {
    box('badge', g.w - 108, 4, 104, 24, '#FFF2DA', 'none', 5)
    label('demo', 'Illustrative', g.w - 108, 4, 104, 24, 14, '#935311', 700)
  }
  if (kind === 'heatmap' || kind === 'attention') heatmap(g, p, headers, rows)
  else plot(g, p, kind, headers, rows)
}

export function component(kind, params = {}, id = kind) {
  ok(
    typeof id === 'string' && /^[A-Za-z_][A-Za-z0-9_.:-]{0,99}$/.test(id),
    '组件 ID 请以字母或下划线起始，最长 100 字符',
  )
  const p = options(kind, params)
  const g = {
    id,
    type: 'group',
    name: p.title || catalog[kind].label,
    x: 0,
    y: 0,
    children: [],
    meta: { component: { kind, params: p } },
  }
  if (kind === 'tensor' || kind === 'feature') volume(g, p, kind === 'feature')
  else if (kind === 'network') network(g, p)
  else if (kind === 'vector' || kind === 'embedding') embedding(g, p)
  else if (kind === 'panels') panels(g, p)
  else chart(g, p, kind)
  return g
}
