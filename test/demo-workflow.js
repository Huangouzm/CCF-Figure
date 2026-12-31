import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { unzip } from '../src/archive.js'
import { unpackBackup } from '../src/project.js'

const out = 'reports/fusion/'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: false, args: ['--disable-gpu'] })
const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 948 } })
const L = (s) => page.locator(s)
const info = { version: browser.version(), checks: [], errors: [] }
const check = (x) => {
  console.log('PASS', x)
  info.checks.push(x)
}
page.on('pageerror', (e) => info.errors.push(e.message))
page.on('request', (r) => {
  if (/^https?:/.test(r.url())) info.errors.push(r.url())
})
page.setDefaultTimeout(9000)
const click = (s) => L(s).first().click()
const go = (k) => click('[data-go="' + k + '"]:visible')
const nav = (k) => go('nav:' + k)
const ok = () => click('.ws-dialog[open] [data-choice="0"]')
const pp = (k) => click('[data-paper="' + k + '"]:visible')
const dialog = L('dialog.pp-dialog[open]')
const snap = async (name) => {
  await page.waitForTimeout(240)
  await page.screenshot({ path: out + name + '.png' })
}
async function take(file, action) {
  const dl = page.waitForEvent('download', { timeout: 18000 })
  await action()
  await (await dl).saveAs(out + file)
  return new Blob([readFileSync(out + file)])
}
const cards = L('#ws-files .ws-card')
const chosen = async (k) => {
  const wait = page.waitForEvent('filechooser')
  await k()
  return await wait
}
async function paperZip(file, mode) {
  await pp('run')
  await dialog.locator('[value="' + mode + '"]').check()
  await pp('confirm')
  await dialog.getByText('核对交付内容').waitFor()
  if (await dialog.locator('[data-ack]').count()) await dialog.locator('[data-ack]').check()
  const result = await take(file, () => pp('confirm'))
  await dialog.getByText('导出结果').waitFor()
  await pp('dismiss')
  return unzip(result)
}
async function loadBase(file = 'fusion-submission.zip') {
  await (await chosen(() => pp('base'))).setFiles(out + file)
  await L('.pp-destname').getByText(file, { exact: false }).waitFor()
}
try {
  await page.addInitScript(() => {
    window.ccfShowExtensionNav = true
  })
  await page.goto(pathToFileURL(resolve('index.html')).href)
  await go('demo')
  await cards.nth(5).waitFor()
  assert.equal(await cards.count(), 6)
  await snap('project')
  await nav('versions')
  await L('.rs-card').nth(2).waitFor()
  await nav('space')
  const framework = cards.filter({ hasText: 'framework.sfig' }).first()
  for (const mode of ['连同历史版本复制', '创建独立副本']) {
    const n = await cards.count()
    await framework.click({ button: 'right' })
    await L('.ws-popup button').getByText(mode).click()
    await cards.nth(n).waitFor()
  }
  await nav('paper')
  await L('.pp-card').nth(4).waitFor()
  assert.equal(await L('.pp-card').count(), 5)
  await pp('add')
  await dialog.locator('label').filter({ hasText: 'motivation.sfig' }).locator('input').check()
  await pp('confirm')
  const rows = L('.pp-card')
  await rows.filter({ hasText: 'motivation.pdf' }).dragTo(rows.first())
  await rows.first().filter({ hasText: 'motivation.pdf' }).waitFor()
  await rows.nth(1).filter({ hasText: 'fig:framework' }).waitFor()
  await nav('space')
  const backup = await take('project.zip', async () => {
    await go('backup')
    await ok()
  })
  const { project } = await unpackBackup(backup)
  assert.equal(project.figures.length, 8)
  assert.equal(project.resources.versions.length, 6)
  assert.equal(project.resources.versions.filter((v) => v.figureId === project.figures[6].id).length, 3)
  assert.equal(project.resources.versions.filter((v) => v.figureId === project.figures[7].id).length, 0)
  check('示例六图、普通与完整复制、五图增加动机图后标签稳定')
  await (await chosen(() => go('loadBackup'))).setFiles(out + 'project.zip')
  await ok()
  await L('.ws-dialog').getByText('发现相同项目').waitFor()
  await click('.ws-dialog [data-choice="1"]')
  await cards.nth(7).waitFor()
  await page.waitForTimeout(350)
  await page.reload()
  await go('recent:0')
  await cards.nth(7).waitFor()
  assert.equal(await L('[data-go^="relink:"]').count(), 0)
  await nav('versions')
  await L('.rs-card').nth(2).waitFor()
  await nav('paper')
  await rows.nth(5).waitFor()
  assert.equal(await rows.count(), 6)
  await snap('paper')
  const full = await paperZip('fusion-submission.zip', 'all')
  assert.equal(Object.keys(full).length, 8)
  assert.match(new TextDecoder().decode(full['figures.tex']), /fig:framework/)
  check('迁移完整备份后重启，核对版本与六图投稿包')
  await nav('themes')
  await L('.rs [name=hex0]').fill('#16896c')
  await click('[data-res=preview]')
  await L('dialog.rs .rs-card').nth(1).waitFor()
  assert.equal(await L('dialog.rs .rs-card').count(), 4)
  for (const file of ['framework 2.sfig', 'framework 3.sfig'])
    await L('dialog.rs .rs-card').filter({ hasText: file }).locator('input[type=checkbox]').uncheck()
  await L('dialog.rs [data-res=accept]').filter({ hasText: '2 张' }).waitFor()
  await click('dialog.rs [data-res=accept]')
  await L('dialog.rs[open]').waitFor({ state: 'hidden' })
  await nav('paper')
  await loadBase()
  const delta = await paperZip('theme-update.zip', 'pending')
  assert.deepEqual(Object.keys(delta).sort(), [
    'ccf-figures.json',
    'figures/attention.pdf',
    'figures/framework.pdf',
  ])
  check('手动排除两张副本，角色色变更仅更新两张绑定图稿')
  await paperZip('after-theme.zip', 'all')
  await nav('space')
  await framework.click()
  await L('#paper [data-id=text_tokenizer]').dblclick()
  await L('#fields textarea[data-field=text]').fill('Split tokens')
  await L('#fields textarea[data-field=text]').press('Tab')
  await click('[data-act=save]:visible')
  await page.waitForFunction(() => !document.querySelector('.ws-tab.is-current').textContent.includes('•'))
  await go('back')
  await nav('paper')
  await loadBase('after-theme.zip')
  const changed = await paperZip('final-update.zip', 'pending')
  assert.deepEqual(Object.keys(changed).sort(), ['ccf-figures.json', 'figures/framework.pdf'])
  check('对照最新完整包，再次编辑时只更新框架图')
  assert.deepEqual(info.errors, [])
} catch (err) {
  console.error((await L('body').innerText()).slice(-640))
  await snap('diagnostic')
  throw err
} finally {
  writeFileSync(out + 'workflow.json', JSON.stringify(info, null, 2))
  await browser.close()
}
