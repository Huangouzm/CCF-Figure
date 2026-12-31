// Offline, deterministic scoring. No model call and no writes to trial inputs.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual as equal } from 'node:util'
import { parse, layout, render, serialize } from '../src/engine/index.js'

const read = (path) => readFileSync(path, 'utf8')
const checksum = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
const guide = existsSync('trials/guide.md') ? 'trials/guide.md' : 'ai/guide.md'
const png = 'references/branches.png'
const design = 'examples/branches.sfig'
const files = [guide, png, design]
const textTask = {
  canvas: [900, 400],
  labels: ['Temporal', 'Context', 'Input', 'Split', 'Encode', 'Memory', 'Fusion', 'Output'],
  links: [
    'Input → Split',
    'Input → Memory',
    'Split → Encode',
    'Encode → Fusion',
    'Memory → Fusion',
    'Fusion → Output',
  ],
  groups: { Temporal: ['Encode', 'Split'], Context: ['Memory'] },
}

function inspect(doc) {
  const map = layout(doc)
  const all = [...map.values()]
  const ofType = (type) => all.filter((e) => e.node.type === type)
  const box = ({ bounds: { x, y, w, h } }) => [x, y, w, h]
  const title = (node) => node?.children?.find((n) => n.type === 'text')?.text
  const groups = ofType('group').map((e) => {
    const { node, parent } = e
    const frame = node.children.find((n) => n.type === 'rect')
    return {
      title: title(node),
      parent: title(parent) ?? null,
      box: box(e),
      frameFill: frame ? map.get(frame.id).style.fill : null,
      members: node.children
        .filter((n) => ['group', 'block'].includes(n.type))
        .map((n) => n.text ?? title(n))
        .sort(),
    }
  })
  const blocks = Object.fromEntries(
    ofType('block').map((e) => [
      e.node.text,
      {
        box: box(e),
        fill: e.style.fill,
        stroke: e.style.stroke,
        color: e.style.color,
      },
    ]),
  )
  const headings = Object.fromEntries(ofType('text').map((e) => [e.node.text, box(e)]))
  const links = ofType('arrow').map(({ node, points, style, parent }) => ({
    label: map.get(node.from).node.text + ' → ' + map.get(node.to).node.text,
    points,
    strokeWidth: style.strokeWidth,
    parent: parent?.id ?? null,
  }))
  const { width, height } = doc.canvas
  return {
    canvas: [width, height],
    groups,
    blocks,
    headings,
    links,
    labels: all
      .filter((e) => e.node.text !== undefined)
      .map((e) => e.node.text)
      .sort(),
    hidden: all.filter((e) => e.hidden).map((e) => e.node.id),
    outside: all
      .filter(({ bounds: b }) => b.x < 0 || b.y < 0 || b.x + b.w > width || b.y + b.h > height)
      .map((e) => e.node.id),
  }
}
const baseline = inspect(parse(read(design)))
const readTask = {
  canvas: baseline.canvas,
  labels: baseline.labels,
  links: baseline.links.map((l) => l.label),
  groups: Object.fromEntries(baseline.groups.map((g) => [g.title, g.members])),
}
const delta = (a, b) => b?.map((v, i) => v - a[i]) ?? null
function compareImage(actual) {
  const differences = (ref, extract) =>
    Object.fromEntries(Object.entries(ref).map(([k, b]) => [k, delta(b, extract(k))]))
  const boxes = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, v.box]))
  const blockDelta = differences(boxes(baseline.blocks), (k) => actual.blocks[k]?.box)
  const groupDelta = differences(
    Object.fromEntries(baseline.groups.map((g) => [g.title, g.box])),
    (k) => actual.groups.find((g) => g.title === k)?.box,
  )
  const headingDelta = differences(baseline.headings, (k) => actual.headings[k])
  const strokeChanges = Object.keys(baseline.blocks).filter(
    (k) => baseline.blocks[k].stroke !== actual.blocks[k]?.stroke,
  )
  const pathsMatched = actual.links.filter((l) =>
    equal(l.points, baseline.links.find((r) => r.label === l.label)?.points),
  ).length
  const maxAbsolute = (i) =>
    Math.max(...Object.values({ ...blockDelta, ...groupDelta }).map((row) => Math.abs(row?.[i] ?? Infinity)))
  return {
    blockDelta,
    groupDelta,
    headingDelta,
    maxAbsoluteXYWH: [0, 1, 2, 3].map(maxAbsolute),
    strokeChanges,
    pathsMatched,
  }
}
function compareText(actual) {
  const { Input, Split, Encode, Memory, Fusion, Output } = actual.blocks
  const before = (a, b) => !!a && !!b && a.box[0] + a.box[2] <= b.box[0]
  const [u, v] = ['Temporal', 'Context'].map((k) => actual.groups.find((g) => g.title === k))
  return {
    branchesOrdered: !!u && !!v && u.box[1] + u.box[3] <= v.box[1],
    distinctFills: !!u?.frameFill && !!v?.frameFill && u.frameFill !== v.frameFill,
    leftToRight:
      before(Input, Split) &&
      before(Split, Encode) &&
      before(Encode, Fusion) &&
      before(Input, Memory) &&
      before(Memory, Fusion) &&
      before(Fusion, Output),
  }
}
function run(name) {
  const first = 'trials/' + name + '/first.sfig'
  const request = 'trials/' + name + '/request.md'
  files.push(first, request)
  const image = name !== 'text'
  const expected = image ? readTask : textTask
  const trial = {
    name,
    inputs: [guide, request, ...(image ? [png] : [])],
    first,
    humanEdits: 0,
    firstImport: false,
    passed: false,
  }
  try {
    const doc = parse(read(first))
    trial.firstImport = true
    const svg = render(doc)
    const actual = inspect(doc)
    trial.observed = actual
    const groups = Object.fromEntries(actual.groups.map((g) => [g.title, g.members]))
    const checks = (trial.checks = {
      roundTrip: equal(parse(serialize(doc)), doc),
      svg: svg.startsWith('<svg') && (svg.match(/<text /g) || []).length === expected.labels.length,
      canvas: equal(expected.canvas, actual.canvas),
      labels: equal(expected.labels.slice().sort(), actual.labels),
      links: equal(expected.links.slice().sort(), actual.links.map((l) => l.label).sort()),
      grouping:
        equal(groups, expected.groups) && actual.groups.length === Object.keys(expected.groups).length,
      visible: !actual.hidden.length && !actual.outside.length,
    })
    if (image) {
      const difference = (trial.difference = compareImage(actual))
      checks.keyBoxes = difference.maxAbsoluteXYWH.every((v) => v === 0)
      checks.routedPaths = difference.pathsMatched === expected.links.length
    } else Object.assign(checks, compareText(actual))
    trial.passed = Object.values(checks).every(Boolean)
  } catch (error) {
    trial.error = error.message
  }
  return trial
}
const trials = ['read1', 'read2', 'text'].map(run)
const result = {
  model: 'GPT-6 (Codex)',
  scope: 'Independent sessions of the same model',
  trials,
  sha256: Object.fromEntries(files.map((f) => [f, checksum(f)])),
}
const report = JSON.stringify(result, null, 2) + '\n'
const path = 'reports/trials.json'
if (process.argv.includes('--write')) writeFileSync(path, report)
else if (read(path) !== report) {
  console.error('Results or input hashes changed. Review before regenerating with --write.')
  process.exitCode = 1
}
for (const t of trials) {
  console.log(t.name, t.passed ? 'PASS' : 'FAIL', t.error || t.checks, t.difference || '')
  if (!t.passed) process.exitCode = 1
}
