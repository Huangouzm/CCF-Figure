// Drive the packaged offline application. Only the source files under examples/
// are read, and all editing is confined to a temporary Chrome profile.
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { unzip } from '../src/archive.js'

const out = process.env.PAPER_REPORT || mkdtempSync(resolve(tmpdir(), 'ccf-paper-ui-'))
mkdirSync(out, { recursive: true })
console.log('Workstation evidence:', out)
const browser = await chromium.launch({
  headless: process.env.HEADLESS === '1',
  channel: process.env.BROWSER || 'chrome',
  args: ['--disable-gpu'],
})
const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 960 } })
const report = { browser: browser.version(), headed: process.env.HEADLESS !== '1', passed: [], errors: [] }
page.setDefaultTimeout(10000)
page.on('pageerror', (e) => report.errors.push(e.message))
page.on('request', (r) => {
  if (/^https?:/.test(r.url())) report.errors.push(r.url())
})
const el = (s) => page.locator(s)
const click = (s) => el(s).first().click()
const ws = (k) => click('[data-go="' + k + '"]:visible')
const pp = (k) => click('[data-paper="' + k + '"]:visible')
const modal = el('dialog.pp-dialog[open]')
const yes = () => click('dialog.ws-dialog[open] [data-choice="0"]')
const shots = async (name) => {
  await page.waitForTimeout(200)
  await page.screenshot({ path: resolve(out, 'workbench-' + name + '.png'), animations: 'disabled' })
}
const paper = async () => {
  await el('#ws-nav button').filter({ hasText: '论文视图' }).click()
  await el('.pp-heading').waitFor()
}
const navAfterEdit = async () => {
  await ws('back')
  await el('#ws-top:visible').waitFor()
  if (!(await el('#ws-nav .is-current').filter({ hasText: '论文视图' }).count())) await paper()
  await el('.pp-card').nth(5).waitFor()
}
async function loadReference(file) {
  const picker = page.waitForEvent('filechooser')
  await pp('base')
  await (await picker).setFiles(file)
}
async function getZip(filename, mode, dirty = false) {
  await pp('run')
  await modal.locator('[value="' + mode + '"]').check()
  await pp('confirm')
  if (dirty) {
    await modal.locator('[data-save]').waitFor()
    await pp('confirm')
  }
  await modal.locator('h2').filter({ hasText: '核对交付内容' }).waitFor()
  if (await modal.locator('[data-ack]').count()) await modal.locator('[data-ack]').check()
  await shots('preview')
  const pending = page.waitForEvent('download')
  await pp('confirm')
  const dest = resolve(out, filename)
  await (await pending).saveAs(dest)
  await modal.locator('h2').filter({ hasText: '导出结果' }).waitFor()
  await pp('dismiss')
  return unzip(new Blob([readFileSync(dest)]))
}
const pass = (text) => {
  report.passed.push(text)
  console.log(text)
}
const figureName = ['framework', 'mechanism', 'network', 'ablation', 'forecast', 'motivation']
const docs = ['fusion', 'attention', 'network', 'ablation', 'forecast', 'motivation'].map((file, i) => ({
  name: figureName[i] + '.sfig',
  mimeType: 'application/json',
  buffer: readFileSync('examples/' + file + '.sfig'),
}))
try {
  await page.addInitScript(() => {
    window.ccfShowExtensionNav = true
  })
  await page.goto(pathToFileURL(resolve('index.html')).href)
  await ws('nav:space')
  await ws('local')
  await el('dialog.ws-dialog input').fill('Fusion')
  await yes()
  await el('#ws-files').waitFor()
  const picker = page.waitForEvent('filechooser')
  await ws('import')
  await (await picker).setFiles(docs)
  await el('#ws-plan').waitFor()
  await yes()
  await el('#ws-files article').nth(5).waitFor()
  await paper()
  await pp('add')
  await modal.locator('[data-all]').check()
  await pp('confirm')
  const cards = el('.pp-card')
  await cards.nth(5).waitFor()
  await cards.filter({ hasText: 'framework.pdf' }).locator('[data-paper="edit"]').first().click()
  await modal.locator('[name="columns"]').selectOption('double')
  await modal.locator('[name="label"]').fill('fig:network')
  await pp('confirm')
  await modal.getByText(/标签重复/).waitFor()
  await modal.locator('[name="label"]').fill('fig:framework')
  await modal.locator('[name="caption"]').fill('Feature encoding & activity classification')
  await pp('confirm')
  await modal.waitFor({ state: 'hidden' })
  await cards.filter({ hasText: 'motivation.pdf' }).dragTo(cards.first())
  await cards.first().filter({ hasText: 'motivation.pdf' }).waitFor()
  await page.reload()
  await ws('recent:0')
  await el('#ws-files article').nth(5).waitFor()
  await paper()
  await cards.nth(1).filter({ hasText: 'framework.pdf' }).waitFor()
  assert.match(await cards.nth(1).innerText(), /双栏 178 mm/)
  pass('Reloaded six ordered figures with independent labels and settings')
  for (const width of [1440, 1024, 820]) {
    await page.setViewportSize({ width, height: width === 820 ? 680 : 960 })
    await shots(width)
    assert.ok(await el('#ws-page').evaluate((main) => main.scrollWidth <= main.clientWidth + 1))
  }
  await page.setViewportSize({ width: 1440, height: 960 })
  pass('Paper view fits 1440, 1024 and 820 px windows')
  const full = await getZip('workbench.zip', 'all')
  assert.equal(Object.keys(full).length, 8)
  await cards.nth(1).locator('.pp-thumb').click()
  await el('#paper [data-id=text_tokenizer]').dblclick()
  const field = el('#fields textarea[data-field=text]')
  await field.fill('Split tokens')
  await field.press('Tab')
  await navAfterEdit()
  await cards.nth(1).filter({ hasText: '未保存' }).waitFor()
  await loadReference(resolve(out, 'workbench.zip'))
  await el('.pp-destname').filter({ hasText: 'workbench.zip' }).waitFor()
  const delta = await getZip('workbench-update.zip', 'pending', true)
  assert.deepEqual(Object.keys(delta).sort(), ['ccf-figures.json', 'figures/framework.pdf'])
  pass('Saved pending editor change at export, updated only framework.pdf')
  assert.deepEqual(report.errors, [])
  writeFileSync(resolve(out, 'paper-workbench.json'), JSON.stringify(report, null, 2))
} catch (ex) {
  await shots('failure')
  console.error((await el('body').innerText()).slice(-900))
  throw ex
} finally {
  await browser.close()
}
