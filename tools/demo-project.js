// Create a new, standalone local example. All generated data and version
// labels are illustrative. Refuse to update existing user-owned projects.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse, serialize, layout, render, validate, patch } from '../src/engine/index.js'
import { initialTheme, bindRole, partFrom, readSnapshot, previewBatch } from '../src/resource-core.js'
import { Project, projectFrom } from '../src/project.js'
import { virtual } from '../src/workfiles.js'
import { paperFrom, appendFigure, moveFigure, latex, picture, options } from '../src/paper-model.js'

const examples = fileURLToPath(new URL('../examples/', import.meta.url))
const read = (path) => readFileSync(path, 'utf8')
const digest = (text) => createHash('sha256').update(text, 'utf8').digest('hex')
const input = (key) => parse(read(join(examples, key + '.sfig')))

function motivation() {
  const ink = '#172d48',
    navy = '#274b71',
    grid = '#d3dfe9',
    sub = '#506781',
    teal = '#08786c',
    orange = '#b0521a'
  const group = (id, x, y, w, h, children) => ({ id, type: 'group', x, y, w, h, children })
  const rect = (id, x, y, w, h, fill, stroke = 'none', radius = 0) => ({
    id,
    type: 'rect',
    x,
    y,
    w,
    h,
    style: { fill, stroke, strokeWidth: 1.6, radius },
  })
  const label = (id, x, y, w, text, fontSize = 18, color = sub, align = 'left', bold = false) => ({
    id,
    type: 'text',
    x,
    y,
    w,
    h: fontSize + 8,
    text,
    style: { fontSize, color, align, fontWeight: bold ? 700 : 400 },
  })
  const line = (id, points, stroke = grid, strokeWidth = 1.4, dash) => ({
    id,
    type: 'polyline',
    points,
    style: { stroke, strokeWidth, ...(dash ? { dash } : {}) },
  })
  const link = (id, from, to, points) => ({
    id,
    type: 'arrow',
    from,
    to,
    fromAnchor: 'right',
    toAnchor: 'left',
    style: { stroke: sub, strokeWidth: 2.4 },
    ...(points ? { points } : {}),
  })
  // Hourly, normalized examples, independent of any real facility or dataset.
  const weekday = [
    17, 16, 15, 14, 14, 17, 24, 38, 60, 72, 80, 85, 73, 69, 81, 86, 79, 66, 49, 35, 29, 23, 20, 19, 17,
  ]
  const holiday = [
    17, 16, 15, 14, 14, 16, 17, 18, 21, 24, 26, 25, 24, 22, 23, 26, 25, 23, 22, 21, 19, 19, 18, 17, 17,
  ]
  const history = Array.from({ length: 73 }, (_, h) =>
    Math.round(weekday[h % 24] * [0.96, 1.02, 0.93, 1][Math.floor(h / 24)]),
  )
  function plot(prefix, x, y, w, h, data, stroke, days) {
    const rows = [0, 50, 100].flatMap((t) => {
      const offset = h * (1 - t / 100)
      return [
        line(
          prefix + '_level' + t,
          [
            [0, offset],
            [w, offset],
          ],
          t ? grid : sub,
          1.4,
        ),
        label(prefix + '_tick' + t, -46, offset - 13, 38, String(t), 17, sub, 'right'),
      ]
    })
    const marks = days ? ['Day 1', 'Day 2', 'Day 3'] : ['00', '06', '12', '18', '24']
    const cols = marks.flatMap((v, i) => {
      const dx = days ? (w * (i + 0.5)) / 3 : (w * i) / 4
      return [
        ...(i !== 0 && i !== 4
          ? [
              line(
                prefix + '_guide' + i,
                [
                  [days ? (w * i) / 3 : dx, 0],
                  [days ? (w * i) / 3 : dx, h],
                ],
                grid,
                1.3,
                [4, 5],
              ),
            ]
          : []),
        label(prefix + '_hour' + i, dx - (days ? 43 : 17), h + 6, days ? 86 : 34, v, 17, sub, 'center'),
      ]
    })
    const pts = data.map((v, i) => [
      +((i * w) / (data.length - 1)).toFixed(2),
      +(h * (1 - v / 100)).toFixed(2),
    ])
    return group(prefix, x, y, w, h, [
      ...rows,
      ...cols,
      {
        id: prefix + '_area',
        type: 'polygon',
        points: [[0, h], ...pts, [w, h]],
        style: { fill: stroke, opacity: 0.09, stroke: 'none' },
      },
      line(prefix + '_signal', pts, stroke, 3.6),
    ])
  }
  const events = (id, y, open) => {
    const color = open ? teal : orange
    const date = group(id + '_calendar', 20, 18, 30, 30, [
      rect(id + '_outline', 1, 4, 28, 24, '#ffffff', color, 4),
      rect(id + '_bar', 1, 5, 28, 6, color),
      ...[8, 22].map((x) => rect(id + '_tab' + x, x - 1, 0, 3, 8, color, 'none', 1)),
      line(
        id + '_mark',
        open
          ? [
              [9, 18],
              [13, 22],
              [21, 14],
            ]
          : [
              [9, 18],
              [21, 18],
            ],
        color,
        2.6,
      ),
    ])
    return group(id, 474, y, 252, 126, [
      rect(id + '_box', 0, 0, 252, 126, open ? '#e7f6f2' : '#fff1e5', 'none', 12),
      date,
      label(id + '_title', 62, 18, 183, open ? 'School day' : 'School holiday', 22, color, 'left', true),
      label(id + '_caption', 20, 59, 218, open ? 'Classes in session' : 'No classes scheduled', 18, ink),
      label(id + '_detail', 20, 85, 218, open ? 'Full building use' : 'Essential loads only', 18, sub),
    ])
  }
  return validate({
    version: '1.0',
    name: 'Why forecasts need context',
    canvas: { width: 1200, height: 556, background: '#ffffff' },
    theme: { fontFamily: 'Arial, sans-serif' },
    meta: {
      demo: true,
      description: 'Synthetic hourly energy demand at a school, normalized to a 0 to 100 scale.',
      series: { history, schoolDay: weekday, holiday },
    },
    elements: [
      label('title', 26, 12, 944, 'One history, two possible futures', 34, ink, 'left', true),
      {
        id: 'demo',
        type: 'block',
        x: 978,
        y: 15,
        w: 194,
        h: 34,
        text: 'Illustrative data',
        style: {
          fill: '#fff2d9',
          stroke: 'none',
          color: '#865107',
          fontSize: 18,
          fontWeight: 700,
          radius: 6,
        },
      },
      label(
        'subtitle',
        27,
        56,
        1145,
        'Daily electricity use depends on whether the school will open tomorrow.',
        21,
        sub,
      ),
      line('separator', [
        [28, 101],
        [1172, 101],
      ]),
      label('past_heading', 28, 116, 402, '(a)  Observed demand', 22, ink, 'left', true),
      label('event_heading', 474, 116, 274, '(b)  Calendar context', 22, ink, 'left', true),
      label('future_heading', 818, 116, 365, '(c)  Next 24 hours', 22, ink, 'left', true),
      group('past', 28, 176, 378, 304, [
        rect('past_panel', 0, 0, 378, 304, '#f3f7fb', 'none', 12),
        label('unit', 22, 16, 340, 'Demand index  /  hourly', 19, navy, 'left', true),
        plot('observed', 60, 72, 291, 177, history, navy, true),
      ]),
      events('open', 184, true),
      events('closed', 349, false),
      group('day', 804, 184, 364, 126, [plot('teaching', 58, 8, 301, 92, weekday, teal, false)]),
      group('night', 804, 349, 364, 126, [plot('holiday', 58, 8, 301, 92, holiday, orange, false)]),
      link('if_open', 'past', 'open', [
        [438, 328],
        [438, 247],
      ]),
      link('if_closed', 'past', 'closed', [
        [438, 328],
        [438, 412],
      ]),
      link('day_forecast', 'open', 'day'),
      link('holiday_forecast', 'closed', 'night'),
      line('bottom', [
        [28, 501],
        [1172, 501],
      ]),
      label(
        'lesson',
        28,
        511,
        1144,
        'The observed signal is identical in both cases. The schedule distinguishes the two scenarios.',
        21,
        ink,
        'center',
        true,
      ),
    ],
  })
}

