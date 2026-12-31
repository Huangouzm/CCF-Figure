// Isolated stage 6 integration. Use a browser-private directory to avoid
// granting the test access to the author's files or invoking a native picker.
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { readFileSync as read, writeFileSync as write, mkdtempSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { unzip } from '../src/archive.js'

const temp = mkdtempSync(resolve(tmpdir(), 'ccf-paper-'))
const output = process.env.PAPER_REPORT || temp
mkdirSync(output, { recursive: true })
console.log('Evidence:', output)
const fixture = resolve(temp, 'paper.html')
const docs = Object.fromEntries(
  ['fusion', 'attention', 'network', 'ablation', 'forecast', 'motivation'].map((k, i) => [
    ['framework', 'mechanism', 'network', 'ablation', 'forecast', 'motivation'][i],
    JSON.parse(read('examples/' + k + '.sfig', 'utf8')),
  ]),
)
const code = `
import {renderPaper} from './src/paper.js'
import {download} from './src/ui.js'
const docs=window.docs=JSON.parse(document.querySelector('#source').textContent)
const project=window.project={name:'Fusion',id:'test',figures:Object.entries(docs).map(([id,d])=>({id,path:id+'.sfig',title:d.name}))}
const store=new Map()
const locate=async path=>{
  let dir=await navigator.storage.getDirectory()
  const folders=path.split('/'),name=folders.pop()
  for(const folder of folders)dir=await dir.getDirectoryHandle(folder,{create:true})
  return {dir,name}
}
const stamp=f=>f.lastModified+'-'+f.size
async function scan(dir,prefix=''){
 const rows=[]
 for await(const h of dir.values()){
   if(h.kind==='file')rows.push({path:prefix+h.name,stamp:stamp(await h.getFile())})
   else rows.push(...await scan(h,prefix+h.name+'/'))
 }
 return rows
}
const folder=window.folder={
 name:'Submission',token:'browser-private',
 scan:async()=>scan(await navigator.storage.getDirectory()),
 write:async(path,blob,expected)=>{
   if(window.fail===path)throw Error('测试写入失败')
   const {dir,name}=await locate(path)
   let prior
   try{prior=await dir.getFileHandle(name)}catch(err){if(err.name!=='NotFoundError')throw err}
   if((prior?stamp(await prior.getFile()):null)!==expected)throw Error('写入前已变化')
   const handle=prior||await dir.getFileHandle(name,{create:true})
   const writer=await handle.createWritable()
   await writer.write(blob);await writer.close()
   return {stamp:stamp(await handle.getFile())}
 },
 remove:async path=>{const {dir,name}=await locate(path);await dir.removeEntry(name)}
}
const ctx={
 project,figures:()=>project.figures,read:async id=>docs[id],save:async()=>{},
 storage:{get:async key=>store.get(key),set:async(key,v)=>store.set(key,v)},
 directorySupported:true,pickDirectory:async()=>folder,open:async(...args)=>window.located=args,
 download,toast:console.log,confirm:async()=>true
}
window.loadPaper=()=>renderPaper(document.querySelector('main'),ctx)
window.loadPaper()
`
const bundle = await build({
  stdin: { contents: code, resolveDir: resolve('.') },
  bundle: true,
  minify: true,
  format: 'iife',
  write: false,
})
write(
  fixture,
  '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>' +
    ['app', 'paper'].map((k) => read('src/' + k + '.css', 'utf8')).join('\n') +
    'body{background:#f6f8fb;overflow:auto}main{max-width:1100px;padding:30px;margin:auto}</style><main></main><script type="application/json" id="source">' +
    JSON.stringify(docs).replaceAll('<', '\\u003c') +
    '</script><script>' +
    bundle.outputFiles[0].text.replaceAll(/<\/script/gi, '<\\/script') +
    '</script>',
)
const browser = await chromium.launch({
  channel: process.env.BROWSER || 'chrome',
  headless: process.env.HEADLESS === '1',
  args: ['--disable-gpu'],
})
const page = await browser.newPage({ viewport: { width: 1248, height: 930 }, offline: true })
page.setDefaultTimeout(8000)
// OPFS requires a non-file origin. Fulfil this one local URL directly from
// the fixture while the browser remains offline. No server is started.
const testUrl = 'http://127.0.0.1/paper.html'
await page.route(testUrl, (route) =>
  route.fulfill({ path: fixture, contentType: 'text/html; charset=utf-8' }),
)
const errors = [],
  net = [],
  passed = []
const report = (s) => {
  console.log(s)
  passed.push(s)
}
page.on('pageerror', (ex) => {
  errors.push(ex.message)
  console.error(ex.message)
})
page.on('request', (r) => {
  if (testUrl !== r.url() && /^https?:/.test(r.url())) net.push(r.url())
})
const loc = (s) => page.locator(s)
const dialog = 'dialog[open]'
const click = (k, prefix = '') =>
  loc(prefix + ' [data-paper="' + k + '"]:visible')
    .first()
    .click()
const capture = (name) =>
  page.screenshot({ path: resolve(output, name + '.png'), animations: 'disabled', fullPage: true })
const ok = () => click('confirm', dialog)
const close = () => click('dismiss', dialog)
const ready = async () => loc('.pp-root[aria-busy=true]').waitFor({ state: 'hidden' })
const card = (i) => '.pp-card[data-index="' + i + '"]'
async function edit(i, props) {
  await ready()
  await click('edit', card(i))
  for (const [name, v] of Object.entries(props)) {
    const field = loc(dialog + ' [name="' + name + '"]')
    if ((await field.evaluate((t) => t.tagName)) === 'SELECT') await field.selectOption(v)
    else await field.fill(v)
  }
  await ok()
  await loc(dialog).waitFor({ state: 'hidden' })
}
async function preview(mode) {
  await ready()
  await click('run')
  await loc(dialog + ' [value="' + mode + '"]').check()
  await ok()
  await loc(dialog + ' h2')
    .filter({ hasText: '核对交付内容' })
    .waitFor()
  await ready()
}
async function confirmExport() {
  if (await loc(dialog + ' [data-ack]').count()) await loc(dialog + ' [data-ack]').check()
  await ok()
  await loc(dialog + ' h2')
    .filter({ hasText: '导出结果' })
    .waitFor()
}
async function loadReference(file) {
  const picker = page.waitForEvent('filechooser')
  await click('base')
  await (await picker).setFiles(file)
}
async function getZip(mode, name) {
  await preview(mode)
  const download = page.waitForEvent('download')
  await confirmExport()
  await close()
  const saved = resolve(output, name + '.zip')
  await (await download).saveAs(saved)
  return unzip(new Blob([read(saved)]))
}
async function dirExport(count) {
  await preview('pending')
  assert.equal(await loc(dialog + ' .pp-files>b,' + dialog + ' .pp-files div>b').count(), count)
  await confirmExport()
  await close()
}
try {
  await page.goto(testUrl)
  await click('add')
  for (let i = 0; i < 5; i++) await loc('[data-add="' + i + '"]').check()
  await ok()
  await loc(card(4)).waitFor()
  await edit(0, {
    columns: 'double',
    caption: 'Fusion overview. Escaped labels for testing (10% A_B & #1 $x$ {Q} ~ ^ \\source)',
  })
  await click('check')
  await loc(dialog + ' details')
    .first()
    .locator('summary')
    .click()
  await loc(dialog + ' [data-locate]')
    .first()
    .click()
  assert.ok((await page.evaluate(() => window.located))[0])
  report('Preflight issue location')
  const full = await getZip('all', 'first')
  assert.equal(Object.keys(full).length, 7)
  await loadReference(resolve(output, 'first.zip'))
  await loc('.pp-destname').filter({ hasText: 'first.zip' }).waitFor()
  await click('add')
  await loc('[data-add]').check()
  await ok()
  await loc(card(5)).dragTo(loc(card(0)))
  await loc(card(0)).filter({ hasText: 'motivation.pdf' }).waitFor()
  await capture('paper')
  const increment = await getZip('pending', 'insert')
  assert.deepEqual(Object.keys(increment).sort(), [
    'ccf-figures.json',
    'figures.tex',
    'figures/motivation.pdf',
  ])
  report('5 PDF files, insertion via drag and drop, incremental ZIP')
  await edit(5, { caption: 'Illustrative forecasts across four variables' })
  const submission = await getZip('all', 'submission')
  await loadReference(resolve(output, 'submission.zip'))
  await loc('.pp-destname').filter({ hasText: 'submission.zip' }).waitFor()
  await edit(1, { caption: 'Caption only' })
  const caption = await getZip('pending', 'caption')
  assert.deepEqual(Object.keys(caption).sort(), ['ccf-figures.json', 'figures.tex'])
  assert.equal(Object.keys(submission).length, 8)
  report('Caption-only incremental ZIP retains every original PDF')
  await edit(2, { format: 'svg', transparent: 'true' })
  await edit(3, { format: 'png', transparent: 'true' })
  const mixed = await getZip('all', 'mixed')
  assert.ok(mixed['figures/mechanism.svg'] && mixed['figures/network.png'])
  await page.setViewportSize({ width: 630, height: 760 })
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth),
  )
  await capture('narrow')
  await page.setViewportSize({ width: 1248, height: 930 })
  report('Mixed-format ZIP, transparent PNG + SVG, compact layout')
  await click('choose')
  await ready()
  assert.equal(await loc('.pp-root>.pp-error').textContent(), '')
  await loc('.pp-destname')
    .filter({ hasText: /Submission$/ })
    .waitFor()
  await dirExport(7)
  assert.equal(await loc('.pp-card .pp-good').count(), 6)
  const before = await page.evaluate(() => window.folder.scan())
  await edit(3, { caption: 'Caption only on disk' })
  await dirExport(1)
  await page.evaluate(() => {
    window.docs.framework.styles.peach.fill = '#d0a7d2'
  })
  await dirExport(1)
  const after = await page.evaluate(() => window.folder.scan())
  assert.deepEqual(
    after
      .filter((f) => f.stamp !== before.find((b) => b.path === f.path)?.stamp)
      .map((f) => f.path)
      .sort(),
    ['figures.tex', 'figures/framework.pdf'],
  )
  await page.evaluate(() => window.folder.remove('figures/forecast.pdf'))
  await dirExport(1)
  report('Browser private directory, caption edit, figure edit, missing file repair')
  await page.evaluate(() => {
    window.fail = 'figures/framework.pdf'
    window.docs.framework.styles.peach.fill = '#dcddee'
    window.docs.network.elements[0].hidden = true
  })
  await dirExport(2)
  await loc('.pp-history').filter({ hasText: '失败 1' }).waitFor()
  await page.evaluate(() => {
    window.fail = null
  })
  await click('retry')
  await loc(dialog + ' h2')
    .filter({ hasText: '核对交付内容' })
    .waitFor()
  assert.equal(await loc(dialog + ' .pp-files div>b').count(), 1)
  await confirmExport()
  await close()
  await page.evaluate(() => window.loadPaper())
  await click('last')
  await loc('.pp-card .pp-good').nth(5).waitFor()
  report('Injected single-file write failure, retry and reopen previous destination')
  assert.deepEqual(net, [])
  assert.deepEqual(errors, [])
  write(
    resolve(output, 'paper-browser.json'),
    JSON.stringify(
      {
        browser: browser.version(),
        headed: process.env.HEADLESS !== '1',
        mode: 'isolated component in Chrome, offline 127.0.0.1 fixture via Playwright, OPFS target',
        net,
        errors,
        passed,
      },
      null,
      2,
    ),
  )
} catch (ex) {
  await capture('failure')
  console.error((await loc('body').innerText()).slice(-1600))
  throw ex
} finally {
  await browser.close()
}
