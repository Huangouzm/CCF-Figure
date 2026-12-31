// Complete offline application flow. All fixtures live in a fresh browser profile.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { parse, patch, layout } from '../src/engine/index.js'
import { unzip } from '../src/archive.js'

const out = process.env.RESOURCE_REPORT || 'reports/resources'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.BROWSER || 'chrome',
  headless: process.env.HEADLESS === '1',
  args: ['--disable-gpu'],
})
const page = await browser.newPage({ offline: true, viewport: { width: 1420, height: 920 } })
page.setDefaultTimeout(8000)
const evidence = {
  browser: browser.version(),
  headed: process.env.HEADLESS !== '1',
  errors: [],
  requests: [],
  passed: [],
}
console.log(browser.version(), out)
page.on('pageerror', (e) => {
  evidence.errors.push(e.message)
  console.error(e)
})
page.on('request', (r) => {
  if (/^https?:/.test(r.url())) evidence.requests.push(r.url())
})
const pass = (s) => {
  console.log('✓', s)
  evidence.passed.push(s)
}
const el = (s) => page.locator(s)
const wait = (selector) => el(selector).first().waitFor()
const absent = (selector) => el(selector).first().waitFor({ state: 'hidden' })
const click = (selector) => el(selector).first().click()
const ws = (k) => click('[data-go="' + k + '"]:visible')
const nav = (k) => ws('nav:' + k)
const res = (k) => click('[data-res="' + k + '"]:visible')
const yes = () => click('dialog.ws-dialog[open] [data-choice="0"]')
const accept = async () => {
  await res('accept')
  await absent('dialog.rs[open]')
}
const snap = async (name) => {
  await absent('#toast.visible')
  await page.evaluate(() =>
    Promise.all(
      [...document.querySelectorAll('.rs-preview')]
        .filter((img) => img.getBoundingClientRect().top < innerHeight)
        .map((img) => img.decode().catch(() => {})),
    ),
  )
  await page.screenshot({ path: resolve(out, name + '.png'), animations: 'disabled' })
}
const field = async (name, value) =>
  el('[name="' + name + '"]:visible')
    .first()
    .fill(value)
