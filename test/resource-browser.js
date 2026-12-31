// Isolated browser integration for the resource pages. Real project model,
// virtual project directory, temporary editor adapter. No network requests.
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const out = mkdtempSync(tmpdir() + '/ccf-resources-')
const html = out + '/resources.html'
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
  import { Project } from './src/project.js'
  import { virtual,storage } from './src/workfiles.js'
  import { renderResources,resourceActions } from './src/resources.js'
  import { initialTheme,bindRole } from './src/resource-core.js'
  import {patch,layout} from './src/engine/index.js'
  const base={version:'1.0',canvas:{width:560,height:180},elements:[
    {id:'a',type:'block',x:40,y:50,w:165,h:70,text:'Query',style:{fill:'#3268d5',color:'#fff',radius:7}},
    {id:'b',type:'block',x:340,y:50,w:165,h:70,text:'Encoder',style:{fill:'#3268d5',color:'#fff',radius:7}},
    {id:'ab',type:'arrow',from:'a',to:'b',fromAnchor:'right',toAnchor:'left'}]}
  const current={doc:null,id:null,ids:['a','b']}
  async function setup(){
    const p=await new Project(virtual('Fusion','test-project'),async()=>true).load()
    if(!p.record.figures.length){
      await p.enable()
      const bound=bindRole(base,['a'],'fill','Query','#3268d5')
      await p.create({...bound,name:'Architecture'},'architecture')
      await p.create({...bound,name:'Attention'},'attention')
      await p.create({...base,name:'Ablation'},'ablation')
    }
    const ctx=window.ctx={
      project:p.record,
      storage,
      figures:()=>p.rows().map((x,i)=>({...x,dirty:i===1&&window.dirty})),
      read:id=>p.read(id,true),
      save:()=>p.save(),
      write:async(id,doc,stamp)=>{await p.write(id,doc,stamp);if(id===current.id)current.doc=doc},
      create:(...args)=>p.create(...args),
      open:async id=>Object.assign(current,{id,doc:await p.read(id)}),
      current:()=>current,
      commit:(doc,ids)=>Object.assign(current,{doc,ids}),
      pin:src=>window.pinned=src,
      navigate:key=>renderResources(document.querySelector('main'),ctx,key),
      toast:m=>{document.querySelector('output').textContent=m},
      confirm:async m=>true,prompt:async()=>window.answer||'Edition',
      file:{write:async (path,text)=>p.folder.write(path,text,null),read:async path=>(await p.folder.read(path)).text,
      remove:async path=>p.folder.move(path,'.ccf/trash/'+crypto.randomUUID(),(await p.folder.read(path)).stamp)},
    }
    await ctx.open(p.rows()[0].id)
    window.modify=label=>{current.doc=patch(current.doc,'a',{text:label})}
    window.runAction=i=>resourceActions(ctx)[i].run()
    await ctx.navigate('themes')
  }
  setup().then(()=>window.ready=true)
