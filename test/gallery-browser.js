// Fresh browser profile, no project or personal library required.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { layout, parse, render } from '../src/engine/index.js'
import { collection, packageLibrary } from '../src/collections.js'

const output = 'reports/gallery/'
mkdirSync(output, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--disable-gpu'] })
const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 920 } })
const errors = [],
  checks = []
const pass = (label) => {
  checks.push(label)
  console.log('PASS', label)
}
page.on('pageerror', (e) => errors.push(e.message))
page.on('request', (r) => {
  if (/^https?:/.test(r.url())) errors.push(r.url())
})
page.setDefaultTimeout(6000)
const el = (s) => page.locator(s)
const go = (k) =>
  el('[data-go="' + k + '"]:visible')
    .first()
    .click()
const act = (k) =>
  el('[data-act="' + k + '"]:visible')
    .first()
    .click()
const dlg = el('dialog.ws-dialog[open]').last()
const ok = () => dlg.locator('[data-choice="0"]').click()
const title = 'Transformer · Attention Is All You Need'
const packs = el('#ws-grid article[data-go^="pack:"]')
const transformer = packs.filter({ hasText: title })
const cards = el('#ws-grid article[data-go^="preview:"]')
const search = el('#ws-page input[type=search]')
const sample = (key) => parse(readFileSync('examples/' + key + '.sfig', 'utf8'))
const checkNav = async () => {
  assert.deepEqual(
    await el('#ws-nav button').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label'))),
    ['首页', '我的项目', '典型图库', '个人模板库', '我的收藏', '回收站', '设置'],
  )
  assert.equal(await el('#ws-nav hr').count(), 1)
}
const snap = async (name) => {
  await page.evaluate(() =>
    Promise.all([...document.querySelectorAll('#ws-grid img')].map((i) => i.decode())),
  )
  await page.screenshot({ path: output + name + '.png' })
}
try {
  await page.goto(pathToFileURL(resolve(process.argv[2] || 'index.html')).href)
  await go('nav:space')
  await checkNav()
  assert.equal(await el('#ws-page h1').innerText(), '我的项目')
  assert.equal(await el('#ws-top strong').innerText(), '我的项目')
  await go('nav:personal')
  await el('#ws-grid .ws-none').waitFor()
  assert.equal(await el('#ws-page h1').innerText(), '个人模板库')
  assert.equal(await el('#ws-top .ws-title').innerText(), '我的项目')
  assert.equal(await el('#ws-top strong').innerText(), '个人模板库')
  assert.match(await el('#ws-grid .ws-none').innerText(), /我的项目.*存为个人模板/)
  pass('默认侧栏仅七项，项目和模板库的页面标题、导航、空状态保持一致')
  assert.equal(await packs.count(), 0)
  await go('nav:gallery')
  await transformer.locator('img').waitFor()
  assert.equal(await transformer.count(), 1)
  assert.equal(await el('#ws-page [data-go=loadPack]').count(), 0)
  await snap('public')
  await search.fill('multi-head attention')
  assert.equal(await cards.count(), 1)
  await search.fill('Transformer')
  assert.equal(await cards.count(), 2)
  await go('star:transformer-2017')
  await transformer.locator('.ws-gold').waitFor()
  await transformer.click()
  await cards.nth(1).locator('img').waitFor()
  assert.equal(await cards.count(), 2)
  for (const width of [1440, 1100, 820]) {
    await page.setViewportSize({ width, height: width === 820 ? 620 : 920 })
    await checkNav()
    assert(await el('#ws-page').evaluate((p) => p.scrollWidth <= p.clientWidth + 1))
    assert(await el('#ws-nav').evaluate((p) => p.scrollWidth <= p.clientWidth + 1))
    await snap('templates-' + width)
  }
  await page.setViewportSize({ width: 1440, height: 920 })
  await go('libraryMore')
  assert.deepEqual(await el('.ws-popup button').allTextContents(), ['导出所选图集'])
  await page.keyboard.press('Escape')
  pass('全新离线环境直接显示一套两图，内置图集只读，三档窗口无横向溢出')
  for (const [i, key, id] of [
    [0, 'transformer', 'input_embedding'],
    [1, 'transformer-attention', 'scale'],
  ]) {
    const doc = sample(key)
    await cards.nth(i).click()
    assert((await dlg.innerText()).includes(doc.meta.source))
    await dlg.locator('[data-choice="1"]').click()
    await el('#work').waitFor()
    assert.equal(await el('#filename').textContent(), doc.name)
    await el('#paper [data-id="' + id + '"]').dblclick()
    const text = el('#fields textarea[data-field="text"]')
    await text.fill('Edited')
    await text.press('Tab')
    await page.keyboard.press('Escape')
    await act('compare')
    await el('#refImage').evaluate((e) => e.decode())
    assert.equal(decodeURIComponent((await el('#refImage').getAttribute('src')).split(',')[1]), render(doc))
    await page.keyboard.press('Escape')
    const download = page.waitForEvent('download')
    await act('save')
    const saved = parse(readFileSync(await (await download).path(), 'utf8'))
    layout(doc).get(id).node.text = 'Edited'
    assert.deepEqual(saved, doc)
    await go('back')
    await cards.nth(1).waitFor()
    pass(key + ' 单处改字、原模板对照、下载重载，其他图元和关系完整')
  }
  // Use a real, deliberately different archive with the same name as the built-in pack.
  const personal = collection(title, [{ title: '独立的个人图稿', doc: sample('branches') }])
  const blob = await packageLibrary(personal)
  await go('nav:personal')
  const chooser = page.waitForEvent('filechooser')
  await go('loadPack')
  await (
    await chooser
  ).setFiles({
    name: 'example.slib',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(await blob.arrayBuffer()),
  })
  await dlg.getByText('导入到个人模板库').waitFor()
  await ok()
  await cards.first().waitFor()
  assert.equal(await cards.count(), 1)
  assert((await cards.first().innerText()).includes('独立的个人图稿'))
  await go('libraryMore')
  await el('.ws-popup').getByText('编辑图集标签').click()
  await dlg.locator('input').fill('独立标签')
  await ok()
  await go('return')
  await transformer.locator('[data-go^="star:"]').click()
  await transformer.locator('.ws-gold').waitFor()
  await page.reload()
  await go('nav:personal')
  await checkNav()
  await transformer.getByText('独立标签').waitFor()
  await snap('personal')
  assert.equal(await packs.count(), 1)
  await go('nav:gallery')
  assert.equal(await transformer.count(), 1)
  await search.fill('独立标签')
  assert.equal(await el('#ws-grid article').count(), 0)
  await go('nav:favorites')
  assert.equal(await transformer.count(), 2)
  assert.equal(await transformer.filter({ hasText: '内置 ·' }).count(), 1)
  assert.equal(await transformer.filter({ hasText: '个人 ·' }).count(), 1)
  pass('同名个人图集重启后保留，标签和搜索互不干扰，收藏可辨来源')
  await go('nav:personal')
  await transformer.click()
  await go('libraryMore')
  await el('.ws-popup').getByText('从个人模板库移除').click()
  await ok()
  await el('#ws-grid .ws-none').waitFor()
  await page.reload()
  await go('nav:favorites')
  assert.equal(await transformer.count(), 1)
  await go('nav:gallery')
  await transformer.click()
  await cards.nth(1).waitFor()
  assert.equal(await cards.count(), 2)
  await cards.first().click()
  assert(!(await dlg.innerText()).includes('Edited'))
  pass('移除个人图集后内置图和内置收藏均保留')
  await page.keyboard.press('Escape')
  await go('nav:home')
  await go('demo')
  const projectCard = el('#ws-files article').first()
  await projectCard.waitFor()
  await checkNav()
  await projectCard.click({ button: 'right' })
  await el('.ws-popup').getByText('存为个人模板').click()
  await dlg.getByLabel('个人模板名称').fill('复用示例')
  await ok()
  await dlg.getByText('保存到个人模板库').waitFor()
  await ok()
  await cards.first().waitFor()
  assert.equal(await el('#ws-top strong').innerText(), '个人模板库')
  assert.equal(await el('#ws-page h1').innerText(), '复用示例')
  await checkNav()
  assert.deepEqual(errors, [])
  pass('项目图稿通过右键存为个人模板，自动进入个人模板库，无网络请求或页面异常')
} catch (e) {
  errors.push(e.message)
  await page.screenshot({ path: output + 'diagnostic.png' })
  throw e
} finally {
  writeFileSync(
    output + 'results.json',
    JSON.stringify({ chrome: browser.version(), offline: true, headed: true, checks, errors }, null, 2),
  )
  await browser.close()
}
