// Generate from the installed, locked dependencies. esbuild runs entirely in
// memory. The injected samples contain data only, with no package imports.
import { build } from 'esbuild'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (file) => readFileSync(root + file, 'utf8').replace(/\r\n?/g, '\n')
const lock = JSON.parse(read('package-lock.json')).packages
const { metafile } = await build({
  absWorkingDir: root,
  entryPoints: ['src/app.js'],
  bundle: true,
  write: false,
  format: 'iife',
  minify: true,
  legalComments: 'inline',
  target: 'es2022',
  define: { SAMPLES: '[]' },
  loader: { '.md': 'text' },
  metafile: true,
})

// Use output contributors rather than modules explored before tree shaking.
const inputs = new Map()
for (const output of Object.values(metafile.outputs)) {
  for (const [file, { bytesInOutput }] of Object.entries(output.inputs)) {
    if (!bytesInOutput || !file.startsWith('node_modules/')) continue
    const dir = file.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)[0]
    if (!lock[dir]) throw Error('Untracked source ' + file)
    if (!inputs.has(dir)) inputs.set(dir, new Set())
    inputs.get(dir).add(file)
  }
}
const direct = inputs.size
const annotations = new Map()

// html2canvas ships its own prebuilt UMD file with these dependencies and
// explicit version banners. Verify them before including their license files.
const html = 'node_modules/html2canvas/dist/html2canvas.js'
if (inputs.get('node_modules/html2canvas')?.has(html)) {
  const source = read(html)
  for (const name of ['base64-arraybuffer', 'css-line-break', 'text-segmentation', 'utrie']) {
    const dir = 'node_modules/' + name
    if (!source.includes(name + ' ' + lock[dir].version + ' <'))
      throw Error('Check embedded version of ' + name)
    if (!inputs.has(dir)) inputs.set(dir, new Set())
    annotations.set(dir, 'html2canvas 发布包内嵌模块')
  }
}

const parts = [
  'CCF-Figure · 离线版本第三方声明',
  '本文件仅收录第三方材料的出处、版权说明与许可条款。CCF-Figure 自身的授权范围另行确定。',
  '典型图库 · Transformer 可编辑重绘，依据 Ashish Vaswani 等人的 Attention Is All You Need（NeurIPS 2017），图 1 和图 2。原文 https://arxiv.org/pdf/1706.03762 。论文首页的图表转载声明限于注明出处的新闻或学术作品。软件再分发等其他用途请另行核实授权。',
  '离线页面由 esbuild 合并、裁剪未使用的模块并压缩生成。下表按实际参与构建的模块及其内嵌代码列出。\n开发和测试使用的独立工具未计入。版本与包来源来自 package-lock.json。',
  '在已安装锁定依赖的项目中运行 node tools/notices.js 可重建本文件。运行 node tools/notices.js --check 可核对内容。',
]
const divider = '='.repeat(76)
const directories = [...inputs.keys()].sort()
const names = directories.map((dir) => {
  const { name, version, license } = JSON.parse(read(dir + '/package.json'))
  const entry = lock[dir]
  if (version !== entry.version || license !== entry.license || !entry.resolved)
    throw Error('Check package-lock entry for ' + dir)
  return [name + ' ' + version, license, annotations.get(dir)].filter(Boolean).join('  ·  ')
})
parts.push(names.join('\n'))

const seen = new Set()
for (const [i, dir] of directories.entries()) {
  const files = readdirSync(root + dir)
    .filter((f) => /^(license|licence|notice|copying|feel-free)([.-]|$)/i.test(f))
    .sort()
  if (!files.some((f) => /^licen[cs]e/i.test(f))) throw Error('Missing license for ' + dir)
  parts.push(divider + '\n' + names[i] + '\n' + lock[dir].resolved)
  for (const file of files)
    parts.push('── ' + dir + '/' + file + ' ──\n\n' + read(dir + '/' + file).trimEnd())

  // Preserve the per-module MathJax notices in the published TypeScript
  // sources. They also cover the TeX SVG glyph data used by the editor.
  if (dir === 'node_modules/mathjax-full') {
    const notices = new Set()
    for (const file of inputs.get(dir)) {
      const ts = file.replace('/js/', '/ts/').replace(/\.js$/, '.ts')
      for (const line of read(ts)
        .slice(0, 2000)
        .match(/Copyright.*/g) || [])
        notices.add(line.trim())
    }
    if (!notices.size) throw Error('Missing MathJax attribution')
    parts.push('── mathjax-full/ts · 含 SVG 数学字形数据 ──\n\n' + [...notices].sort().join('\n'))
  }

  // Some packages include additional third-party code with separate notices
  // (jsPDF plugins, Microsoft helpers, etc.). Deduplicate repeated banners.
  for (const file of [...inputs.get(dir)].sort()) {
    const source = read(file)
    const notices = []
    for (const [s] of source.matchAll(/\/\*[\s\S]*?\*\//g)) {
      if (!s.startsWith('/*!') && !/@license|Copyright\s+\(c\)/i.test(s)) continue
      if (seen.has(s)) continue
      seen.add(s)
      notices.push(s)
    }
    if (file === html && !notices.some((s) => s.includes('Microsoft')))
      throw Error('Review html2canvas notices')
    if (dir === 'node_modules/pako') {
      const zlib = source.match(
        /^\/\/ \(C\) 1995-[\s\S]*?This notice may not be removed or altered from any source distribution\./m,
      )
      if (!zlib) throw Error('Missing Zlib notice')
      notices.push(zlib[0])
    }
    if (notices.length) parts.push('── ' + file + ' ──\n\n' + notices.join('\n\n'))
  }
}

if (
  [...seen].some((s) => s.includes('regenerator-runtime -- Copyright')) &&
  !inputs.has('node_modules/regenerator-runtime')
) {
  // The compiled helper names the upstream work, but doesn't say which
  // release the embedded copy came from. Don't assign it an inferred version.
  parts.push(
    divider +
      '\nregenerator-runtime · 内嵌辅助代码的 MIT 许可\n' +
      '内嵌注释未给出原始版本。以下许可文本取自本地安装的 regenerator-runtime 包。\n' +
      lock['node_modules/regenerator-runtime'].resolved,
    read('node_modules/regenerator-runtime/LICENSE').trimEnd(),
  )
}

const font = read('src/export-font.js').match(/^\/\*! DejaVu Sans[\s\S]*?\*\//)?.[0]
if (!font?.includes('Bitstream Vera Fonts Copyright') || !font.includes('Arev Fonts Copyright')) {
  throw Error('Missing DejaVu font license')
}
parts.push(divider + '\nPDF 字体子集 · src/export-font.js', font)
const text = parts.join('\n\n').replace(/[ \t]+$/gm, '') + '\n'
const target = 'THIRD-PARTY-NOTICES.txt'
if (process.argv.includes('--check')) {
  if (read(target) !== text) throw Error('Notices changed. Review and regenerate with node tools/notices.js')
} else writeFileSync(root + target, text)
console.log(
  target,
  direct,
  'package inputs,',
  directories.length - direct,
  'prebundled dependencies, embedded notices and PDF fonts',
)
