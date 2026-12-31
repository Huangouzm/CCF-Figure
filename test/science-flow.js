import assert from 'node:assert/strict'
import { readFileSync as read, writeFileSync as write, statSync } from 'node:fs'
import { parse, layout, patch } from '../src/engine/index.js'

export async function scienceFlow({ page, click, el, data, save, input, snap, pass, report }) {
  const key = (k) => page.keyboard.press(k)
  const option = (name, v) => el('#dialog [data-field="' + name + '"]').selectOption(v)
  const file = async (name) => parse(await save('save', name + '.sfig'))
  const open = async (name) => {
    await el('#openFile').setInputFiles('examples/' + name + '.sfig')
    await page.waitForFunction(
      (n) => document.querySelector('#filename').textContent === n,
      JSON.parse(read('examples/' + name + '.sfig')).name,
    )
  }
  await open('fusion')
  const fusion = parse(read('examples/fusion.sfig', 'utf8'))
  await data('text_tokenizer').dblclick()
  await click('ai')
  const request = await el('#aiContext').inputValue()
  assert(read('test/fixtures/selection.txt', 'utf8').endsWith(request))
  assert(request.includes('text_tokenizer') && request.includes('Tokenizer'))
  assert(!request.includes('TextEncoder'))
  await el('#aiReply').fill('{"version":"1.0","changes":[{"id":"text_encoder_label","set":{"text":"test"}}]}')
  await click('ok')
  assert.match(await el('#error').textContent(), /越界/)
  const reply = read('test/fixtures/label-patch.json', 'utf8')
  await el('#aiReply').fill(reply)
  await click('ok')
  assert.match(await el('#changes').textContent(), /Text tokens/)
  await snap('ai-diff')
  await el('#dialog footer [data-act=cancel]').click()
  assert.deepEqual(await file('ai-rejected'), fusion)
  await click('ai')
  await el('#aiReply').fill(reply)
  await click('ok')
  await click('ok')
  assert.deepEqual(await file('ai-accepted'), patch(fusion, 'text_tokenizer', { text: 'Text tokens' }))
  await click('undo')
  assert.deepEqual(await file('ai-undone'), fusion)
  pass('AI 选区材料、拒绝越界、预览后拒绝、确认示例补丁和一键撤销')
  await click('export')
  await option('scope', 'selection')
  const fragment = await save('ok', 'selection.svg')
  assert(fragment.includes('data-id="text_tokenizer"') && !fragment.includes('TextEncoder'))
  assert.equal(fragment.match(/<text /g)?.length, 1)
  assert(fragment.includes('>Tokenizer</text>'))
  await click('export')
  await option('scope', 'custom')
  for (const [k, v] of Object.entries({ x: -10, y: 0, w: 210, h: 130 }))
    await el('#dialog [data-field=' + k + ']').fill(String(v))
  const crop = await save('ok', 'clipped.svg')
  assert.match(crop, /viewBox="0 0 200 130"/)
  await click('export')
  await option('format', 'pdf')
  await option('preset', 'double')
  await el('#transparent').check()
  await save('ok', 'double.pdf')
  await click('export')
  await option('format', 'png')
  await option('preset', 'double')
  await option('dpi', '600')
  await el('#transparent').check()
  await save('ok', 'double-600.png')
  pass('仅选区 SVG、指定区域裁剪、透明双栏 PDF 和 600 dpi PNG')
  await click('new')
  await click('science')
  await snap('catalog')
  await click('insert:formula')
  await el('#sciencePreview svg').waitFor()
  await snap('formula-preview')
  await click('ok')
  await data('formula1').waitFor()
  const latex = String.raw`\hat{y}=\frac{1}{N}\sum_{i=1}^{N} x_i^2`
  await click('editScience')
  await el('#params textarea').fill(latex)
  await click('ok')
  const doc = await file('formula')
  assert.equal(doc.elements[0].meta.component.params.latex, latex)
  assert(doc.elements[0].children.some((n) => n.type === 'path'))
  await click('export')
  await option('scope', 'selection')
  await option('format', 'pdf')
  await save('ok', 'formula.pdf')
  await click('export')
  await option('scope', 'selection')
  await save('ok', 'formula.svg')
  pass('LaTeX 公式插入与修改、原生路径、选区 PDF/SVG')
  const measured =
    'File,Bytes\n' +
    ['network', 'attention', 'branches']
      .map((k) => k + ',' + statSync('examples/' + k + '.sfig').size)
      .join('\n')
  write('reports/generated/browser/measurements.csv', measured)
  await click('new')
  await click('science')
  await click('insert:bar')
  await click('ok')
  await click('editScience')
  await el('#params [data-field=title]').fill('SFig file sizes')
  await el('#csv').setInputFiles('reports/generated/browser/measurements.csv')
  await page.waitForFunction((v) => document.querySelector('#params textarea').value === v, measured)
  await el('#params [data-field=demo]').uncheck()
  await page.waitForFunction(
    () =>
      document.querySelector('#sciencePreview')?.textContent.includes('Bytes') &&
      !document.querySelector('#sciencePreview')?.textContent.includes('Illustrative'),
  )
  await snap('data-import')
  await click('ok')
  const g = (await file('measured')).elements[0]
  assert.equal(g.meta.component.params.data, measured)
  assert.equal(g.meta.component.params.demo, false)
  assert(!g.children.some((n) => n.text === 'Illustrative'))
  await click('export')
  await option('scope', 'selection')
  await save('ok', 'measured.svg')
  await click('op:ungroup')
  assert.equal(await data(g.id).count(), 0)
  await click('undo')
  await data(g.id).waitFor()
  pass('实测字节 CSV 替换示意值、重建、组拆解与撤销')
  await key('Escape')
  await click('theme')
  await el('#theme [data-field=fontFamily]').fill('Times New Roman')
  await el('#theme [data-field=fontSize]').fill('18')
  await el('#forceTheme').check()
  await save('downloadTheme', 'sample-theme.json')
  await click('ok')
  assert.equal(await el('#paper text').first().getAttribute('font-size'), '18')
  await open('branches')
  await click('theme')
  await el('#themeFile').setInputFiles('reports/generated/browser/sample-theme.json')
  await page.waitForFunction(() => document.querySelector('#use-fontFamily').checked)
  await click('ok')
  assert.equal((await file('themed')).theme.fontFamily, 'Times New Roman')
  pass('全局字号与文字覆盖、主题跨文件复用')
  await open('fusion')
  await data('text_tokenizer').dblclick()
  const field = el('#fields [data-field=text]')
  await field.fill('Token Mapper')
  const saved = page.waitForEvent('download')
  await field.press('Control+s')
  assert.equal(
    layout(parse(read(await (await saved).path(), 'utf8'))).get('text_tokenizer').node.text,
    'Token Mapper',
  )
  await page.reload()
  await el('[data-go="example:0"]').click()
  await click('new')
  await click('draft')
  await option('draftIndex', '1')
  await click('ok')
  await data('text_tokenizer').getByText('Token Mapper').waitFor()
  const box = await data('text_tokenizer').boundingBox()
  await data('text_tokenizer').dblclick()
  await page.mouse.move(box.x + 25, box.y + 12)
  await page.mouse.down()
  await page.mouse.move(box.x + 53, box.y + 12, { steps: 3 })
  await page.mouse.up()
  const drag = layout(await file('child-drag'))
  assert.notEqual(drag.get('text_tokenizer').node.x, layout(fusion).get('text_tokenizer').node.x)
  assert.equal(drag.get('encoder').node.x, layout(fusion).get('encoder').node.x)
  pass('焦点内快捷保存、跨会话草稿和子项拖动回归')
  for (const which of ['read1', 'read2', 'text']) {
    await el('#openFile').setInputFiles('trials/' + which + '/first.sfig')
    await page.waitForFunction(
      (n) => document.querySelectorAll('#paper [data-id]').length === n,
      layout(parse(read('trials/' + which + '/first.sfig', 'utf8'))).size,
    )
    if (which !== 'text') {
      await click('compare')
      await option('reference', 'branches')
      await el('#refImage').evaluate((i) => i.decode())
      await snap('trial-' + which)
      await key('Escape')
    }
    assert.deepEqual(await file('trial-' + which), parse(read('trials/' + which + '/first.sfig', 'utf8')))
  }
  pass('三份 AI 首稿桌面浏览器导入、对照与无损保存')
  await open('network')
  report.windows = []
  for (const [width, height] of [
    [1280, 800],
    [1024, 720],
    [820, 680],
    [1680, 1050],
  ]) {
    await page.setViewportSize({ width, height })
    await click('fit')
    const metrics = await page.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect()
      return {
        body: document.body.scrollWidth,
        top: document.querySelector('#top').scrollWidth,
        paper: box('#paper').width,
        controlsApart: box('#view').right <= box('#zoom').left || box('#view').bottom <= box('#zoom').top,
        paperClear: box('#paper').top > box('#tools').bottom && box('#paper').bottom < box('#view').top,
        toolOverflow:
          document.querySelector('#tools').scrollWidth - document.querySelector('#tools').clientWidth,
      }
    })
    report.windows.push({ width, height, ...metrics })
    await snap('layout-' + width)
    console.log(width, metrics)
    assert(
      metrics.toolOverflow === 0 &&
        metrics.paperClear &&
        metrics.controlsApart &&
        metrics.body <= width &&
        metrics.top <= width,
    )
  }
  pass('四档桌面布局及工具区域不遮挡画板')
  await page.setViewportSize({ width: 1440, height: 900 })
  const many = {
    version: '1.0',
    name: 'Stress',
    canvas: { width: 1600, height: 1000 },
    elements: Array.from({ length: 40 }, (_, i) => ({
      id: 'row' + i,
      type: 'group',
      x: 0,
      y: i * 25,
      children: Array.from({ length: 50 }, (_, j) => ({
        id: 'b' + i + '_' + j,
        type: 'block',
        x: j * 32,
        w: 31,
        h: 24,
        text: String(j),
        style: { fontSize: 12, strokeWidth: 0.5 },
      })),
    })),
  }
  await click('source')
  await el('#json').fill(JSON.stringify(many))
  const begin = performance.now()
  await click('ok')
  await data('b39_49').waitFor()
  const imported = performance.now() - begin
  await el('[data-layer=row1] span').click()
  const start = performance.now()
  for (let i = 0; i < 5; i++) await key('ArrowRight')
  const edit = (performance.now() - start) / 5
  report.performance = { elements: 2040, importMs: Math.round(imported), avgNudgeMs: Math.round(edit) }
  assert.equal((await file('stress')).elements[1].x, 5)
  console.log(report.performance)
  pass('2040 个图元导入、5 次组微调与可重载保存')
}
