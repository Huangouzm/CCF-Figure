import test from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { formula } from '../src/formula.js'
import { layout, parse, render, serialize, validate } from '../src/engine/index.js'

const raw = String.raw
const scientific = raw`\operatorname{softmax}\left(\frac{Q K^\top}{\sqrt{d_k}}\right)V`
const doc = (group) => ({
  version: '1.0',
  canvas: { width: group.w + 12, height: group.h + 12 },
  elements: [group],
})

test('formula metadata is sufficient to rebuild the editable, offline vector group', () => {
  const params = Object.freeze({ latex: scientific, fontSize: 32, color: '#243B97' })
  const g = formula(params, 'attention')
  assert.equal(g.type, 'group')
  assert.equal(g.id, 'attention')
  assert.deepEqual(g.meta.component, { kind: 'formula', params })
  assert.notEqual(g.meta.component.params, params)
  assert.ok(g.children.every((n) => ['rect', 'path'].includes(n.type)))
  assert.equal(g.children.filter((n) => n.type === 'rect').length, 2)
  const restored = parse(serialize(doc(g))).elements[0]
  assert.deepEqual(formula(restored.meta.component.params, restored.id), g)
  const map = layout(doc(restored))
  for (const child of g.children) {
    const { style } = map.get(child.id)
    assert.equal(style.fill, params.color)
    assert.equal(style.strokeWidth, 0)
  }
  const svg = render(doc(restored), { transparent: true })
  assert.match(svg, /<path d="M /)
  assert.match(svg, /fill="#243B97"/)
  assert.doesNotMatch(svg, /<(?:image|text|script|foreignObject|use|a)\b|href=|data:image|softmax|MathJax/)
})

test('typesetting scales in pixels, with upright superscripts, subscripts and fraction rules', () => {
  const upper = formula({ latex: 'x^2' }),
    lower = formula({ latex: 'x_2' })
  assert.deepEqual(upper.meta.component.params, { latex: 'x^2', fontSize: 24, color: '#202C47' })
  assert.ok(upper.children[1].y < upper.children[0].y)
  assert.ok(lower.children[1].y > lower.children[0].y)
  const frac = formula({ latex: raw`\frac{x}{y}`, color: '#123' })
  const [x, y, bar] = frac.children
  assert.equal(bar.type, 'rect')
  assert.ok(x.y + x.h < bar.y && bar.y + bar.h < y.y)
  assert.ok(bar.w > x.w && bar.w > y.w)
  const twice = formula({ ...frac.meta.component.params, fontSize: 48 })
  assert.ok(Math.abs(twice.w - 2 * frac.w) < 0.001)
  assert.ok(Math.abs(twice.h - 2 * frac.h) < 0.001)
  for (const [i, child] of twice.children.entries()) {
    for (const field of ['x', 'y', 'w', 'h'])
      assert.ok(Math.abs(child[field] - 2 * frac.children[i][field]) < 0.001)
  }
})

test('long delimiters, matrices, accents, aligned math and common scientific notation stay in bounds', () => {
  for (const latex of [
    raw`\begin{pmatrix}a&b\\c&d\\e&f\\g&h\end{pmatrix}`,
    raw`\begin{aligned}f(x)&=x^2\\g(x)&=\sin x\end{aligned}`,
    raw`\begin{cases}x^2&x<0\\x+1&x\ge 0\end{cases}`,
    raw`\sqrt{\dfrac{\dfrac{\sqrt{X}}{3}}{\dfrac{a+b}{c}}}`,
    raw`\overline{a+b}+\underbrace{a+b+\cdots+z}_{n}\xrightarrow{abc}\widehat{y}`,
    raw`\boldsymbol{\theta}\in\mathbb{R}^{d}\quad\mathcal L=-\sum_{i=1}^N p_i\log q_i`,
    raw`\left\lVert \frac{\partial y}{\partial x}\right\rVert_2\leq 1\;\text{for all } x`,
    raw`α×β\approx\int_0^\infty\exp(-x^2)\,dx`,
  ]) {
    const g = formula({ latex })
    validate(doc(g))
    assert.ok(g.children.length > 0)
    for (const child of g.children) {
      assert.ok(child.x >= 0 && child.y >= 0)
      assert.ok(child.x + child.w <= g.w + 0.001 && child.y + child.h <= g.h + 0.001)
    }
  }
  const line = formula({ latex: raw`\overline{a+b}` })
  assert.ok(Math.abs(line.children.at(-1).w - line.w) < 0.001)
})

test('unsupported directives, external resources, macros and markup are rejected at the input boundary', () => {
  for (const latex of [
    raw`\input{foo}`,
    raw`\includegraphics{x}`,
    raw`\href{https://example.com}{x}`,
    raw`\url{file:///example}`,
    raw`\class{style}{x}`,
    raw`\htmlClass{x}{y}`,
    raw`\style{color:red}{x}`,
    raw`\require{html}`,
    raw`\def\a{\a}\a`,
    raw`\newcommand{\a}{x}`,
    raw`\csname foo\endcsname`,
    raw`\DeclareMathOperator{\x}{test}`,
    raw`\begin{array}{c}x\end{array}`,
    raw`\text{<img src=x>}`,
    raw`<script>1</script>`,
    raw`\text{\href{x}{y}}`,
    raw`\text{说明}`,
    raw`x^^41`,
    raw`\color{red}{x}`,
    raw`x% comment`,
    '$x$',
    'x\u0000y',
  ])
    assert.throws(() => formula({ latex }), /不支持|只支持|定界符/)
})

test('validates dimensions, source size, recursion, command count and parser recovery', () => {
  const before = formula({ latex: 'x+y' })
  for (const latex of [
    '',
    null,
    {},
    ' '.repeat(10),
    'x'.repeat(513),
    '{'.repeat(17) + 'x' + '}'.repeat(17),
    raw`\left(`.repeat(17) + 'x' + raw`\right)`.repeat(17),
    raw`\,`.repeat(129) + 'x',
    raw`\begin{matrix}`.repeat(5) + 'x' + raw`\end{matrix}`.repeat(5),
    raw`\begin{matrix}a\\[100000em]b\end{matrix}`,
    raw`\begin{bmatrix}a\end{pmatrix}`,
    raw`\,`,
    raw`\frac{a}`,
    raw`\sqrt{`,
    raw`x^{2`,
    raw`\left(x`,
  ])
    assert.throws(() => formula({ latex }))
  for (const fontSize of [NaN, Infinity, '12', 0, 513])
    assert.throws(() => formula({ latex: 'x', fontSize }), /字号/)
  for (const color of ['black', 'url(https://a)', 'abc', '#1234567', ''])
    assert.throws(() => formula({ latex: 'x', color }), /颜色/)
  for (const id of ['', '123', 'x x', 'a'.repeat(101)]) assert.throws(() => formula({ latex: 'x' }, id), /ID/)
  assert.deepEqual(formula({ latex: 'x+y' }), before)
})

test('the browser bundle works without DOM, dynamic code, network, fonts or runtime imports', async () => {
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL('../src/formula.js', import.meta.url))],
    bundle: true,
    write: false,
    platform: 'browser',
    target: 'es2022',
    minify: true,
    format: 'iife',
    globalName: 'OfflineMath',
  })
  assert.equal(bundle.outputFiles.length, 1)
  const group = runInNewContext(
    bundle.outputFiles[0].text + '\nJSON.stringify(OfflineMath.formula({latex:source}))',
    { source: scientific },
    { contextCodeGeneration: { strings: false, wasm: false }, timeout: 10000 },
  )
  assert.deepEqual(JSON.parse(group), formula({ latex: scientific }))
})
