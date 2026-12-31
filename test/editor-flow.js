import assert from 'node:assert/strict'
import { parse, layout } from '../src/engine/index.js'
export async function editorFlow({ page, click, el, save, input, snap, pass }) {
  const key = (k) => page.keyboard.press(k)
  const layer = (id) => el('[data-layer="' + id + '"]')
  const select = (id, shift = false) =>
    layer(id)
      .locator('span')
      .click({ modifiers: shift ? ['Shift'] : [] })
  const get = async (file) => parse(await save('save', file + '.sfig'))
  const field = (k) => el('#fields [data-field="' + k + '"]').first()
  await click('new')
  await click('grid')
  assert(await el('#work.withGrid').count())
  const fitted = await el('#paper').boundingBox()
  await click('plus')
  assert((await el('#paper').boundingBox()).width > fitted.width)
  await click('tool:hand')
  await page.mouse.move(620, 400)
  await page.mouse.down()
  await page.mouse.move(660, 445, { steps: 3 })
  await page.mouse.up()
  const shifted = await el('#paper').boundingBox()
  await click('fit')
  assert.notEqual(shifted.x, (await el('#paper').boundingBox()).x)
  await click('tool:select')
  await click('grid')
  pass('画板网格、平移、缩放和居中复位')
  await input('name', 'Parallel encoders')
  await click('ruler')
  await click('guides')
  await el('#dialog [data-field=gx]').fill('600')
  await click('ok')
  const paper = await el('#paper').boundingBox()
  const coords = (x, y) => [paper.x + (x * paper.width) / 1200, paper.y + (y * paper.height) / 700]
  const drag = async (a, b) => {
    await page.mouse.move(...a)
    await page.mouse.down()
    await page.mouse.move(...b, { steps: 5 })
    await page.mouse.up()
  }
  const blocks = [
    ['Input', 76, 313],
    ['Encoder A', 330, 148],
    ['Encoder B', 330, 478],
    ['Features A', 600, 148],
    ['Features B', 600, 478],
    ['Fusion', 930, 313],
  ]
  for (const [text, x, y] of blocks) {
    await click('tool:block')
    await drag(coords(x, y), coords(x + 168, y + 74))
    await input('text', text)
    if (text.includes('B')) await input('style.fill', '#ccf5e4')
  }
  await click('tool:text')
  await drag(coords(280, 31), coords(920, 94))
  await input('text', 'Parallel feature encoders')
  await input('style.fontSize', 32)
  await drag(coords(305, 128), coords(800, 240))
  assert.equal(await el('.layer.chosen').count(), 2)
  await click('op:group')
  await input('name', 'Branch A')
  await select('block3')
  await select('block5', true)
  await key('Control+g')
  await input('name', 'Branch B')
  const edges = [
    [0, 1],
    [0, 2],
    [1, 3],
    [2, 4],
    [3, 5],
    [4, 5],
  ]
  for (const [i, j] of edges) {
    await click('tool:arrow')
    for (const k of [i, j]) {
      const [, x, y] = blocks[k]
      await page.mouse.click(...coords(x + 80, y + 35))
    }
  }
  await field('fromAnchor').selectOption('right')
  await field('toAnchor').selectOption('bottom')
  await click('bend')
  await input('points', '[[1014,515]]')
  await key('Escape')
  const built = await get('from-blank')
  const idx = layout(built),
    groups = built.elements.filter((n) => n.type === 'group')
  assert.equal(groups.length, 2)
  for (const [i, [from, to]] of edges.entries()) {
    const edge = idx.get('arrow' + (i + 1)).node
    assert.equal(edge.from, 'block' + (from + 1))
    assert.equal(edge.to, 'block' + (to + 1))
  }
  await click('ruler')
  await click('guides')
  await el('#dialog [data-field=gx]').fill('')
  await click('ok')
  await snap('from-blank')
  pass('从空白画板绘制双分支框架，标尺辅助线、框选、编组、跨组连接、锚点折点')
  const [a, b] = groups.map((g) => g.id)
  await select(a)
  await select(b, true)
  await input('w', 555)
  await input('rotation', 12)
  const rotated = layout(await get('rotated'))
  assert.equal(rotated.get(a).node.rotation, 12)
  assert.notEqual(rotated.get(a).w, idx.get(a).w)
  await click('undo')
  await click('undo')
  assert.deepEqual(await get('restored'), built)
  await key('Control+c')
  await key('Control+v')
  const copy = await get('copy')
  assert.equal(copy.elements.length, built.elements.length + 4)
  const clonedEdges = copy.elements.slice(built.elements.length).filter((n) => n.type === 'arrow')
  assert.equal(clonedEdges.length, 2)
  assert(clonedEdges.every((n) => !idx.has(n.from) && !idx.has(n.to)))
  await click('undo')
  await select(a)
  await key('Backspace')
  const removed = await get('deleted')
  assert.equal(removed.elements.filter((n) => n.type === 'arrow').length, 3)
  assert(
    removed.elements
      .filter((n) => n.type === 'arrow')
      .every((n) => idx.get(n.id).node.from === n.from && idx.get(n.id).node.to === n.to),
  )
  await click('undo')
  assert.deepEqual(await get('restored'), built)
  pass('多选缩放旋转，组与内部箭头复制重映射，删除不重连，撤销完整还原')
  await select(a)
  await click('bookmark')
  await click('ok')
  await click('new')
  await click('library')
  await el('button[data-add="0"]').click()
  await el('#paper [data-id]').first().waitFor()
  await click('undo')
  assert.equal(await el('#paper [data-id]').count(), 0)
  await el('.ws-tab').nth(-2).locator('button').first().click()
  assert.deepEqual(await get('restored'), built)
  await page.reload()
  await el('[data-go="example:0"]').click()
  await click('draft')
  await click('ok')
  assert.deepEqual(await get('restored'), built)
  pass('跨文件组件插入和刷新后草稿恢复')
  await click('new')
  await click('tool:path')
  await drag(coords(100, 200), coords(500, 420))
  const first = await el('#paper path').getAttribute('d')
  const pt = await el('.point').first().boundingBox()
  await drag([pt.x + 4, pt.y + 4], [pt.x + 21, pt.y + 13])
  assert.notEqual(await el('#paper path').getAttribute('d'), first)
  await click('tool:free')
  await drag(coords(580, 180), coords(720, 260))
  await el('#imageFile').setInputFiles('references/branches.png')
  await el('#paper image').waitFor()
  await click('tool:rect')
  await drag(coords(850, 180), coords(1080, 310))
  await field('gradient').check()
  await field('style.shadow').check()
  await click('makeStyle')
  await click('ok')
  await click('lock:rect1')
  await key('Delete')
  assert.equal(await el('#paper [data-id=rect1]').count(), 1)
  await click('lock:rect1')
  await click('hide:rect1')
  assert.equal(await el('#paper [data-id=rect1]').count(), 0)
  await click('hide:rect1')
  await key('Escape')
  await snap('tools')
  await click('source')
  const rotatedParent = {
    version: '1.0',
    canvas: { width: 500, height: 300 },
    elements: [
      {
        id: 'rotated',
        type: 'group',
        x: 100,
        y: 100,
        rotation: 90,
        children: [
          { id: 'childA', type: 'rect', w: 20, h: 20 },
          { id: 'childB', type: 'rect', x: 40, w: 20, h: 20 },
        ],
      },
    ],
  }
  await el('#json').fill(JSON.stringify(rotatedParent))
  await click('ok')
  await click('toggle:rotated')
  await select('childB')
  await input('x', 80)
  const altered = await get('rotated-parent')
  assert.deepEqual(layout(altered).get('childA').bounds, layout(rotatedParent).get('childA').bounds)
  await click('lock:childB')
  await select('rotated')
  await input('x', 210)
  assert.equal(await field('x').inputValue(), '100')
  pass('旋转组固定中心，已锁定子项阻止父组属性绕过')
  pass('贝塞尔控制点、自由路径、图片、渐变阴影、命名样式、隐藏锁定')
}
