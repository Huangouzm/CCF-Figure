import { contextFlow } from './context-flow.js'
import { scienceFlow } from './science-flow.js'
import { editorFlow } from './editor-flow.js'
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { readFileSync as read, writeFileSync as write, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { layout, parse, render, patch } from '../src/engine/index.js'
const browser = await chromium.launch({
  args: ['--disable-gpu'],
  channel: process.env.BROWSER || 'chrome',
  headless: process.env.HEADLESS === '1',
})
const output = 'reports/generated/browser'
mkdirSync(output, { recursive: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, offline: true })
const errors = [],
  external = []
page.on('request', (r) => {
  if (/^https?:/.test(r.url())) external.push(r.url())
})
page.on('pageerror', (e) => {
  console.error(e)
  errors.push(e.message)
})
page.on('console', (msg) => {
  if (msg.type() === 'error') console.error(msg.text().slice(0, 200))
})
page.setDefaultTimeout(8000)
const el = (s) => page.locator(s)
const click = (k) =>
  el('[data-act="' + k + '"]:visible')
    .first()
    .click()
const snap = (name) => page.screenshot({ path: output + '/' + name + '.png', animations: 'disabled' })
const save = async (key, file) => {
  const wait = page.waitForEvent('download')
  await click(key)
  if (key === 'export') await click('ok')
  const download = await wait
  await download.saveAs(output + '/' + file)
  if (!/\.(png|pdf)$/.test(file)) return read(output + '/' + file, 'utf8')
}
const data = (k) => el('#paper [data-id="' + k + '"]')
const report = {
  version: browser.version(),
  headed: process.env.HEADLESS !== '1',
  external,
  preflight: {},
  tests: [],
}
const pass = (name) => {
  console.log('✓', name)
  report.tests.push(name)
}
async function input(k, v) {
  const field = el('#fields [data-field="' + k + '"]').first()
  await field.fill(String(v))
  await field.press('Tab')
}
try {
  await page.goto(pathToFileURL(resolve('index.html')).href)
  await el('[data-go="example:0"]').click()
  await el('#paper svg').waitFor()
  console.log(browser.version())
  await click('fit')
  await snap('workspace')
  await contextFlow({ page, el, data, click, snap, pass })
  const fusion = parse(read('examples/fusion.sfig', 'utf8'))
  await data('text_tokenizer').dblclick()
  await input('text', 'Token Mapper')
  assert.deepEqual(
    parse(await save('save', 'label.sfig')),
    patch(fusion, 'text_tokenizer', { text: 'Token Mapper' }),
  )
  await click('undo')
  await data('text_tokenizer').getByText('Tokenizer').waitFor()
  pass('Tokenizer → Token Mapper 唯一变化与撤销')
  await el('[data-layer="text_encoder"] .layer-name').click()
  const r = await data('text_encoder').boundingBox()
  const cx = r.x + r.width / 2,
    cy = r.y + r.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 14, cy + 8, { steps: 5 })
  await page.mouse.up()
  const moved = parse(await save('save', 'moved.sfig'))
  const a = layout(fusion),
    b = layout(moved)
  assert.notEqual(a.get('text_encoder').x, b.get('text_encoder').x)
  const { x, y } = b.get('text_encoder').node
  assert.deepEqual(moved, patch(fusion, 'text_encoder', { x, y }))
  for (const id of ['encode_text', 'distill_text']) assert.notDeepEqual(a.get(id).points, b.get(id).points)
  pass('整组拖动、两端箭头更新及无关分支稳定')
  await click('undo')
  await click('source')
  await el('#json').fill('{"version":"1.0","version":1}')
  await click('ok')
  assert.match(await el('#error').innerText(), /重复/)
  await page.keyboard.press('Escape')
  await el('#openFile').setInputFiles('examples/invalid.txt')
  await el('#toast.error').waitFor()
  assert.deepEqual(parse(await save('save', 'recovered.sfig')), fusion)
  pass('重复键和悬空连接拒绝后画布未改变')
  for (const key of ['fusion', 'attention', 'branches', 'network', 'forecast', 'ablation']) {
    const doc = parse(read('examples/' + key + '.sfig', 'utf8'))
    await el('#openFile').setInputFiles('examples/' + key + '.sfig')
    await page.waitForFunction((name) => document.querySelector('#filename').textContent === name, doc.name)
    if (['fusion', 'attention', 'branches'].includes(key)) {
      await click('compare')
      await el('#refImage').evaluate((i) => i.decode())
      const ref = await el('#refImage').boundingBox()
      const replica = await el('#dialog .compare svg').boundingBox()
      assert(Math.abs(ref.width - replica.width) < 1 && Math.abs(ref.height - replica.height) < 1)
      await snap('compare-' + key)
      await page.keyboard.press('Escape')
    }
    const nodes = layout(doc)
    const node = (
      key === 'fusion' ? nodes.get('text_tokenizer') : [...nodes.values()].find((r) => r.node.type === 'text')
    ).node
    await data(node.id).dblclick()
    await input('style.color', '#cc5522')
    const edit = patch(doc, node.id, { style: { color: '#cc5522' } })
    const saved = parse(await save('save', key + '.sfig'))
    assert.deepEqual(saved, edit)
    await page.keyboard.press('Escape')
    const original = await el('#paper').innerHTML()
    const before = await el('#paper').screenshot({ path: output + '/' + key + '-before.png' })
    await click('new')
    await el('#openFile').setInputFiles(output + '/' + key + '.sfig')
    await data(node.id).waitFor()
    assert.equal(await el('#paper').innerHTML(), original)
    const after = await el('#paper').screenshot({ path: output + '/' + key + '-after.png' })
    const delta = await page.evaluate(
      async (urls) => {
        const [a, b] = await Promise.all(
          urls.map(async (url) => {
            const i = new Image()
            i.src = url
            await i.decode()
            const c = document.createElement('canvas')
            c.width = i.width
            c.height = i.height
            const ctx = c.getContext('2d')
            ctx.drawImage(i, 0, 0)
            return ctx.getImageData(0, 0, c.width, c.height).data
          }),
        )
        if (a.length !== b.length) throw Error('different size')
        let max = 0,
          total = 0
        for (let i = 0; i < a.length; i++) {
          const d = Math.abs(a[i] - b[i])
          max = Math.max(max, d)
          total += d
        }
        return { max, mean: total / a.length }
      },
      [before, after].map((b) => 'data:image/png;base64,' + b.toString('base64')),
    )
    console.log(key, delta)
    assert.ok(delta.mean < 0.05 && delta.max < 40)
    ;(report.pixelDelta ??= {})[key] = delta
    assert.equal(await save('export', key + '.svg'), render(edit))
    for (const format of ['png', 'pdf']) {
      await click('export')
      await el('#dialog [data-field=format]').selectOption(format)
      if (format === 'png') {
        await el('#dialog [data-field=preset]').selectOption('single')
        await el('#transparent').check()
      }
      await el('#exportPreview').evaluate((i) => i.decode())
      if (key === 'fusion') await snap('export-' + format)
      console.log(
        key,
        format,
        await el('#error').innerText(),
        await el('#preflight summary').allTextContents(),
      )
      report.preflight[key + '.' + format] = await el('#preflight summary').allTextContents()
      await save('ok', key + '.' + format)
    }
    pass(key + ' 导入、改色、保存重载、DOM 一致及截图差异检查、SVG PNG PDF')
  }
  await editorFlow({ page, click, el, save, input, snap, pass })
  await scienceFlow({ page, click, el, data, save, input, snap, pass, report })
  assert.deepEqual(errors, [])
  assert.deepEqual(external, [])
  write(output + '/results.json', JSON.stringify(report, null, 2))
} catch (e) {
  await snap('failure')
  throw e
} finally {
  await browser.close()
}