const choose = async (button, files) => {
  const picker = page.waitForEvent('filechooser')
  await button()
  await (await picker).setFiles(files)
}
async function createLocal(name) {
  await nav('space')
  await ws('local')
  await el('dialog.ws-dialog[open] input').fill(name)
  await yes()
  await el('#ws-page h2').filter({ hasText: name }).first().waitFor()
  await wait('#ws-files')
}
const doc = (name) => parse(readFileSync('examples/' + name + '.sfig', 'utf8'))
const fixture = (key, doc) => ({
  name: key + '.sfig',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(doc)),
})
async function importFiles(items) {
  await choose(() => ws('import'), items)
  await wait('#ws-plan')
  await yes()
  await el('#ws-files article')
    .nth(items.length - 1)
    .waitFor()
}
const open = async (path) => {
  await el('#ws-files .ws-card').filter({ hasText: path }).first().click()
  await wait('#tabstrip [data-go=resources]:visible')
}
const pickLayer = async (id) => {
  await el('#layerSearch').fill(id)
  await click('[data-layer="' + id + '"] .layer-name')
}
const editorMenu = async (label) => {
  await ws('resources')
  await el('.ws-popup button').filter({ hasText: label }).click()
}
const save = async () => {
  await click('[data-act=save]:visible')
  await page.waitForFunction(() => !document.querySelector('.ws-tab.is-current').textContent.includes('•'))
}
const bind = async (file, id) => {
  await open(file)
  await pickLayer(id)
  await editorMenu('绑定角色色')
  await el('dialog.rs [name=channel]').selectOption('fill')
  await el('dialog.rs [name=role]').selectOption('Query')
  await accept()
  await save()
  await ws('back')
}
const getColor = (id) => el('#paper [data-id="' + id + '"] rect').getAttribute('fill')
const download = async (fn) => {
  const next = page.waitForEvent('download')
  await fn()
  const result = await next
  return readFileSync(await result.path())
}
const version = async (name) => {
  await editorMenu('保存命名版本')
  await el('dialog.ws-dialog[open] input').fill(name)
  await yes()
  await page.getByText('已保存命名版本「' + name + '」', { exact: true }).waitFor()
}
async function editLabel(text) {
  const input = el('#fields textarea[data-field=text]')
  await input.fill(text)
  await input.press('Tab')
}
try {
  await page.addInitScript(() => {
    window.ccfShowExtensionNav = true
  })
  await page.goto(pathToFileURL(resolve('index.html')).href)
  await createLocal('Fusion')
  const original = doc('fusion')
  await importFiles([
    fixture('framework', original),
    fixture('attention', doc('attention')),
    fixture('branches', patch(doc('branches'), 'fusion', { style: { fill: '#3268d5' } })),
  ])
  await bind('framework.sfig', 'text_tokenizer')
  await bind('attention.sfig', 'projection_Q')
  await nav('themes')
  await field('hex0', '#28a784')
  await snap('themes')
  await res('preview')
  await wait('dialog.rs .rs-card')
  assert.equal(await el('dialog.rs .rs-card').count(), 2)
  assert(!/branches/.test(await el('dialog.rs').innerText()))
  await snap('preview')
  await accept()
  await nav('space')
  await open('framework.sfig')
  assert.equal(await getColor('text_tokenizer'), '#28a784')
  await ws('back')
  await open('attention.sfig')
  assert.equal(await getColor('projection_Q'), '#28a784')
  await ws('back')
  await page.reload()
  await ws('recent:0')
  await nav('themes')
  await res('undo')
  await yes()
  await absent('[data-res=undo]')
  await nav('space')
  await open('attention.sfig')
  assert.equal(await getColor('projection_Q'), '#3268d5')
  await ws('back')
  await open('branches.sfig')
  assert.equal(await getColor('fusion'), '#3268d5')
  await ws('back')
  await open('framework.sfig')
  assert.equal(await getColor('text_tokenizer'), '#3268d5')
  pass('三图中两张绑定 Query，预览和应用只更新绑定图稿，重开项目后批量撤回')
  await pickLayer('text_tokenizer')
  await version('初版')
  await editLabel('Token Encoder')
  await save()
  await version('调整分支')
  await editLabel('Token Mapper')
  await save()
  await version('投稿版')
  await editorMenu('查看历史版本')
  await el('.rs [name=kind]').selectOption('manual')
  await el('.rs-card').filter({ hasText: '初版' }).locator('input').check()
  await el('.rs-card').filter({ hasText: '投稿版' }).locator('input').check()
  await res('compare')
  await wait('dialog.rs[open]')
  await snap('versions')
  await page.keyboard.press('Escape')
  await el('.rs-card').filter({ hasText: '初版' }).locator('[data-res=copy]').click()
  await yes()
  await wait('#tabstrip [data-go=resources]:visible')
  assert.equal(await el('#paper [data-id=text_tokenizer] text').textContent(), 'Tokenizer')
  await ws('back')
  await nav('versions')
  const opt = el('.rs [name=figure] option').filter({ hasText: 'framework.sfig' }).first()
  await el('.rs [name=figure]').selectOption(await opt.getAttribute('value'))
  await el('.rs-card').filter({ hasText: '调整分支' }).locator('[data-res=restore]').click()
  await yes()
  await el('.rs-card').filter({ hasText: '恢复前' }).waitFor()
  await el('.rs-card').filter({ hasText: '投稿版' }).waitFor()
  assert.equal(await el('.rs-card').filter({ hasText: '投稿版' }).count(), 1)
  await nav('space')
  await open('framework.sfig')
  assert.equal(await el('#paper [data-id=text_tokenizer] text').textContent(), 'Token Encoder')
  pass('保存初版、调整分支、投稿版，比较两版、创建独立分支、恢复中间版本并保留投稿版和恢复前快照')
  await pickLayer('text_tokenizer')
  await el('#layerSearch').fill('text_encoder')
  await el('[data-layer=text_encoder] .layer-name').click({ modifiers: ['Shift'] })
  await editorMenu('存为资源或模板')
  await field('name', 'Fusion encoder')
  await accept()
  await ws('back')
  await nav('references')
  await choose(() => res('add'), 'references/fusion.png')
  await field('name', 'Fusion')
  await field('tags', '结构 · 色板')
  await accept()
  await res('pin')
  await wait('#pinned img')
  await snap('pinned')
  const svg = await download(async () => {
    await click('[data-act=export]:visible')
    await click('#dialog [data-act=ok]')
  })
  assert(!svg.toString('utf8').includes(readFileSync('references/fusion.png').toString('base64')))
  pass('从参考图库固定 Fusion 对照图并导出 SVG，导出物不含参考 PNG')
  await ws('back')
  await createLocal('Methods')
  await importFiles([fixture('comparison', doc('branches'))])
  await nav('library')
  await wait('.rs [data-res=use]')
  await snap('library')
  const card = el('.rs-card').filter({ hasText: 'Fusion encoder' }).first()
  await card.locator('[data-res=use]').click()
  const target = el('dialog.rs select[name=target]')
  await target.selectOption({ index: 1 })
  await accept()
  const connector = el('#paper [data-id=encode_text_copy] polyline')
  await connector.waitFor({ state: 'attached' })
  assert(await connector.evaluate((e) => e.getTotalLength() > 0 && e.getAttribute('stroke') !== 'none'))
  await pickLayer('text_tokenizer_copy')
  await editLabel('New Tokens')
  await save()
  await ws('back')
  await nav('library')
  await card.locator('[data-res=more]').click()
  await res('export')
  const zip = await download(() => click('dialog.rs[open]:last-of-type [data-res=accept]'))
  const files = await unzip(new Blob([zip]))
  const part = parse(new TextDecoder().decode(files['figure.sfig']))
  assert.equal(layout(part).get('text_tokenizer').node.text, 'Token Encoder')
  const edge = layout(part).get('encode_text').node
  assert.equal(edge.from, 'text_tokenizer')
  assert.equal(edge.to, 'text_encoder')
  await page.keyboard.press('Escape')
  await absent('dialog.rs[open]')
  await nav('space')
  await el('.ws-project button').filter({ hasText: 'Fusion' }).first().click()
  await open('framework.sfig')
  assert.equal(await el('#paper [data-id=text_tokenizer] text').textContent(), 'Token Encoder')
  pass('带连线选区存为个人资源，跨项目插入、修改后核对资源包连接与原稿均保留')
  assert.deepEqual(evidence.errors, [])
  assert.deepEqual(evidence.requests, [])
  writeFileSync(resolve(out, 'result.json'), JSON.stringify(evidence, null, 2) + '\n')
} catch (e) {
  console.error((await el('body').innerText()).slice(-1300))
  await page.screenshot({ path: resolve(mkdtempSync(resolve(tmpdir(), 'ccf-test-')), 'error.png') })
  throw e
} finally {
  await browser.close()
}