export function buildDemo() {
  const files = new Map()
  const theme = initialTheme()
  theme.name = 'Fusion · Context'
  theme.active = 'double'
  theme.roles = { Query: '#c7d5f4', Candidate: '#efceae' }
  const paint = (doc, id, name) => bindRole(doc, [id], 'fill', name, theme.roles[name])
  const original = input('fusion')
  const framework = paint(paint(original, 'time_tokenizer', 'Query'), 'text_tokenizer', 'Candidate')
  const attention = paint(paint(input('attention'), 'projection_Q', 'Query'), 'projection_K', 'Candidate')
  const network = patch(input('network'), 'extractor', { style: { fill: theme.roles.Query } })
  const rows = [
    [
      'framework',
      framework,
      'Fusion framework',
      ['模型架构', '多模态'],
      'Activity classification from three feature streams. All inputs are illustrative.',
    ],
    [
      'attention',
      attention,
      'Attention mechanism',
      ['方法机制', '注意力'],
      'Scaled dot-product attention for a single head. The matrix is illustrative.',
    ],
    [
      'network',
      network,
      'Residual feature classifier',
      ['网络结构', '视觉'],
      'Residual feature extraction and classification.',
    ],
    [
      'ablation',
      input('ablation'),
      'Ablation by forecast horizon',
      ['消融实验', '数据分析'],
      'Illustrative ablation results for three forecast horizons, using synthetic data.',
    ],
    [
      'forecast',
      input('forecast'),
      'Multivariate forecasts',
      ['时间序列', '可视化对比'],
      'Illustrative multivariate forecasts on synthetic hourly data.',
    ],
    [
      'motivation',
      motivation(),
      'Why forecasts need context',
      ['研究动机', '时间序列'],
      'Calendar context for synthetic school electricity demand.',
    ],
  ]
  const project = {
    version: 1,
    id: 'fusion-illustrative-demo-v1',
    name: 'Fusion · 示例项目',
    cover: 'demo-framework',
    figures: [],
    resources: { theme, keep: 10, library: [], versions: [] },
    paper: paperFrom(null),
  }
  project.paper.settings.columns = 'double'
  for (const [key, doc, title, tags, caption] of rows) {
    const text = serialize({ ...doc, meta: { ...doc.meta, demo: true } })
    const f = { id: 'demo-' + key, path: key + '.sfig', title, tags, digest: digest(text) }
    project.figures.push(f)
    files.set(f.path, text)
    if (key !== 'motivation') {
      appendFigure(project.paper.items, f)
      project.paper.items.at(-1).caption = caption
    }
  }
  function asset(key, doc) {
    const text = JSON.stringify(validate(doc))
    const snapshot = '.ccf/resources/' + key + '.json'
    files.set(snapshot, text)
    return { snapshot, bytes: Buffer.byteLength(text) }
  }
  project.resources.library.push({
    id: 'fusion-encoder',
    name: 'Tokenizer → TextEncoder',
    category: '可编辑模块',
    ...asset('text-encoder', partFrom(framework, ['text_tokenizer', 'text_encoder'])),
  })
  const versions = [
    ['initial', '初版', original],
    ['style', '调整角色色', framework],
    ['submission', '投稿版', patch(framework, 'time_tokenizer', { text: 'Time tokens' })],
  ]
  for (const [i, [key, name, doc]] of versions.entries()) {
    project.resources.versions.unshift({
      id: 'v-' + key,
      name: '示例 · ' + name,
      figureId: 'demo-framework',
      auto: false,
      time: Date.UTC(2026, 0, 1, 0, i),
      ...asset(key, doc),
    })
  }
  files.set('project.sproj', JSON.stringify(project, null, 2) + '\n')
  files.set(
    'README.md',
    [
      '# Fusion 示例项目',
      '',
      '先复制整个目录并保留隐藏的 `.ccf`。在 CCF-Figure 工作台点「打开文件夹」，选择副本所在目录。只导入单张图时不会读取项目资料。',
      '',
      '在「我的项目」中选中两张图并点击「分屏编辑」，可跨图复制图元。右键点击一张图稿，选择「存为个人模板」，即可从「个人模板库」在其他项目中复用。',
      '',
      '本项目用于演示，曲线和数据均为示意，版本日期为示例时间。框架图是独立制作的教学样例。请将个人修改保存在软件仓库之外。',
      '',
    ].join('\n'),
  )
  return files
}
async function verify(files) {
  const p = projectFrom(files.get('project.sproj'))
  assert.equal(p.figures.length, 6)
  const paper = paperFrom(p.paper)
  assert.equal(paper.items.length, 5)
  for (const f of p.figures) {
    assert.equal(f.digest, digest(files.get(f.path)))
    assert(!('stamp' in f || 'fileId' in f))
    assert.equal(render(parse(files.get(f.path))), render(parse(serialize(parse(files.get(f.path))))))
  }
  // A fresh virtual volume assigns entirely new file IDs and change tokens.
  const disk = virtual('Fusion-Project')
  for (const [path, text] of files) await disk.write(path, text)
  const app = await new Project(disk, async () => false).load()
  assert.equal(app.rows().length, 6)
  assert.equal(app.issues.length, 0)
  const ctx = {
    project: app.record,
    read: (id) => app.read(id, true),
    figures: () => app.rows(),
    file: { read: async (path) => (await disk.read(path)).text },
  }
  for (const entry of p.resources.versions) await readSnapshot(ctx, entry)
  const encoder = await readSnapshot(ctx, p.resources.library[0])
  assert.equal(layout(encoder).get('encode_text').node.to, 'text_encoder')
  const theme = structuredClone(p.resources.theme)
  theme.roles.Query = '#66ddcc'
  assert.deepEqual(
    (await previewBatch(ctx, theme)).map((x) => x.id),
    ['demo-framework', 'demo-attention'],
  )
  const tex = latex(paper.items, paper.settings)
  appendFigure(paper.items, p.figures.at(-1))
  const list = moveFigure(paper.items, 5, 0)
  assert.equal(list[1].id, 'demo-framework')
  const moved = latex(list, paper.settings)
  for (const s of ['fig:framework', 'figures/framework.pdf']) assert(tex.includes(s) && moved.includes(s))
  for (const [i, row] of list.entries()) {
    const pic = await picture(await ctx.read(row.id), i + 1, options(paper.settings, row))
    assert(pic.svg.includes('<svg'))
  }
}
if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const check = args[0] === '--check'
  if (check) args.shift()
  if (args.length > 1 || args[0]?.startsWith('-'))
    throw Error('用法：node tools/demo-project.js [--check] [新项目目录]')
  const target = resolve(args[0] || join(examples, 'Fusion-Project'))
  const standalone = join(examples, 'motivation.sfig')
  const files = buildDemo()
  await verify(files)
  if (check) {
    const saved = new Map([...files.keys()].map((k) => [k, read(join(target, k))]))
    await verify(saved)
    if (!args.length) assert.equal(read(standalone), saved.get('motivation.sfig'))
  } else {
    if (existsSync(target)) throw Error('目标已存在，未改动原目录。请指定另一个新目录，或用 --check 自检。')
    if (!args.length && existsSync(standalone) && read(standalone) !== files.get('motivation.sfig'))
      throw Error('已有不同的动机图，请指定新项目目录。')
    mkdirSync(target)
    mkdirSync(join(target, '.ccf', 'resources'), { recursive: true })
    for (const [path, text] of files) writeFileSync(join(target, path), text, { flag: 'wx' })
    if (!args.length && !existsSync(standalone))
      writeFileSync(standalone, files.get('motivation.sfig'), { flag: 'wx' })
  }
  console.log(
    check ? 'Verified' : 'Created',
    target,
    '· 6 figures · 5 paper entries · 3 snapshots · 1 component',
  )
}