`,
  },
  bundle: true,
  format: 'iife',
  write: false,
  target: 'es2022',
})
writeFileSync(
  html,
  '<!doctype html><meta charset="utf-8"><style>' +
    readFileSync('src/app.css') +
    readFileSync('src/resources.css') +
    'body{overflow:auto;background:#f7f8fa}main{padding:24px 32px;max-width:1120px;margin:auto}output{display:block;text-align:center}</style><main></main><output></output><script>' +
    outputFiles[0].text.replaceAll(/<\/script/gi, '<\\/script') +
    '</script>',
)
const browser = await chromium.launch({
  channel: process.env.BROWSER || 'chrome',
  headless: process.env.HEADLESS === '1',
  args: ['--disable-gpu'],
})
const page = await browser.newPage({ offline: true, viewport: { width: 1120, height: 840 } })
const errors = []
page.setDefaultTimeout(5000)
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.error(e)
})
page.on('request', (r) => {
  if (/^https?:/.test(r.url())) errors.push(r.url())
})
const click = (key) =>
  page
    .locator('[data-res="' + key + '"]:visible')
    .first()
    .click()
const snap = async (name) => {
  await page.evaluate(() =>
    Promise.all(
      [...document.querySelectorAll('.rs-preview')]
        .filter((img) => img.getBoundingClientRect().top < innerHeight)
        .map((img) => img.decode().catch(() => {})),
    ),
  )
  await page.screenshot({ path: out + '/' + name + '.png' })
}
const go = (section) => page.evaluate((s) => ctx.navigate(s), section)
const fire = (i) => page.evaluate((i) => window.runAction(i), i)
const waitDialog = async () => page.locator('dialog[open]').waitFor({ state: 'detached' })
const colors = () =>
  page.evaluate(() =>
    Promise.all(ctx.figures().map(async (f) => (await ctx.read(f.id)).elements[0].style.fill)),
  )
const accept = async () => {
  await click('accept')
  await waitDialog()
}
try {
  await page.goto(pathToFileURL(html).href)
  await page.waitForFunction(() => window.ready)
  console.log(browser.version(), out)
  await snap('themes')
  await page.locator('[name=hex0]').fill('#0e8355')
  await page.evaluate(() => (window.dirty = true))
  await click('preview')
  await page.locator('dialog[open] .rs-card').first().waitFor()
  assert.equal(await page.locator('dialog .rs-card').count(), 2)
  assert(await page.locator('dialog [data-res=accept]').isDisabled())
  await snap('paused')
  await page.locator('dialog [name=row1]').uncheck()
  await accept()
  assert.deepEqual(await colors(), ['#0e8355', '#3268d5', '#3268d5'])
  await page.reload()
  await page.waitForFunction(() => window.ready)
  await click('undo')
  await page.locator('[data-res=undo]').waitFor({ state: 'detached' })
  assert.deepEqual(await colors(), ['#3268d5', '#3268d5', '#3268d5'])
  await fire(0)
  await page.locator('[name=role]').last().selectOption('Candidate')
  await accept()
  assert.equal(await page.evaluate(() => ctx.current().doc.elements[0].style.fill), '#e97736')
  await fire(1)
  await page.locator('dialog [name=name]').fill('Fusion · Tokenizer')
  await accept()
  await go('library')
  await snap('library')
  await click('star')
  await page.locator('.rs-star.on').waitFor()
  await go('library-favorites')
  assert.equal(await page.locator('.rs-card').count(), 1)
  await click('use')
  await page.locator('[name=target]').selectOption({ index: 2 })
  await accept()
  assert.equal(await page.evaluate(() => ctx.current().doc.elements.length), 6)
  for (const label of ['初版', '调整结构', '投稿版']) {
    await page.evaluate((x) => {
      window.answer = x
      window.modify(x)
    }, label)
    await fire(2)
  }
  await go('versions')
  await page.locator('.rs-card input').nth(0).check()
  await page.locator('.rs-card input').nth(2).check()
  await click('compare')
  await snap('compare')
  await page.keyboard.press('Escape')
  await waitDialog()
  await page.locator('[data-res=copy]').nth(2).click()
  await page.waitForFunction(() => ctx.figures().length === 4)
  await page.locator('[data-res=restore]').nth(1).click()
  await page.locator('.rs-card').nth(3).waitFor()
  assert.equal(
    await page.evaluate(async () => (await ctx.read(ctx.figures()[1].id)).elements[0].text),
    '调整结构',
  )
  await go('references')
  const chooser = page.waitForEvent('filechooser')
  await click('add')
  await (await chooser).setFiles('references/fusion.png')
  await page.locator('dialog [name=tags]').fill('风格参考')
  await page.locator('dialog [name=note]').fill('private')
  await accept()
  await click('details')
  await click('ai')
  const text = page.locator('textarea[aria-label="可编辑提示词"]')
  assert.doesNotMatch(await text.inputValue(), /private/)
  await page.locator('dialog [type=checkbox][name=note]').check()
  assert.match(await text.inputValue(), /private/)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await waitDialog()
  await click('pin')
  await page.waitForFunction(() => window.pinned?.startsWith('data:image/png'))
  await snap('references')
  for (const viewport of [
    { width: 880, height: 680 },
    { width: 690, height: 560 },
  ]) {
    await page.setViewportSize(viewport)
    for (const s of ['themes', 'library', 'versions', 'references']) {
      await go(s)
      assert(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        s + ' too wide at ' + viewport.width,
      )
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS theme preview/exclusion, persisted undo, role binding, resource copy, version comparison, fork, restore, private reference and responsive pages',
  )
} catch (e) {
  console.error(
    await page
      .locator('body')
      .innerText()
      .catch(() => ''),
  )
  await snap('error')
  throw e
} finally {
  await browser.close()
}
