import { buildDemo } from './demo-project.js'
import { zipSync, strToU8 } from 'fflate'
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFileSync as read, writeFileSync as write, realpathSync, lstatSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

// Author workspaces may sit beside the sources. Never discover assets by
// scanning a directory or by picking up an unreviewed same-name image.
const { assets } = JSON.parse(read('tools/public-files.json', 'utf8'))
const approved = (path) => {
  if (!Object.hasOwn(assets, path) || realpathSync(path) !== resolve(path))
    throw Error('未登记的素材或链接 ' + path)
  const bytes = read(path)
  if (createHash('sha256').update(bytes).digest('hex') !== assets[path])
    throw Error('教学素材内容已改变，请先核对是否含有私人数据 ' + path)
  return bytes
}
// ZIP dates are local wall times. Fix only the bundled tutorial, so a rebuild
// in another time zone or on another day produces the same offline page.
const demo = buildDemo()
demo.delete('README.md')
for (const [name, text] of demo) {
  const path = 'examples/Fusion-Project/' + name
  if (approved(path).toString('utf8') !== text) throw Error('示例项目与生成器不一致 ' + path)
}
const files = Object.fromEntries([...demo].map(([name, text]) => [name, strToU8(text)]))
const backup = Buffer.from(zipSync(files, { level: 4, mtime: new Date(2026, 0, 1) })).toString('base64')
const file = (f) => read(f, 'utf8')
const samples = [
  'fusion',
  'attention',
  'branches',
  'network',
  'forecast',
  'ablation',
  'minimal',
  'motivation',
  'transformer',
  'transformer-attention',
].map((key) => ({
  key,
  doc: JSON.parse(approved('examples/' + key + '.sfig').toString('utf8')),
  ref: ['fusion', 'attention', 'branches'].includes(key)
    ? 'data:image/png;base64,' + approved('references/' + key + '.png').toString('base64')
    : '',
}))
const { outputFiles } = await build({
  entryPoints: ['src/app.js'],
  bundle: true,
  write: false,
  format: 'iife',
  minify: true,
  legalComments: 'inline',
  target: 'es2022',
  define: { SAMPLES: JSON.stringify(samples), DEMO_BACKUP: JSON.stringify(backup) },
  loader: { '.md': 'text' },
})
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'">
<title>CCF-Figure · 科研绘图</title><style>${['app', 'studio', 'resources', 'paper'].map((k) => file('src/' + k + '.css')).join('\n')}</style></head>
<body class="in-desk"><div id="app"></div><dialog id="dialog"></dialog><div role="status" id="toast"></div>
<script>${outputFiles[0].text.replaceAll(/<\/script/gi, '<\\/script')}</script></body></html>`
if (lstatSync('index.html', { throwIfNoEntry: false })?.isSymbolicLink())
  throw Error('不可向链接写入离线页面')
if (process.argv.includes('--check')) {
  if (!existsSync('index.html') || file('index.html') !== html)
    throw Error('离线页面与当前源码不一致，请先运行 npm run build')
} else write('index.html', html)
console.log('Offline index.html ·', samples.length, 'samples')
